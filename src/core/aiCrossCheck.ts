import type { PolicyDecision, SafeSignoffAnalysis } from './types';

export const AI_REVIEWERS = [
  { key: 'deepseek', name: 'DeepSeek', modelId: 'deepseek/deepseek-v4-pro' },
  { key: 'claude', name: 'Claude Fable', modelId: 'anthropic/claude-fable-5.2' },
  { key: 'gpt', name: 'GPT Astra', modelId: 'openai/gpt-6.3-astra' },
] as const;

export type AiReviewer = typeof AI_REVIEWERS[number];
export type AiReviewerKey = AiReviewer['key'];
export type AiCheck = { label: string; result: 'ok' | 'problem' | 'unclear'; note: string };
export type AiReview = {
  verdict: PolicyDecision;
  sentence: string;
  risk: string;
  checks: AiCheck[];
};
export type AiReviewBinding = {
  safeTxHash: string;
  policyVersion: string;
  evidenceVersion: string;
};
export type AiReviewResponse =
  | { status: 'done'; review: AiReview; answeredAt: string; binding: AiReviewBinding }
  | { status: 'not_configured' | 'outdated' | 'timeout' | 'invalid_reply' | 'rate_limited' | 'unavailable' };

export function sameReviewBinding(a: AiReviewBinding, b: AiReviewBinding): boolean {
  return a.safeTxHash === b.safeTxHash &&
    a.policyVersion === b.policyVersion &&
    a.evidenceVersion === b.evidenceVersion;
}

export function reviewerVerdict(verdict: PolicyDecision | undefined, policy: PolicyDecision) {
  if (!verdict) return 'CANNOT_TELL';
  return verdict === policy ? 'AGREE' : 'CONCERN';
}

export function reviewConsensus(
  policy: PolicyDecision,
  answers: Partial<Record<AiReviewerKey, PolicyDecision>>,
) {
  const answered = AI_REVIEWERS.filter(({ key }) => answers[key] !== undefined);
  const dissent = answered.filter(({ key }) => reviewerVerdict(answers[key], policy) === 'CONCERN');
  const participation = `${answered.length} / ${AI_REVIEWERS.length} answered`;
  if (dissent.length > 0) {
    return {
      tone: 'disagree' as const,
      text: AI_DISAGREEMENT_TEXT,
      dissent: dissent.map(({ key, name }) => `${name} (${answers[key]})`).join(', '),
      participation: answered.length < AI_REVIEWERS.length ? participation : undefined,
    };
  }
  if (answered.length === AI_REVIEWERS.length) {
    return { tone: 'agree' as const, text: `3 / 3 AI ${policy}`, dissent: undefined, participation: undefined };
  }
  return { tone: 'incomplete' as const, text: participation, dissent: undefined, participation };
}

export const AI_DISAGREEMENT_TEXT = 'AI reviewers disagree. A person must look closer.';
export const AI_LIMITS_TEXT = 'AI cross-check. This does not guarantee safety. Check the hashes on your hardware wallet.';

export function aiTransactionSummary(analysis: SafeSignoffAnalysis): string {
  const calls = analysis.flattenedCalls.filter((call) => call.category !== 'multisend');
  if (calls.length === 1) {
    const call = calls[0];
    const token = call.tokenDetail;
    if (call.operation === 1) return `Delegate execution to ${call.to} on chain ${analysis.transaction.chainId}.`;
    if (call.category === 'native_transfer') return `Transfer ${call.formattedEthValue} to ${call.to}.`;
    if (token?.action === 'transfer' || token?.action === 'transferFrom') return `Transfer ${token.formattedAmount} to ${token.counterparty}.`;
    if (token) return `Change token spending authority for ${token.counterparty} (${token.formattedAmount}).`;
    if (call.category === 'safe_governance') return 'Change the multisig wallet’s governance settings.';
    if (call.category === 'proxy_upgrade') return 'Change a contract’s implementation or administrator.';
  }
  return `Propose ${calls.length} wallet calls on chain ${analysis.transaction.chainId}.`;
}

export function aiApprovalStatus(valid: number, required: number, rejections: number): string {
  const approvals = `${valid} / ${required} approvals recorded`;
  if (!rejections) return approvals;
  return `${approvals} · ${rejections} ${rejections === 1 ? 'rejection' : 'rejections'} recorded`;
}
