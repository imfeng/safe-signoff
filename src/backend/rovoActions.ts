import { analyzeSafeTransaction, verifyAuditTrailIntegrity } from '../core/riskEngine';
import { normalizeSafeTransaction, parseSafeTransactionJson } from '../core/parser';
import { IssueSignoffState, NormalizedSafeTransaction, SafeOperation, SafeSignoffAnalysis, SafeVersion, TreasuryPolicy } from '../core/types';
import {
  assertValidIssueKey,
  requireJiraPermissions,
  extractTransactionFromJiraIssue,
  getJiraUserDisplayName,
  postStructuredReviewComment,
  setTicketRiskAssessment,
} from './jiraService';
import { fetchTransactionFromSafeService } from './safeServiceClient';
import {
  getIssueSignoffState,
  getSafeServiceApiKey,
  getTreasuryPolicy,
  updateIssueSignoffState,
} from './storage';

export class MissingTicketTransaction extends Error {}

export interface RovoActionContext {
  accountId?: string;
}

export interface RovoPayloadContext {
  jira?: {
    issueKey?: string | number;
    issueId?: string | number;
    projectKey?: string;
  };
}

export function resolveIssueKeyFromPayload(
  explicitIssueKey?: string,
  payloadContext?: RovoPayloadContext,
): string {
  const candidate = (explicitIssueKey ?? '').trim();
  if (/^[A-Z][A-Z0-9_]*-\d+$/i.test(candidate)) {
    return assertValidIssueKey(candidate);
  }
  const ctxKey = payloadContext?.jira?.issueKey;
  if (typeof ctxKey === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/i.test(ctxKey.trim())) {
    return assertValidIssueKey(ctxKey);
  }
  throw new Error(
    'Could not determine a valid Jira issue key (e.g., "TREAS-12"). Pass `issueKey` or invoke the Rovo Agent while viewing a Jira Service Management request.',
  );
}

export async function parseInputToNormalizedTx(input: {
  transactionInput?: string;
  safeAddress?: string;
  chainId?: number;
  to?: string;
  value?: string;
  data?: string;
  operation?: number;
  nonce?: number;
  safeVersion?: string;
  expectedCurrentNonce?: number;
}): Promise<NormalizedSafeTransaction> {
  const raw = (input.transactionInput ?? '').trim();

  if (raw.startsWith('https://')) {
    const apiKey = await getSafeServiceApiKey();
    return fetchTransactionFromSafeService(raw, {
      apiKey,
      safeVersion: input.safeVersion as SafeVersion | undefined,
      expectedCurrentNonce: input.expectedCurrentNonce,
    });
  }

  if (raw.startsWith('{')) {
    return parseSafeTransactionJson(raw, {
      chainId: input.chainId,
      safeAddress: input.safeAddress,
      safeVersion: input.safeVersion as SafeVersion | undefined,
      expectedCurrentNonce: input.expectedCurrentNonce,
    });
  }

  if (input.safeAddress && input.to) {
    return normalizeSafeTransaction({
      safeAddress: input.safeAddress,
      chainId: Number(input.chainId ?? 1),
      to: input.to,
      value: input.value ?? '0',
      data: input.data ?? '0x',
      operation: Number(input.operation ?? 0) as SafeOperation,
      nonce: Number(input.nonce ?? 0),
      safeVersion: (input.safeVersion as SafeVersion | undefined) ?? '1.4.1',
      expectedCurrentNonce: input.expectedCurrentNonce,
    });
  }

  throw new Error(
    'Provide either `transactionInput` (Safe JSON payload or https://api.safe.global / https://app.safe.global URL) or structured fields (`safeAddress`, `chainId`, `to`, `value`, `data`, `operation`, `nonce`).',
  );
}

/**
 * Loads or auto-discovers the Safe transaction on a JSM ticket and re-evaluates it
 * deterministically against the latest Forge KVS Treasury Policy.
 */
