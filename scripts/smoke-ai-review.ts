import { AI_REVIEWERS } from '../src/core/aiCrossCheck';
import { createDefaultTreasuryPolicy } from '../src/core/defaultPolicy';
import { SAFE_TRANSACTION_PRESETS } from '../src/core/presets';
import { analyzeSafeTransaction } from '../src/core/riskEngine';
import { buildAiReviewEvidence } from '../src/backend/aiReviewEvidence';
import { requestOpenRouterReview } from '../src/backend/openRouterReview';

async function main() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key?.trim()) throw new Error('OPENROUTER_API_KEY is missing.');
  const policy = createDefaultTreasuryPolicy();
  await Promise.all(SAFE_TRANSACTION_PRESETS.slice(0, 2).map(async (preset) => {
    const analysis = analyzeSafeTransaction(preset.input, policy);
    const evidence = buildAiReviewEvidence(analysis, policy);
    const start = performance.now();
    const results = await Promise.all(AI_REVIEWERS.map(async (reviewer) => ({
      model: reviewer.modelId,
      ...await requestOpenRouterReview(reviewer, evidence, key),
    })));
    const costs = results.flatMap((result) => result.costUsd ?? []);
    const totalCostUsd = costs.length === results.length ? costs.reduce((sum, cost) => sum + cost, 0) : null;
    process.stdout.write(JSON.stringify({
      fixture: preset.id,
      policyVerdict: analysis.policyDecision,
      seconds: (performance.now() - start) / 1000,
      totalCostUsd,
      results,
    }) + '\n');
    if (results.some((result) => result.status !== 'done')) process.exitCode = 1;
  }));
}

main().catch(() => {
  process.stderr.write('Could not run the cross-check smoke test.\n');
  process.exitCode = 1;
});
