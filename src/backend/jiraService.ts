import api, { getAppContext, route } from '@forge/api';
import { verifyAuditTrailIntegrity } from '../core/riskEngine';
import { AuditApprovalRecord, SafeSignoffAnalysis, SafeTransactionInput } from '../core/types';

const ISSUE_KEY_REGEX = /^[A-Z][A-Z0-9_]*-\d+$/i;

export function assertValidIssueKey(issueKey: string): string {
  const trimmed = (issueKey || '').trim().toUpperCase();
  if (!ISSUE_KEY_REGEX.test(trimmed)) {
    throw new Error(`Invalid Jira issue key: "${issueKey}"`);
  }
  return trimmed;
}

type JiraPermission = 'ADMINISTER' | 'BROWSE_PROJECTS' | 'EDIT_ISSUES' | 'ADD_COMMENTS';

export async function requireJiraPermissions(permissions: JiraPermission[], issueKey?: string) {
  const names = permissions.join(',');
  const endpoint = issueKey
    ? route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${names}`
    : route`/rest/api/3/mypermissions?permissions=${names}`;
  const response = await api.asUser().requestJira(endpoint);
  const grants = response.ok ? (await response.json()).permissions : undefined;
  if (!permissions.every((permission) => grants?.[permission]?.havePermission === true)) {
    throw new Error('Jira permission required for this operation.');
  }
}

export async function requirePortalRequestAccess(issueKey: string) {
  const response = await api.asUser().requestJira(route`/rest/servicedeskapi/request/${issueKey}`);
  if (!response.ok) throw new Error('Request access required.');
}

export async function getJiraUserDisplayName(accountId?: string): Promise<string> {
  if (!accountId) return 'Unknown User';
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as { displayName?: string };
      if (data.displayName) return data.displayName;
    }
  } catch {
    // Fallback cleanly in offline/test environments
  }
  return `User (${accountId.slice(0, 10)})`;
}

function extractPlainTextFromAdf(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { type?: string; text?: string; content?: unknown[] };
  if (typeof obj.text === 'string') {
    return obj.text;
  }
  if (Array.isArray(obj.content)) {
    return obj.content.map(extractPlainTextFromAdf).join(obj.type === 'paragraph' || obj.type === 'codeBlock' ? '\n' : ' ');
  }
  return '';
}

export interface ExtractedIssueTransactionSource {
  kind: 'portal_property' | 'json_in_description' | 'url_in_description';
  structuredInput?: SafeTransactionInput;
  rawJson?: string;
  safeUrl?: string;
}

/**
 * Inspects Jira issue properties (saved via JSM `portalRequestCreatePropertyPanel`)
 * and issue description text to automatically discover a submitted Safe transaction.
 */
export async function extractTransactionFromJiraIssue(
  issueKey: string,
): Promise<ExtractedIssueTransactionSource | null> {
  const validKey = assertValidIssueKey(issueKey);

  // 1. Check issue entity properties (customer portal request create property panel)
  try {
    const propertyKey = getAppContext().appAri.appId;
    const response = await api.asApp().requestJira(
      route`/rest/api/3/issue/${validKey}/properties/${propertyKey}`,
    );
    if (response.ok) {
      const { value } = await response.json();
      const candidate = value?.['safe-signoff-payload'] ??
        value?.fields?.find((field: {key?: string}) => field.key === 'safe-signoff-payload')?.value;
      if (candidate && typeof candidate === 'object') {
        if (typeof candidate.safeUrl === 'string' && candidate.safeUrl.includes('safe.global')) {
          return { kind: 'portal_property', safeUrl: candidate.safeUrl };
        }
        if (typeof candidate.rawJson === 'string' && candidate.rawJson.trim().startsWith('{')) {
          return { kind: 'portal_property', rawJson: candidate.rawJson };
        }
        if (typeof candidate.safeAddress === 'string' && typeof candidate.to === 'string') {
          return {
            kind: 'portal_property',
            structuredInput: candidate as unknown as SafeTransactionInput,
          };
        }
      }
    }
  } catch {
    // Ignore property fetch errors and try issue description
  }

  // 2. Check Jira issue description for pasted Safe JSON or Safe Transaction Service URL
  try {
    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${validKey}?fields=description`, {
      headers: { Accept: 'application/json' },
    });
    if (issueRes.ok) {
      const issueData = (await issueRes.json()) as { fields?: { description?: unknown } };
      const desc = issueData?.fields?.description;
      const text = typeof desc === 'string' ? desc : extractPlainTextFromAdf(desc);

      const urlMatch = text.match(/https:\/\/(?:app|api|safe-transaction-[a-z-]+)\.safe\.global\/[^\s"')\]]+/i);
      if (urlMatch) {
        return { kind: 'url_in_description', safeUrl: urlMatch[0] };
      }

      const jsonMatch = text.match(/\{[\s\S]*?"to"\s*:\s*"0x[0-9a-fA-F]{40}"[\s\S]*?\}/);
      if (jsonMatch) {
        return { kind: 'json_in_description', rawJson: jsonMatch[0] };
      }
    }
  } catch {
    // Return null if issue cannot be read
  }

  return null;
}

