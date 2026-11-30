import { kvs } from '@forge/kvs';
import { createDefaultTreasuryPolicy, sanitizeTreasuryPolicy } from '../core/defaultPolicy';
import { IssueSignoffState, TreasuryPolicy } from '../core/types';

export const POLICY_STORAGE_KEY = 'treasury-policy:v1';
export const SAFE_API_KEY_SECRET_KEY = 'safe-tx-service:api-key';

export function issueStateKey(issueKey: string): string {
  return `issue-signoff:${issueKey.trim().toUpperCase()}`;
}

export async function getTreasuryPolicy(): Promise<TreasuryPolicy> {
  try {
    const stored = (await kvs.get(POLICY_STORAGE_KEY)) as Partial<TreasuryPolicy> | undefined;
    if (!stored || typeof stored !== 'object') {
      return createDefaultTreasuryPolicy();
    }
    return sanitizeTreasuryPolicy(stored, stored.updatedBy);
  } catch {
    return createDefaultTreasuryPolicy();
  }
}

export async function saveTreasuryPolicy(
  partial: Partial<TreasuryPolicy>,
  updatedBy?: string,
): Promise<TreasuryPolicy> {
  const sanitized = sanitizeTreasuryPolicy(partial, updatedBy);
  await kvs.set(POLICY_STORAGE_KEY, sanitized);
  return sanitized;
}

export async function resetTreasuryPolicy(updatedBy?: string): Promise<TreasuryPolicy> {
  const defaults = createDefaultTreasuryPolicy();
  const reset: TreasuryPolicy = {
    ...defaults,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await kvs.set(POLICY_STORAGE_KEY, reset);
  return reset;
}

export async function getSafeServiceApiKey(): Promise<string | undefined> {
  try {
    const secret = await kvs.getSecret(SAFE_API_KEY_SECRET_KEY);
    return typeof secret === 'string' && secret.trim() !== '' ? secret.trim() : undefined;
  } catch {
    return undefined;
  }
}

export async function saveSafeServiceApiKey(apiKey: string): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    await kvs.deleteSecret(SAFE_API_KEY_SECRET_KEY);
    return;
  }
  await kvs.setSecret(SAFE_API_KEY_SECRET_KEY, trimmed);
}

export async function getIssueSignoffState(issueKey: string): Promise<IssueSignoffState> {
  const normalizedKey = issueKey.trim().toUpperCase();
  const key = issueStateKey(normalizedKey);
  try {
    const stored = (await kvs.get(key)) as IssueSignoffState | undefined;
    if (stored && typeof stored === 'object' && stored.issueKey) {
      return {
        ...stored,
        approvals: Array.isArray(stored.approvals) ? stored.approvals : [],
      };
    }
  } catch {
    // Return empty initialized state if none exists
  }
  return {
    issueKey: normalizedKey,
    updatedAt: new Date().toISOString(),
    analysis: null,
    approvals: [],
  };
}

export async function saveIssueSignoffState(state: IssueSignoffState): Promise<IssueSignoffState> {
  const normalizedKey = state.issueKey.trim().toUpperCase();
  const next: IssueSignoffState = {
    ...state,
    issueKey: normalizedKey,
    updatedAt: new Date().toISOString(),
  };
  await kvs.set(issueStateKey(normalizedKey), next);
  return next;
}
