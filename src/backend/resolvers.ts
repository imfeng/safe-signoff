import Resolver from '@forge/resolver';
import {
  AI_LIMITS_TEXT, AI_REVIEWERS, aiApprovalStatus, aiTransactionSummary, sameReviewBinding,
  type AiReviewBinding, type AiReviewResponse,
} from '../core/aiCrossCheck';
import { aiReviewBinding } from './aiReviewEvidence';
import { aiReviewConfigured, loadAiReviewContext, readAiReportReviews, runIssueAiReview } from './aiCrossCheckService';
import { SAFE_TRANSACTION_PRESETS } from '../core/presets';
import {
  analyzeSafeTransaction,
  createAuditApprovalRecord,
  verifyAuditTrailIntegrity,
} from '../core/riskEngine';
import { TreasuryPolicy } from '../core/types';
import {
  assertValidIssueKey,
  requireJiraPermissions,
  requirePortalRequestAccess,
  getJiraUserDisplayName,
  postStructuredReviewComment,
  postPlainTextReviewComment,
  setTicketRiskAssessment,
} from './jiraService';
import { MissingTicketTransaction, ensureTicketSignoffEvaluation, parseInputToNormalizedTx } from './rovoActions';
import {
  getIssueSignoffState,
  getSafeServiceApiKey,
  getTreasuryPolicy,
  resetTreasuryPolicy,
  updateIssueSignoffState,
  saveSafeServiceApiKey,
  saveTreasuryPolicy,
} from './storage';

const resolver = new Resolver();

function issuePanelIssueKey(context: unknown): string {
  const extension = (context as { extension?: { issue?: { key?: string } } })?.extension;
  return assertValidIssueKey(extension?.issue?.key ?? '');
}

function readReviewBinding(payload: unknown): AiReviewBinding {
  const binding = (payload as { binding?: Partial<AiReviewBinding> } | null)?.binding;
  if (typeof binding?.safeTxHash !== 'string' || !/^0x[0-9a-f]{64}$/i.test(binding.safeTxHash) ||
      typeof binding.policyVersion !== 'string' || !/^[0-9a-f]{64}$/.test(binding.policyVersion) ||
      typeof binding.evidenceVersion !== 'string' || !/^[0-9a-f]{64}$/.test(binding.evidenceVersion)) {
    throw new Error('Refresh the issue before running this cross-check.');
  }
  return { safeTxHash: binding.safeTxHash, policyVersion: binding.policyVersion, evidenceVersion: binding.evidenceVersion };
}

resolver.define('getPresets', async () => {
  return SAFE_TRANSACTION_PRESETS;
});

resolver.define('previewTransaction', async ({ payload }) => {
  const input = (payload ?? {}) as Record<string, unknown>;
  const policy = await getTreasuryPolicy();
  const normalizedTx = await parseInputToNormalizedTx({
    transactionInput: typeof input.transactionInput === 'string' ? input.transactionInput : undefined,
    safeAddress: typeof input.safeAddress === 'string' ? input.safeAddress : undefined,
    chainId: input.chainId !== undefined ? Number(input.chainId) : undefined,
    to: typeof input.to === 'string' ? input.to : undefined,
    value: typeof input.value === 'string' ? input.value : undefined,
    data: typeof input.data === 'string' ? input.data : undefined,
    operation: input.operation !== undefined ? Number(input.operation) : undefined,
    nonce: input.nonce !== undefined ? Number(input.nonce) : undefined,
    safeVersion: typeof input.safeVersion === 'string' ? input.safeVersion : undefined,
    expectedCurrentNonce:
      input.expectedCurrentNonce !== undefined && input.expectedCurrentNonce !== ''
        ? Number(input.expectedCurrentNonce)
        : undefined,
  });

  const analysis = analyzeSafeTransaction(normalizedTx, policy);
  return {
    analysis,
    policyName: policy.policyName,
    requiredJiraApprovals: policy.requiredJiraApprovals,
  };
});