/**
 * Builds a structured Atlassian Document Format (ADF) review comment for JSM tickets.
 */
export function buildReviewCommentAdf(
  analysis: SafeSignoffAnalysis,
  approvals: AuditApprovalRecord[],
  reviewerName: string,
): Record<string, unknown> {
  const tx = analysis.transaction;
  const auditCheck = verifyAuditTrailIntegrity(approvals, analysis.hashes.safeTxHash);

  const panelType =
    analysis.policyDecision === 'BLOCK'
      ? 'error'
      : analysis.policyDecision === 'ESCALATE'
        ? 'warning'
        : 'success';

  const leafCalls = analysis.flattenedCalls.filter((c) => c.category !== 'multisend');
  const callItems = leafCalls.map((call) => ({
    type: 'listItem',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `[Call #${call.callIndex} | ${call.operationName}] `,
            marks: [{ type: 'strong' }],
          },
          {
            type: 'text',
            text: `${call.summary} (target: ${call.to}, selector: ${call.selector ?? 'none'})`,
          },
        ],
      },
    ],
  }));

  const riskItems =
    analysis.riskFlags.length === 0
      ? [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'NONE — Transaction satisfies all configured Treasury Policy allowlists, value caps, and nonce checks.',
                  },
                ],
              },
            ],
          },
        ]
      : analysis.riskFlags.map((flag) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: `[${flag.severity}] ${flag.title}: `,
                  marks: [{ type: 'strong' }],
                },
                {
                  type: 'text',
                  text: `${flag.detail} Remediation: ${flag.remediation}`,
                },
              ],
            },
          ],
        }));

  const hardwareVerificationBlock = [
    `Safe Address     : ${tx.safeAddress}`,
    `Chain            : ${tx.chainName} (chainId: ${tx.chainId}, Safe v${tx.safeVersion})`,
    `Nonce            : ${tx.nonce}`,
    `Operation        : ${tx.operation} (${tx.operationName})`,
    `safeTxHash       : ${analysis.hashes.safeTxHash}`,
    `Domain Hash      : ${analysis.hashes.domainSeparator}`,
    `Message Hash     : ${analysis.hashes.messageHash}`,
  ].join('\n');

  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'panel',
        attrs: { panelType },
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `Safe Sign-off Deterministic Review — Policy Verdict: ${analysis.policyDecision} | Risk: ${analysis.overallSeverity} (Score ${analysis.riskScore}/100)`,
                marks: [{ type: 'strong' }],
              },
            ],
          },
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `Generated by ${reviewerName} • Jira approvals with a reviewer-reported hardware check for this hash: ${auditCheck.validCountForActiveHash} (Audit chain intact: ${auditCheck.chainIntact ? 'YES' : 'TAMPERED'})`,
              },
            ],
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: '1. EIP-712 Hardware Wallet Verification Hashes (Computed Offline)' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Approvers MUST compare the hashes below character-for-character against their physical hardware wallet screen before signing:',
          },
        ],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'text' },
        content: [{ type: 'text', text: hardwareVerificationBlock }],
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: `2. Decoded Transaction Operations (${leafCalls.length} call(s))` }],
      },
      {
        type: 'bulletList',
        content: callItems,
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: `3. Risk Flags & Policy Check (${analysis.riskFlags.length} flag(s))` }],
      },
      {
        type: 'bulletList',
        content: riskItems,
      },
    ],
  };
}

export async function postStructuredReviewComment(
  issueKey: string,
  analysis: SafeSignoffAnalysis,
  approvals: AuditApprovalRecord[],
  reviewerName = 'Safe Sign-off Reviewer',
): Promise<{ commentId?: string }> {
  return postReviewComment(issueKey, buildReviewCommentAdf(analysis, approvals, reviewerName));
}

