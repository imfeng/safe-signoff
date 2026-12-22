import { kvs } from '@forge/kvs';
import {
  AI_REVIEWERS, reviewConsensus, sameReviewBinding,
  type AiReviewBinding, type AiReviewResponse, type AiReviewer, type AiReviewerKey,
} from '../core/aiCrossCheck';
import { aiReviewBinding, buildAiReviewEvidence } from './aiReviewEvidence';
import { OPENROUTER_TIMEOUT_MS, requestOpenRouterReview, validateAiReview } from './openRouterReview';
import { ensureTicketSignoffEvaluation, MissingTicketTransaction } from './rovoActions';
import { getTreasuryPolicy, reserveAiReview } from './storage';

export function aiReviewConfigured() {
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}

export async function loadAiReviewContext(issueKey: string) {
  const policy = await getTreasuryPolicy();
  const { state, analysis } = await ensureTicketSignoffEvaluation(issueKey, policy);
  const evidence = buildAiReviewEvidence(analysis, policy);
  return { state, analysis, policy, evidence, binding: aiReviewBinding(analysis, policy, evidence) };
}

type CompletedReview = Extract<AiReviewResponse, { status: 'done' }>;
type CachedReview = Pick<CompletedReview, 'review' | 'answeredAt'>;

function reviewCacheKey(binding: AiReviewBinding, reviewer: AiReviewer) {
  return `ai-review:v1:${binding.safeTxHash}:${binding.policyVersion}:${binding.evidenceVersion}:${reviewer.modelId.replace('/', ':')}`;
}

async function getCachedAiReview(binding: AiReviewBinding, reviewer: AiReviewer): Promise<CachedReview | undefined> {
  const stored = await kvs.get<CachedReview>(reviewCacheKey(binding, reviewer));
  if (stored && Number.isFinite(Date.parse(stored.answeredAt)) && validateAiReview(stored.review)) return stored;
}

export async function runIssueAiReview(
  issueKey: string,
  reviewer: AiReviewer,
  expected: AiReviewBinding,
  deadline: number,
): Promise<AiReviewResponse> {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) return { status: 'not_configured' };
  try {
    const current = await loadAiReviewContext(issueKey);
    if (!sameReviewBinding(current.binding, expected)) return { status: 'outdated' };
    const cached = await getCachedAiReview(current.binding, reviewer);
    if (cached) return { status: 'done', binding: current.binding, ...cached };

    const cacheKey = reviewCacheKey(current.binding, reviewer);
    if (performance.now() >= deadline - 3000) return { status: 'timeout' };
    const reservation = await reserveAiReview(reviewer.key, cacheKey);
    if (reservation !== 'reserved') return { status: reservation };

    // Leave time to persist the result and check the proposal again within the resolver budget.
    const timeoutMs = Math.min(OPENROUTER_TIMEOUT_MS, deadline - performance.now() - 3000);
    const result = await requestOpenRouterReview(reviewer, current.evidence, key, fetch, timeoutMs);
    if (result.status !== 'done') return { status: result.status };
    const answer = { review: result.review, answeredAt: result.answeredAt };
    await kvs.set(cacheKey, answer);
    const latest = await loadAiReviewContext(issueKey);
    return sameReviewBinding(latest.binding, current.binding)
      ? { status: 'done', binding: current.binding, ...answer }
      : { status: 'outdated' };
  } catch (error) {
    if (error instanceof MissingTicketTransaction) return { status: 'outdated' };
    return { status: 'unavailable' };
  }
}

export async function readAiReportReviews(binding: AiReviewBinding, completed: AiReviewerKey[]) {
  const selected = AI_REVIEWERS.filter((reviewer) => completed.includes(reviewer.key));
  const answers = await Promise.all(selected.map(async (reviewer) => {
    const result = await getCachedAiReview(binding, reviewer);
    if (!result) throw new Error('A displayed review could not be loaded. Run the cross-check again.');
    return { ...reviewer, ...result };
  }));
  return {
    answers,
    consensusFor: (policy: Parameters<typeof reviewConsensus>[0]) => reviewConsensus(policy,
      Object.fromEntries(answers.map(({ key, review }) => [key, review.verdict]))),
  };
}