export async function ensureTicketSignoffEvaluation(issueKey: string, currentPolicy?: TreasuryPolicy): Promise<{
  state: IssueSignoffState;
  analysis: SafeSignoffAnalysis;
}> {
  const validKey = assertValidIssueKey(issueKey);
  const policy = currentPolicy ?? await getTreasuryPolicy();
  const existingState = await getIssueSignoffState(validKey);

  if (existingState.analysis) {
    // Re-evaluate against latest policy while preserving deterministic tx parameters
    const refreshedAnalysis = analyzeSafeTransaction(existingState.analysis.transaction, policy);
    return { state: { ...existingState, analysis: refreshedAnalysis }, analysis: refreshedAnalysis };
  }

  // Auto-discover from JSM Customer Portal entity property or issue description
  const discovered = await extractTransactionFromJiraIssue(validKey);
  if (!discovered) {
    throw new MissingTicketTransaction(
      `No Safe transaction is attached to ${validKey} yet. Paste a Safe transaction or Safe Transaction Service URL in the request description or in the "Safe Sign-off Checklist" panel.`,
    );
  }

  let normalizedTx: NormalizedSafeTransaction;
  if (discovered.structuredInput) {
    normalizedTx = normalizeSafeTransaction(discovered.structuredInput);
  } else if (discovered.rawJson) {
    normalizedTx = parseSafeTransactionJson(discovered.rawJson);
  } else if (discovered.safeUrl) {
    const apiKey = await getSafeServiceApiKey();
    normalizedTx = await fetchTransactionFromSafeService(discovered.safeUrl, { apiKey });
  } else {
    throw new Error(`Unable to parse Safe transaction discovered on ${validKey}.`);
  }

  const analysis = analyzeSafeTransaction(normalizedTx, policy);
  const savedState = await updateIssueSignoffState(validKey, (current) => current.analysis ? current : ({
    ...current,
    rawInput: discovered.rawJson ?? discovered.safeUrl,
    analysis,
  }));

  const activeAnalysis = savedState.analysis === analysis
    ? analysis
    : analyzeSafeTransaction(savedState.analysis!.transaction, policy);
  return { state: { ...savedState, analysis: activeAnalysis }, analysis: activeAnalysis };
}

/**
 * Reusable Rovo Action #1 (`decode-safe-transaction`, actionVerb: GET):
 * Deterministically decodes any Safe transaction JSON, Safe URL, or parameter set,
 * computes EIP-712 hashes (`safeTxHash`, `domainSeparator`, `messageHash`), and evaluates
 * against the workspace's Treasury Policy stored in Forge KVS.
 */
export async function decodeSafeTransactionAction(
  payload: {
    transactionInput?: string;
    safeAddress?: string;
    chainId?: number;
    to?: string;
    value?: string;
    data?: string;
    operation?: number;
    nonce?: number;
    safeVersion?: string;
    expectedCurrentNonce?: number;
  },
  _context?: RovoActionContext,
) {
  const policy = await getTreasuryPolicy();
  const normalizedTx = await parseInputToNormalizedTx(payload);
  const analysis = analyzeSafeTransaction(normalizedTx, policy);

  return {
    deterministicEngine: 'Safe Sign-off Offline Decoder v1 (ethers v6 ABI + EIP-712)',
    policyName: policy.policyName,
    policyDecision: analysis.policyDecision,
    overallSeverity: analysis.overallSeverity,
    riskScore: analysis.riskScore,
    hashes: {
      safeTxHash: analysis.hashes.safeTxHash,
      domainSeparator: analysis.hashes.domainSeparator,
      messageHash: analysis.hashes.messageHash,
      safeVersion: analysis.hashes.safeVersion,
    },
    transaction: analysis.transaction,
    aggregates: analysis.aggregates,
    decodedCalls: analysis.flattenedCalls.map((c) => ({
      callIndex: c.callIndex,
      operation: c.operationName,
      to: c.to,
      toLabel: c.toLabel,
      standard: c.standard,
      method: c.method,
      value: c.formattedEthValue,
      summary: c.summary,
      params: c.params,
    })),
    riskFlags: analysis.riskFlags,
    plainEnglishSummary: analysis.plainEnglishSummary,
  };
}

/**
 * Reusable Rovo Action #2 (`evaluate-treasury-ticket`, actionVerb: GET):
 * Retrieves the Safe transaction attached to a JSM ticket, runs deterministic decoding
 * and policy checks, and inspects the cryptographic signer approval audit trail.
 */