export async function postPlainTextReviewComment(issueKey: string, paragraphs: string[]) {
  return postReviewComment(issueKey, {
    version: 1,
    type: 'doc',
    content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  });
}

async function postReviewComment(issueKey: string, adfBody: object): Promise<{ commentId?: string }> {
  const validKey = assertValidIssueKey(issueKey);
  const response = await api.asApp().requestJira(route`/rest/api/3/issue/${validKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body: adfBody }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Failed to post review comment to ${validKey} (HTTP ${response.status}): ${errText}`);
  }

  const created = (await response.json()) as { id?: string };
  return { commentId: created.id };
}

/**
 * Sets the risk assessment on the JSM ticket:
 * 1. Persists structured risk metadata to Jira issue property `safe-signoff-risk` (queryable in JQL / Automation).
 * 2. Updates the Forge custom field (`Treasury Risk Verdict`) if present on the issue screen.
 * 3. Applies canonical risk labels (`safe-verdict-pass|escalate|block`, `safe-risk-low|medium|high|critical`)
 *    so JSM queues work immediately even before custom screen configuration.
 */
export async function setTicketRiskAssessment(
  issueKey: string,
  analysis: SafeSignoffAnalysis,
): Promise<{ updatedProperty: boolean; updatedCustomFieldId?: string; updatedLabels: boolean }> {
  const validKey = assertValidIssueKey(issueKey);
  const riskSummaryValue = `${analysis.policyDecision} — ${analysis.overallSeverity} (Score ${analysis.riskScore}/100)`;

  // 1. Set Jira issue property
  let updatedProperty = false;
  try {
    const propRes = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${validKey}/properties/safe-signoff-risk`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          verdict: analysis.policyDecision,
          severity: analysis.overallSeverity,
          riskScore: analysis.riskScore,
          safeTxHash: analysis.hashes.safeTxHash,
          flagCodes: analysis.riskFlags.map((f) => f.code),
          updatedAt: new Date().toISOString(),
        }),
      });
    updatedProperty = propRes.ok;
  } catch {
    updatedProperty = false;
  }

  // 2. Discover custom field (if added to project screen) & update labels
  let updatedCustomFieldId: string | undefined;
  let updatedLabels = false;

  try {
    const editMetaRes = await api.asApp().requestJira(route`/rest/api/3/issue/${validKey}/editmeta`, {
      headers: { Accept: 'application/json' },
    });

    const fieldsUpdate: Record<string, unknown> = {};
    if (editMetaRes.ok) {
      const meta = (await editMetaRes.json()) as {
        fields?: Record<string, { name?: string; key?: string; schema?: { custom?: string } }>;
      };
      for (const [fieldId, fieldDef] of Object.entries(meta.fields ?? {})) {
        const matchesOurField =
          fieldDef.name === 'Treasury Risk Verdict' ||
          (fieldDef.key && fieldDef.key.includes('treasury-risk-level-field'));
        if (matchesOurField) {
          fieldsUpdate[fieldId] = riskSummaryValue;
          updatedCustomFieldId = fieldId;
        }
      }
    }

    const verdictLabel = `safe-verdict-${analysis.policyDecision.toLowerCase()}`;
    const severityLabel = `safe-risk-${analysis.overallSeverity.toLowerCase()}`;

    const updatePayload: Record<string, unknown> = {
      update: {
        labels: [
          { remove: 'safe-verdict-pass' },
          { remove: 'safe-verdict-escalate' },
          { remove: 'safe-verdict-block' },
          { remove: 'safe-risk-low' },
          { remove: 'safe-risk-medium' },
          { remove: 'safe-risk-high' },
          { remove: 'safe-risk-critical' },
        ],
      },
    };
    if (Object.keys(fieldsUpdate).length > 0) {
      updatePayload.fields = fieldsUpdate;
    }

    // First clean old safe-* labels, then add the current verdict + severity labels
    const editResult = await api.asApp().requestJira(route`/rest/api/3/issue/${validKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatePayload),
    });

    if (!editResult.ok) updatedCustomFieldId = undefined;
    const addLabelsRes = await api.asApp().requestJira(route`/rest/api/3/issue/${validKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        update: {
          labels: [{ add: verdictLabel }, { add: severityLabel }],
        },
      }),
    });
    updatedLabels = addLabelsRes.ok;
  } catch {
    updatedCustomFieldId = undefined;
    // Non-fatal if issue permissions restrict label edits
  }

  return { updatedProperty, updatedCustomFieldId, updatedLabels };
}