resolver.define('getIssueState', async ({ payload, context }) => {
  const p = (payload ?? {}) as { issueKey?: string };
  const extIssueKey =
    p.issueKey ??
    (context as unknown as { extension?: { issue?: { key?: string }; request?: { key?: string } } })?.extension?.issue
      ?.key ??
    (context as unknown as { extension?: { request?: { key?: string } } })?.extension?.request?.key;

  if (!extIssueKey) {
    throw new Error('Missing issueKey in extension context');
  }

  const issueKey = assertValidIssueKey(extIssueKey);
  await requireJiraPermissions(['BROWSE_PROJECTS'], issueKey);
  const policy = await getTreasuryPolicy();

  try {
    const { state, analysis } = await ensureTicketSignoffEvaluation(issueKey, policy);
    const auditIntegrity = verifyAuditTrailIntegrity(state.approvals, analysis.hashes.safeTxHash);
    return {
      issueKey,
      state,
      policy,
      auditIntegrity,
      currentAccountId: context.accountId,
      aiConfigured: aiReviewConfigured(),
      aiBinding: aiReviewBinding(analysis, policy),
    };
  } catch (err) {
    if (!(err instanceof MissingTicketTransaction)) throw err;
    const emptyState = await getIssueSignoffState(issueKey);
    const auditIntegrity = verifyAuditTrailIntegrity(emptyState.approvals, undefined);
    return {
      issueKey,
      state: emptyState,
      policy,
      auditIntegrity,
      currentAccountId: context.accountId,
    };
  }
});

resolver.define('getPortalSummary', async ({ payload }) => {
  const issueKey = assertValidIssueKey(String(payload?.issueKey ?? ''));
  await requirePortalRequestAccess(issueKey);
  const { state, analysis } = await ensureTicketSignoffEvaluation(issueKey);
  const { policyName, requiredJiraApprovals } = await getTreasuryPolicy();
  return {
    issueKey, state: { analysis }, policy: { policyName, requiredJiraApprovals },
    auditIntegrity: verifyAuditTrailIntegrity(state.approvals, analysis.hashes.safeTxHash),
  };
});

resolver.define('analyzeAndAttachTransaction', async ({ payload, context }) => {
  const input = (payload ?? {}) as Record<string, unknown>;
  const issueKey = assertValidIssueKey(String(input.issueKey ?? ''));
  await requireJiraPermissions(['BROWSE_PROJECTS', 'EDIT_ISSUES'], issueKey);
  const policy = await getTreasuryPolicy();

  const normalizedTx = await parseInputToNormalizedTx({
    transactionInput: typeof input.transactionInput === 'string' ? input.transactionInput : undefined,
    safeAddress: typeof input.safeAddress === 'string' ? input.safeAddress : undefined,
    chainId: input.chainId !== undefined ? Number(input.chainId) : undefined,
    to: typeof input.to === 'string' ? input.to : undefined,
    value: typeof input.value === 'string' ? input.value : undefined,
    data: typeof input.data === 'string' ? input.data : undefined,
    operation: input.operation !== undefined ? Number(input.operation) : undefined,
    nonce: input.nonce !== undefined ? Number(input.nonce) : undefined,
    safeVersion: typeof input.safeVersion === 'string' ? input.safeVersion : undefined,
    expectedCurrentNonce:
      input.expectedCurrentNonce !== undefined && input.expectedCurrentNonce !== ''
        ? Number(input.expectedCurrentNonce)
        : undefined,
  });

  const analysis = analyzeSafeTransaction(normalizedTx, policy);
  const savedState = await updateIssueSignoffState(issueKey, (existingState) => ({
    ...existingState,
    updatedBy: context.accountId,
    rawInput: typeof input.transactionInput === 'string' ? input.transactionInput : undefined,
    analysis,
  }));

  await setTicketRiskAssessment(issueKey, analysis);
  const auditIntegrity = verifyAuditTrailIntegrity(savedState.approvals, analysis.hashes.safeTxHash);

  return {
    issueKey,
    state: savedState,
    policy,
    auditIntegrity,
    currentAccountId: context.accountId,
    aiConfigured: aiReviewConfigured(),
    aiBinding: savedState.analysis ? aiReviewBinding(savedState.analysis, policy) : undefined,
  };
});

