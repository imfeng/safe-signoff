import { randomUUID } from 'node:crypto';
import { Filter, FilterConditions, kvs } from '@forge/kvs';
import { createDefaultTreasuryPolicy, sanitizeTreasuryPolicy } from '../core/defaultPolicy';
import { IssueSignoffState, TreasuryPolicy } from '../core/types';

export const POLICY_STORAGE_KEY = 'treasury-policy:v1';
export const SAFE_API_KEY_SECRET_KEY = 'safe-tx-service:api-key';

export function issueStateKey(issueKey: string): string {
  return `issue-signoff:${issueKey.trim().toUpperCase()}`;
}

export async function getTreasuryPolicy(): Promise<TreasuryPolicy> {
  const stored = (await kvs.get(POLICY_STORAGE_KEY)) as Partial<TreasuryPolicy> | undefined;
  return stored === undefined
    ? createDefaultTreasuryPolicy()
    : sanitizeTreasuryPolicy(stored, stored.updatedBy);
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

const TICKET_ENTITY = 'ticket-signoff';
interface VersionedTicket {
  revision: number;
  commitId: string;
  state: IssueSignoffState;
}

async function readTicket(issueKey: string): Promise<VersionedTicket> {
  const record = await kvs.entity<VersionedTicket>(TICKET_ENTITY).get(issueKey);
  // Existing installations migrate one ticket on its first conditional write.
  const state = record ? record.state : await kvs.get<IssueSignoffState>(issueStateKey(issueKey));
  if ((record && (!Number.isSafeInteger(record.revision) || record.revision < 1 || !record.commitId)) ||
      (state !== undefined && (state.issueKey !== issueKey || !Array.isArray(state.approvals))) ||
      (record && !state)) {
    throw new Error('Invalid stored ticket record. Review its history before continuing.');
  }
  return record ?? {
    revision: 0, commitId: '',
    state: state ?? { issueKey, updatedAt: new Date().toISOString(), analysis: null, approvals: [] },
  };
}

export async function getIssueSignoffState(issueKey: string): Promise<IssueSignoffState> {
  return (await readTicket(issueKey.trim().toUpperCase())).state;
}

// The callback can be replayed on a newer snapshot. Keep external side effects outside it.
export async function updateIssueSignoffState(
  issueKey: string,
  change: (current: IssueSignoffState) => IssueSignoffState,
): Promise<IssueSignoffState> {
  const key = issueKey.trim().toUpperCase();
  let current = await readTicket(key);
  for (let attempt = 0; attempt < 4; attempt++) {
    const changed = change(current.state);
    if (changed === current.state) return current.state;
    const next = {
      revision: current.revision + 1,
      commitId: randomUUID(),
      state: { ...changed, issueKey: key, updatedAt: new Date().toISOString() },
    };
    const expected = current.revision === 0
      ? FilterConditions.notExists() : FilterConditions.equalTo(current.revision);
    try {
      await kvs.transact().set(key, next, {
        entityName: TICKET_ENTITY,
        conditions: new Filter<VersionedTicket>().and('revision', expected),
      }).execute();
      return next.state;
    } catch (error) {
      const observed = await readTicket(key);
      if (observed.commitId === next.commitId) return observed.state;
      if (observed.revision === current.revision) throw error;
      // Only a competing commit at exactly the proposed revision proves our write lost.
      // A later revision could already include it after a lost acknowledgement.
      if (observed.revision !== next.revision) break;
      current = observed;
    }
  }
  throw new Error('Concurrent ticket updates. Refresh the checklist and inspect the audit trail before retrying.');
}

const DAILY_REVIEW_LIMIT_PER_MODEL = 30;
const REVIEW_RESERVATION_MS = 35_000;

interface ReviewQuotaRecord {
  revision: number;
  commitId: string;
  state: Record<string, number>;
}

// KVS isolates this namespace per installation. The existing entity supports an
// atomic conditional update without an additional storage or permission declaration.
export async function reserveAiReview(modelKey: string, cacheKey: string): Promise<
  'reserved' | 'rate_limited' | 'unavailable'
> {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const key = `ai-review-quota:${day}:${modelKey}`;
  const entity = kvs.entity<ReviewQuotaRecord>(TICKET_ENTITY);
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await entity.get(key);
    if ((current?.state[cacheKey] ?? 0) > now) return 'unavailable';
    const revision = current?.revision ?? 0;
    if (revision >= DAILY_REVIEW_LIMIT_PER_MODEL) return 'rate_limited';
    const next = {
      revision: revision + 1,
      commitId: randomUUID(),
      state: { ...current?.state, [cacheKey]: now + REVIEW_RESERVATION_MS },
    };
    const expected = current ? FilterConditions.equalTo(revision) : FilterConditions.notExists();
    try {
      await kvs.transact().set(key, next, {
        entityName: TICKET_ENTITY,
        conditions: new Filter<ReviewQuotaRecord>().and('revision', expected),
      }, { ttl: { value: 2, unit: 'DAYS' } }).execute();
      return 'reserved';
    } catch (error) {
      const observed = await entity.get(key);
      if (observed?.commitId === next.commitId) return 'reserved';
      if (!observed || observed.revision === revision) throw error;
    }
  }
  return 'unavailable';
}