export async function evaluateTreasuryTicketAction(
  payload: {
    issueKey?: string;
    context?: RovoPayloadContext;
  },
  _context?: RovoActionContext,
) {
  const issueKey = resolveIssueKeyFromPayload(payload.issueKey, payload.context);
  await requireJiraPermissions(['BROWSE_PROJECTS'], issueKey);
  const policy = await getTreasuryPolicy();
  const { state, analysis } = await ensureTicketSignoffEvaluation(issueKey);
  const auditSummary = verifyAuditTrailIntegrity(state.approvals, analysis.hashes.safeTxHash);

  return {
    issueKey,
    policyName: policy.policyName,
    requiredJiraApprovals: policy.requiredJiraApprovals,
    policyDecision: analysis.policyDecision,
    overallSeverity: analysis.overallSeverity,
    riskScore: analysis.riskScore,
    hashes: {
      safeTxHash: analysis.hashes.safeTxHash,
      domainSeparator: analysis.hashes.domainSeparator,
      messageHash: analysis.hashes.messageHash,
      safeVersion: analysis.hashes.safeVersion,
    },
    transaction: analysis.transaction,
    decodedCalls: analysis.flattenedCalls.map((c) => ({
      callIndex: c.callIndex,
      operation: c.operationName,
      to: c.to,
      toLabel: c.toLabel,
      standard: c.standard,
      method: c.method,
      summary: c.summary,
    })),
    riskFlags: analysis.riskFlags,
    plainEnglishSummary: analysis.plainEnglishSummary,
    auditStatus: {
      ...auditSummary,
      approvalsMet: analysis.policyDecision !== 'BLOCK' && auditSummary.chainIntact &&
        auditSummary.rejectionsForActiveHash === 0 && auditSummary.validCountForActiveHash >= policy.requiredJiraApprovals,
      approvals: state.approvals,
    },
  };
}

/**
 * Rovo Action #3 (`post-treasury-review`, actionVerb: UPDATE):
 * Runs deterministic decoding + policy checks on the JSM ticket, posts a structured
 * ADF review comment (including hardware-wallet verification hashes, decoded calls,
 * and risk flags), and updates the ticket's risk field, issue property, and labels.
 */
export async function postTreasuryReviewAction(
  payload: {
    issueKey?: string;
    reviewerNote?: string;
    context?: RovoPayloadContext;
  },
  context?: RovoActionContext,
) {
  const issueKey = resolveIssueKeyFromPayload(payload.issueKey, payload.context);
  await requireJiraPermissions(['BROWSE_PROJECTS', 'EDIT_ISSUES', 'ADD_COMMENTS'], issueKey);
  const { state, analysis } = await ensureTicketSignoffEvaluation(issueKey);

  const callerName = context?.accountId
    ? `Safe Sign-off Reviewer (invoked by ${await getJiraUserDisplayName(context.accountId)})`
    : 'Safe Sign-off Reviewer (Rovo Agent)';

  const commentResult = await postStructuredReviewComment(issueKey, analysis, state.approvals, callerName);
  const fieldResult = await setTicketRiskAssessment(issueKey, analysis);

  const postedAt = new Date().toISOString();
  let reviewTimestampSaved = false;
  try {
    const updated = await updateIssueSignoffState(issueKey, (current) =>
      current.analysis?.hashes.safeTxHash === analysis.hashes.safeTxHash
        ? { ...current, lastRovoReviewAt: postedAt }
        : current);
    reviewTimestampSaved = updated.lastRovoReviewAt === postedAt &&
      updated.analysis?.hashes.safeTxHash === analysis.hashes.safeTxHash;
  } catch {
    // Posting is complete. Report a metadata failure without inviting a second Jira comment.
  }

  return {
    status: 'REVIEW_POSTED',
    reviewTimestampSaved,
    issueKey,
    commentId: commentResult.commentId,
    riskFieldUpdate: fieldResult,
    policyDecision: analysis.policyDecision,
    overallSeverity: analysis.overallSeverity,
    riskScore: analysis.riskScore,
    safeTxHash: analysis.hashes.safeTxHash,
    domainSeparator: analysis.hashes.domainSeparator,
    messageHash: analysis.hashes.messageHash,
    riskFlagCount: analysis.riskFlags.length,
    reviewerNoteIncluded: Boolean(payload.reviewerNote),
  };
}