resolver.define('recordApprovalDecision', async ({ payload, context }) => {
  const p = (payload ?? {}) as {
    issueKey?: string;
    decision?: 'APPROVED' | 'REJECTED';
    attestedSafeTxHash?: string;
    hardwareWalletVerified?: boolean;
    note?: string;
  };

  if (!context.accountId) {
    throw new Error('Authenticated Jira user context is required to record a cryptographic sign-off.');
  }

  const issueKey = assertValidIssueKey(String(p.issueKey ?? ''));
  await requireJiraPermissions(['BROWSE_PROJECTS', 'EDIT_ISSUES'], issueKey);
  const decision = p.decision;
  if (decision !== 'APPROVED' && decision !== 'REJECTED') throw new Error('Choose approve or reject.');
  const accountId = context.accountId;
  const policy = await getTreasuryPolicy();
  const displayName = await getJiraUserDisplayName(accountId);
  const savedState = await updateIssueSignoffState(issueKey, (existingState) => {
    if (!existingState.analysis) {
      throw new Error('Cannot sign off before a Safe transaction has been decoded on this ticket.');
    }

    const activeHashes = existingState.analysis.hashes;
    if (
      !p.attestedSafeTxHash ||
      p.attestedSafeTxHash.trim().toLowerCase() !== activeHashes.safeTxHash.toLowerCase()
    ) {
      throw new Error(
        'Attested safeTxHash does not match the currently decoded transaction hash. Refresh the panel and re-verify on your hardware wallet.',
      );
    }

    if (decision === 'APPROVED' && p.hardwareWalletVerified !== true) {
      throw new Error(
        'Approvers must explicitly confirm they compared the EIP-712 hash on their physical hardware wallet screen.',
      );
    }

    const currentAnalysis = analyzeSafeTransaction(existingState.analysis.transaction, policy);
    const audit = verifyAuditTrailIntegrity(existingState.approvals, activeHashes.safeTxHash);
    if (!audit.chainIntact) throw new Error('The audit chain needs investigation before another decision.');
    if (decision === 'APPROVED' && currentAnalysis.policyDecision === 'BLOCK') {
      throw new Error('Policy blocks approval of this transaction. Record a rejection or attach a revised request.');
    }

    const previousDigest =
      existingState.approvals.length > 0
        ? existingState.approvals[existingState.approvals.length - 1].recordDigest
        : undefined;

    const newRecord = createAuditApprovalRecord({
      issueKey,
      accountId,
      displayName,
      decision,
      attestedSafeTxHash: activeHashes.safeTxHash,
      attestedDomainSeparator: activeHashes.domainSeparator,
      attestedMessageHash: activeHashes.messageHash,
      hardwareWalletVerified: Boolean(p.hardwareWalletVerified),
      note: p.note,
      previousDigest,
    });

    const nextApprovals = [...existingState.approvals, newRecord];
    return {
      ...existingState,
      updatedBy: accountId,
      analysis: currentAnalysis,
      approvals: nextApprovals,
    };
  });

  const auditIntegrity = verifyAuditTrailIntegrity(savedState.approvals, savedState.analysis?.hashes.safeTxHash);

  return {
    issueKey,
    state: savedState,
    policy,
    auditIntegrity,
    currentAccountId: context.accountId,
    aiConfigured: aiReviewConfigured(),
    aiBinding: savedState.analysis ? aiReviewBinding(savedState.analysis, policy) : undefined,
  };
});

resolver.define('runAiCrossCheck', async ({ payload, context }) => {
  if (!context.accountId) throw new Error('Authenticated Jira user context is required.');
  const issueKey = issuePanelIssueKey(context);
  const reviewer = AI_REVIEWERS.find(({ key }) => key === payload?.model);
  if (!reviewer) throw new Error('Choose an available AI reviewer.');
  const expected = readReviewBinding(payload);
  const timeoutMs = 22_000;
  const deadline = performance.now() + timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<AiReviewResponse>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'timeout' }), timeoutMs);
  });
  try {
    const review = async () => {
      await requireJiraPermissions(['BROWSE_PROJECTS'], issueKey);
      return runIssueAiReview(issueKey, reviewer, expected, deadline);
    };
    return await Promise.race([review(), timeout]);
  } finally {
    clearTimeout(timer);
  }
});

resolver.define('postAiCrossCheckReport', async ({ payload, context }) => {
  if (!context.accountId) throw new Error('Authenticated Jira user context is required.');
  const issueKey = issuePanelIssueKey(context);
  await requireJiraPermissions(['BROWSE_PROJECTS', 'EDIT_ISSUES', 'ADD_COMMENTS'], issueKey);
  const expected = readReviewBinding(payload);
  const current = await loadAiReviewContext(issueKey);
  if (!sameReviewBinding(current.binding, expected)) {
    throw new Error('This cross-check is out of date. Refresh the issue and run it again.');
  }
  const completed = Array.isArray(payload?.completed)
    ? AI_REVIEWERS.filter(({ key }) => payload.completed.includes(key)).map(({ key }) => key)
    : [];
  if (completed.length === 0) throw new Error('At least one AI reviewer must answer before posting a report.');

  const report = await readAiReportReviews(expected, completed);
  const latest = await loadAiReviewContext(issueKey);
  if (!sameReviewBinding(latest.binding, expected)) {
    throw new Error('This cross-check is out of date. Refresh the issue and run it again.');
  }
  const { analysis, policy, state } = latest;
  const consensus = report.consensusFor(analysis.policyDecision);
  const audit = verifyAuditTrailIntegrity(state.approvals, analysis.hashes.safeTxHash);
  const agreedVerdict = consensus.tone === 'agree' ? analysis.policyDecision : undefined;
  const guidance = agreedVerdict === 'PASS'
    ? 'PASS means it matches the treasury policy. A person decides.'
    : agreedVerdict === 'BLOCK'
      ? 'Stop and review the risks before signing. A person decides.'
      : 'A person decides.';
  const paragraphs = [
    '3-AI audit report',
    aiTransactionSummary(analysis),
    `safeTxHash ${analysis.hashes.safeTxHash}`,
    `Policy version ${expected.policyVersion}`,
    `Treasury policy verdict ${analysis.policyDecision}`,
    ...AI_REVIEWERS.flatMap(({ key, name, modelId }) => {
      const answer = report.answers.find((entry) => entry.key === key);
      if (!answer) return [`${name} (${modelId}) — No answer`];
      const { review, answeredAt } = answer;
      return [
        `${name} (${modelId}) — ${review.verdict} · ${answeredAt}`,
        review.sentence,
        `Key risk — ${review.risk}`,
        ...review.checks.map(({ label, result, note }) => `${label} — ${result} · ${note}`),
      ];
    }),
    consensus.text,
    ...(consensus.dissent ? [`Reviewers who differed — ${consensus.dissent}`] : []),
    ...(consensus.participation && consensus.dissent ? [consensus.participation] : []),
    consensus.tone === 'agree'
      ? '3 of 3 AI reviewers agree with the policy check.'
      : 'Agreement requires three valid answers matching the policy verdict.',
    guidance,
    `Human decision — ${aiApprovalStatus(audit.validCountForActiveHash, policy.requiredJiraApprovals, audit.rejectionsForActiveHash)}`,
    AI_LIMITS_TEXT,
  ];
  return postPlainTextReviewComment(issueKey, paragraphs);
});

resolver.define('postReviewToJira', async ({ payload, context }) => {
  const p = (payload ?? {}) as { issueKey?: string };
  const issueKey = assertValidIssueKey(String(p.issueKey ?? ''));
  await requireJiraPermissions(['BROWSE_PROJECTS', 'EDIT_ISSUES', 'ADD_COMMENTS'], issueKey);
  const { state, analysis } = await ensureTicketSignoffEvaluation(issueKey);
  const userName = await getJiraUserDisplayName(context.accountId);

  const commentRes = await postStructuredReviewComment(
    issueKey,
    analysis,
    state.approvals,
    `${userName} via Safe Sign-off`,
  );
  const fieldRes = await setTicketRiskAssessment(issueKey, analysis);

  return {
    commentId: commentRes.commentId,
    fieldRes,
  };
});

resolver.define('getPolicyConfig', async () => {
  await requireJiraPermissions(['ADMINISTER']);
  const policy = await getTreasuryPolicy();
  const apiKey = await getSafeServiceApiKey();
  return {
    policy,
    hasSafeServiceApiKey: Boolean(apiKey),
  };
});

resolver.define('savePolicyConfig', async ({ payload, context }) => {
  await requireJiraPermissions(['ADMINISTER']);
  const p = (payload ?? {}) as {
    policy?: Partial<TreasuryPolicy>;
    safeServiceApiKey?: string;
  };
  const userName = await getJiraUserDisplayName(context.accountId);
  const savedPolicy = await saveTreasuryPolicy(p.policy ?? {}, userName);

  if (typeof p.safeServiceApiKey === 'string') {
    await saveSafeServiceApiKey(p.safeServiceApiKey);
  }

  // Re-check secret existence
  const hasSafeServiceApiKey = Boolean(await getSafeServiceApiKey());
  return {
    policy: savedPolicy,
    hasSafeServiceApiKey,
  };
});

resolver.define('resetPolicyDefaults', async ({ context }) => {
  await requireJiraPermissions(['ADMINISTER']);
  const userName = await getJiraUserDisplayName(context.accountId);
  const policy = await resetTreasuryPolicy(userName);
  const hasSafeServiceApiKey = Boolean(await getSafeServiceApiKey());
  return {
    policy,
    hasSafeServiceApiKey,
  };
});

export const resolverHandler = resolver.getDefinitions();
