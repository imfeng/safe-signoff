import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockKvsStore = new Map<string, unknown>();
const mockSecretStore = new Map<string, string>();
const mockJiraCalls: Array<{ url: string; method: string; body?: unknown }> = [];

let mockGrantPermissions = true;
let mockIssueDescriptionJson: string | null = null;
let mockPortalPropertyPayload: Record<string, unknown> | null = null;

type TestTicket = { revision: number; commitId: string; state: import('../src/core/types').IssueSignoffState };
const mockTickets = new Map<string, TestTicket>();
let mockBeforeCommit: ((value: TestTicket) => Promise<void>) | undefined;
let mockLostAck = false;
let mockConflicts = 0;

vi.mock('@forge/kvs', async (importOriginal) => ({
  ...await importOriginal<typeof import('@forge/kvs')>(),
  kvs: {
    get: vi.fn(async (key: string) => mockKvsStore.get(key)),
    entity: (name: string) => {
      expect(name).toBe('ticket-signoff');
      return { get: async (key: string) => structuredClone(mockTickets.get(key)) };
    },
    transact: () => ({
      set: (key: string, value: TestTicket, opts: { entityName: string; conditions: {
        filters(): { property: string; condition: string; values: unknown[] }[];
      } }) => ({
        execute: async () => {
          await mockBeforeCommit?.(value);
          expect(opts.entityName).toBe('ticket-signoff');
          const filters = opts.conditions.filters();
          expect(filters).toHaveLength(1);
          const [filter] = filters;
          expect(filter.property).toBe('revision');
          const stored = mockTickets.get(key);
          const matches = filter.condition === 'NOT_EXISTS'
            ? stored === undefined
            : filter.condition === 'EQUAL_TO' && stored?.revision === filter.values[0];
          if (!matches) {
            mockConflicts++;
            throw new Error('Condition failed');
          }
          mockTickets.set(key, structuredClone(value));
          if (mockLostAck) throw new Error('Lost response after commit');
        },
      }),
    }),
    set: vi.fn(async (key: string, val: unknown) => {
      mockKvsStore.set(key, val);
    }),
    getSecret: vi.fn(async (key: string) => mockSecretStore.get(key)),
    setSecret: vi.fn(async (key: string, val: string) => {
      mockSecretStore.set(key, val);
    }),
    deleteSecret: vi.fn(async (key: string) => {
      mockSecretStore.delete(key);
    }),
  },
}));

vi.mock('@forge/api', () => {
  const route = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, str, i) => acc + str + (values[i] !== undefined ? String(values[i]) : ''), '');

  const requestJira = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const parsedBody = init?.body ? JSON.parse(init.body) : undefined;
    mockJiraCalls.push({ url, method, body: parsedBody });

    if (url.startsWith('/rest/servicedeskapi/request/')) return { ok: mockGrantPermissions };
    if (url.startsWith('/rest/api/3/mypermissions?')) {
      const names = new URL(url, 'https://jira.invalid').searchParams.get('permissions')!.split(',');
      return { ok: true, json: async () => ({
        permissions: Object.fromEntries(names.map(name => [name, { havePermission: mockGrantPermissions }])),
      }) };
    }

    if (url.startsWith('/rest/api/3/user?accountId=')) {
      const accountId = url.split('=')[1];
      return {
        ok: true,
        status: 200,
        json: async () => ({ displayName: `Approver ${accountId}` }),
      };
    }

    if (url.endsWith('/properties') && method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          keys: mockPortalPropertyPayload ? [{ key: 'portal-prop-1' }] : [],
        }),
      };
    }

    if (url.includes('/properties/portal-prop-1') && method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          value: { 'safe-signoff-payload': mockPortalPropertyPayload },
        }),
      };
    }

    if (url.includes('?fields=description') && method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            description: mockIssueDescriptionJson
              ? {
                  type: 'doc',
                  version: 1,
                  content: [
                    {
                      type: 'codeBlock',
                      content: [{ type: 'text', text: mockIssueDescriptionJson }],
                    },
                  ],
                }
              : null,
          },
        }),
      };
    }

    if (url.endsWith('/editmeta') && method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            customfield_10088: {
              name: 'Treasury Risk Verdict',
              key: 'treasury-risk-level-field',
            },
          },
        }),
      };
    }

    if (url.endsWith('/comment') && method === 'POST') {
      return {
        ok: true,
        status: 201,
        json: async () => ({ id: 'comment-9001' }),
      };
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({}),
      text: async () => '',
    };
  });

  return {
    default: {
      asApp: () => ({ requestJira: (url: string, init?: { method?: string; body?: string }) => {
        if (url.includes('/mypermissions') || url.includes('/servicedeskapi/request/')) {
          throw new Error('Caller access checks must run asUser');
        }
        return requestJira(url, init);
      } }),
      asUser: () => ({ requestJira }),
    },
    getAppContext: () => ({ appAri: { appId: "portal-prop-1" } }),
    route,
    fetch: vi.fn(),
  };
});

import realMainnetFixtures from './fixtures/real-mainnet-safe-txs.json';
import { SAFE_TRANSACTION_PRESETS } from '../src/core';
import {
  decodeSafeTransactionAction,
  evaluateTreasuryTicketAction,
  postTreasuryReviewAction,
} from '../src/backend/rovoActions';
import { fetchTransactionFromSafeService } from '../src/backend/safeServiceClient';
import { resolverHandler } from '../src/backend/resolvers';
import { AI_REVIEWERS, type AiReviewBinding } from '../src/core/aiCrossCheck';
import { reserveAiReview } from '../src/backend/storage';

describe('Forge Rovo Actions, UI Kit Resolvers, and Allowlisted Safe Service Client (Mocked Atlassian APIs)', () => {
  beforeEach(() => {
    mockTickets.clear();
    mockBeforeCommit = undefined;
    mockLostAck = false;
    mockConflicts = 0;
    mockGrantPermissions = true;
    mockKvsStore.clear();
    mockSecretStore.clear();
    mockJiraCalls.length = 0;
    mockIssueDescriptionJson = null;
    mockPortalPropertyPayload = null;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('runs only for the current issue binding, caches the model answer, and posts it as plain text on request', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test-only-key');
    const provider = vi.fn<typeof fetch>().mockImplementation(async (_url, options) => {
      const request = JSON.parse(String(options?.body));
      return new Response(JSON.stringify({
        model: request.model,
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          verdict: 'PASS',
          sentence: 'This transfer matches the treasury policy.',
          risk: 'The reviewer must confirm the intended wallet address.',
          checks: [{ label: 'Recipient', result: 'ok', note: 'Allowed & within the cap.' }],
        }) } }],
      }));
    });
    vi.stubGlobal('fetch', provider);
    mockIssueDescriptionJson = JSON.stringify(SAFE_TRANSACTION_PRESETS[0].input);
    const call = (functionKey: string, payload = {} as Record<string, unknown>) => resolverHandler({
      call: { functionKey, payload }, context: { extension: { issue: { key: 'TREAS-42' } } } as never,
    }, { principal: { accountId: 'reader' } });
    const before = await call('getIssueState') as { aiConfigured: boolean; aiBinding: AiReviewBinding };
    expect(before.aiConfigured).toBe(true);
    expect(provider).not.toHaveBeenCalled();

    const request = { model: AI_REVIEWERS[0].key, binding: before.aiBinding, issueKey: 'WRONG-2' };
    const first = await call('runAiCrossCheck', request);
    expect(first).toMatchObject({ status: 'done', binding: before.aiBinding, review: { verdict: 'PASS' } });
    expect(await call('runAiCrossCheck', request)).toEqual(first);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(mockJiraCalls.some(({ url, method }) => url.endsWith('/comment') && method === 'POST')).toBe(false);

    expect(await call('postAiCrossCheckReport', { binding: before.aiBinding, completed: ['deepseek'] }))
      .toEqual({ commentId: 'comment-9001' });
    const comment = mockJiraCalls.find(({ url, method }) => url.endsWith('/comment') && method === 'POST');
    expect(comment?.url).toBe('/rest/api/3/issue/TREAS-42/comment');
    expect(comment?.body).toMatchObject({ body: { content: expect.arrayContaining([
      { type: 'paragraph', content: [{ type: 'text', text: '1 / 3 answered' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Recipient — ok · Allowed & within the cap.' }] },
    ]) } });

    await call('analyzeAndAttachTransaction', { issueKey: 'TREAS-42', ...SAFE_TRANSACTION_PRESETS[1].input });
    expect(await call('runAiCrossCheck', request)).toEqual({ status: 'outdated' });
    await expect(call('postAiCrossCheckReport', { binding: before.aiBinding, completed: ['deepseek'] }))
      .rejects.toThrow('out of date');
    expect(provider).toHaveBeenCalledTimes(1);

    vi.stubEnv('OPENROUTER_API_KEY', '');
    const current = await call('getIssueState') as typeof before;
    expect(current.aiConfigured).toBe(false);
    expect(await call('runAiCrossCheck', { ...request, binding: current.aiBinding }))
      .toEqual({ status: 'not_configured' });
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('reserves at most thirty uncached reviews per model per day and rejects a duplicate in flight', async () => {
    const sameRequest = await Promise.all([
      reserveAiReview('deepseek', 'same-cache-key'),
      reserveAiReview('deepseek', 'same-cache-key'),
    ]);
    expect(sameRequest.sort()).toEqual(['reserved', 'unavailable']);
    for (let i = 0; i < 29; i++) {
      expect(await reserveAiReview('deepseek', `review-${i}`)).toBe('reserved');
    }
    expect(await reserveAiReview('deepseek', 'over-budget')).toBe('rate_limited');
    expect(await reserveAiReview('gpt', 'same-cache-key')).toBe('reserved');
  });

  it('requires caller permissions before accessing issue records or changing policy', async () => {
    mockGrantPermissions = false;
    for (const functionKey of ['getIssueState', 'recordApprovalDecision', 'analyzeAndAttachTransaction',
      'getPolicyConfig', 'savePolicyConfig', 'resetPolicyDefaults', 'postReviewToJira']) {
      await expect(resolverHandler({
        call: { functionKey, payload: { issueKey: 'TREAS-42' } }, context: {} as never,
      }, { principal: { accountId: 'reader' } })).rejects.toThrow(/permission/);
    }
    await expect(evaluateTreasuryTicketAction({ issueKey: 'TREAS-42' })).rejects.toThrow(/permission/);
    await expect(postTreasuryReviewAction({ issueKey: 'TREAS-42' })).rejects.toThrow(/permission/);
    expect(mockKvsStore.size).toBe(0);
    expect(mockJiraCalls.every(call => call.url.startsWith('/rest/api/3/mypermissions?'))).toBe(true);
  });

  it('limits portal results to the request summary and checks caller access on cached reads', async () => {
    mockPortalPropertyPayload = { ...SAFE_TRANSACTION_PRESETS[0].input };
    // The portal persists the normalized transaction, including an independent digest.
    const claimedSafeTxHash = '0x' + '12'.repeat(32);
    mockPortalPropertyPayload.claimedSafeTxHash = claimedSafeTxHash;
    const read = () => resolverHandler({
      call: { functionKey: 'getPortalSummary', payload: { issueKey: 'TREAS-42' } }, context: {} as never,
    }, { principal: { accountId: 'customer' } });
    const summary = await read() as { state: Record<string, unknown>; policy: Record<string, unknown> };
    expect(Object.keys(summary.state)).toEqual(['analysis']);
    expect(summary.state.analysis).toMatchObject({
      policyDecision: 'BLOCK', transaction: { claimedSafeTxHash },
      riskFlags: expect.arrayContaining([expect.objectContaining({ code: 'HASH_MISMATCH_TAMPERING' })]),
    });
    expect(Object.keys(summary.policy).sort()).toEqual(['policyName', 'requiredJiraApprovals']);
    mockGrantPermissions = false;
    await expect(read()).rejects.toThrow(/request access/i);
  });

  it('executes Rovo decodeSafeTransactionAction deterministically on raw Safe JSON', async () => {
    const bybitPreset = SAFE_TRANSACTION_PRESETS[1];
    const res = await decodeSafeTransactionAction({
      transactionInput: JSON.stringify(bybitPreset.input),
    });

    expect(res.policyDecision).toBe('BLOCK');
    expect(res.overallSeverity).toBe('CRITICAL');
    expect(res.hashes.safeTxHash).toBe(
      '0xa847b2a195e76cc8b700484cdbee25d0e8dc48bc7ae02b114dca566646a2118c',
    );
    expect(res.riskFlags.map((f) => f.code)).toContain('DELEGATECALL_SELECTOR_SPOOFING');
  });

  it('auto-discovers portal properties in evaluateTreasuryTicketAction and posts structured review + custom field in postTreasuryReviewAction', async () => {
    const payrollPreset = SAFE_TRANSACTION_PRESETS[0];
    mockPortalPropertyPayload = { ...payrollPreset.input };

    const evalRes = await evaluateTreasuryTicketAction(
      {
        context: { jira: { issueKey: 'TREAS-42' } },
      },
      { accountId: 'acc-reviewer-1' },
    );

    expect(evalRes.issueKey).toBe('TREAS-42');
    expect(evalRes.policyDecision).toBe('PASS');
    expect(evalRes.auditStatus.approvalsMet).toBe(false);

    const postRes = await postTreasuryReviewAction(
      {
        issueKey: 'TREAS-42',
        reviewerNote: 'Checked against Q4 payroll schedule.',
      },
      { accountId: 'acc-reviewer-1' },
    );

    expect(postRes.status).toBe('REVIEW_POSTED');
    expect(postRes.commentId).toBe('comment-9001');
    expect(postRes.riskFieldUpdate.updatedProperty).toBe(true);
    expect(postRes.riskFieldUpdate.updatedCustomFieldId).toBe('customfield_10088');
    expect(postRes.riskFieldUpdate.updatedLabels).toBe(true);

    const commentCall = mockJiraCalls.find((c) => c.url === '/rest/api/3/issue/TREAS-42/comment');
    expect(commentCall).toBeDefined();
    const commentJsonStr = JSON.stringify(commentCall?.body);
    expect(commentJsonStr).toContain(evalRes.hashes.safeTxHash);
    expect(commentJsonStr).toContain(evalRes.hashes.domainSeparator);
    expect(commentJsonStr).toContain('Jira approvals with a reviewer-reported hardware check for this hash: 0');
  });

  it('enforces hardware-wallet attestation and active hash binding in UI Kit resolver recordApprovalDecision', async () => {
    const invokeResolver = async (name: string, payload: Record<string, unknown>, accountId = 'acc-signer-1') => {
      return resolverHandler(
        {
          call: { functionKey: name, payload },
          context: {} as never,
        },
        { principal: { accountId } },
      );
    };

    const attachRes = (await invokeResolver('analyzeAndAttachTransaction', {
      issueKey: 'TREAS-77',
      ...SAFE_TRANSACTION_PRESETS[0].input,
    })) as {
      state: { analysis: { hashes: { safeTxHash: string } } };
      auditIntegrity: { validCountForActiveHash: number };
    };

    const activeHash = attachRes.state.analysis.hashes.safeTxHash;

    // Reject approval if hardwareWalletVerified is false
    await expect(
      invokeResolver('recordApprovalDecision', {
        issueKey: 'TREAS-77',
        decision: 'APPROVED',
        attestedSafeTxHash: activeHash,
        hardwareWalletVerified: false,
      }),
    ).rejects.toThrow(/physical hardware wallet/);

    // Reject approval if attestedSafeTxHash does not match active decoded transaction
    await expect(
      invokeResolver('recordApprovalDecision', {
        issueKey: 'TREAS-77',
        decision: 'APPROVED',
        attestedSafeTxHash: '0xdeadbeef00000000000000000000000000000000000000000000000000000000',
        hardwareWalletVerified: true,
      }),
    ).rejects.toThrow(/does not match/);

    // Two distinct hardware-verified signers reach quorum (2/2)
    await invokeResolver(
      'recordApprovalDecision',
      {
        issueKey: 'TREAS-77',
        decision: 'APPROVED',
        attestedSafeTxHash: activeHash,
        hardwareWalletVerified: true,
        note: 'Verified on Ledger Flex',
      },
      'acc-signer-1',
    );

    const secondSignoff = (await invokeResolver(
      'recordApprovalDecision',
      {
        issueKey: 'TREAS-77',
        decision: 'APPROVED',
        attestedSafeTxHash: activeHash,
        hardwareWalletVerified: true,
        note: 'Verified on Trezor Safe 5',
      },
      'acc-signer-2',
    )) as {
      auditIntegrity: { chainIntact: boolean; validCountForActiveHash: number };
    };

    expect(secondSignoff.auditIntegrity.chainIntact).toBe(true);
    expect(secondSignoff.auditIntegrity.validCountForActiveHash).toBe(2);

    const blocked = await invokeResolver('analyzeAndAttachTransaction', {
      issueKey: 'TREAS-77', ...SAFE_TRANSACTION_PRESETS[1].input,
    }) as typeof attachRes;
    const decision = { issueKey: 'TREAS-77', decision: 'APPROVED', hardwareWalletVerified: true,
      attestedSafeTxHash: blocked.state.analysis.hashes.safeTxHash };
    await expect(invokeResolver('recordApprovalDecision', decision)).rejects.toThrow(/policy blocks/i);
    await expect(invokeResolver('recordApprovalDecision', { ...decision, decision: 'REJECTED' })).resolves.toBeDefined();

  });

  const issueKey = 'TREAS-100';
  const invoke = (functionKey: string, payload: Record<string, unknown>, accountId: string) =>
    resolverHandler({ call: { functionKey, payload: { issueKey, ...payload } }, context: {} as never },
      { principal: { accountId } });

  async function attach(index: number) {
    const result = await invoke('analyzeAndAttachTransaction', { ...SAFE_TRANSACTION_PRESETS[index].input }, 'operator') as { state: TestTicket['state'] };
    return result.state;
  }

  function approve(hash: string, account: string) {
    return invoke('recordApprovalDecision', {
      decision: 'APPROVED', attestedSafeTxHash: hash, hardwareWalletVerified: true,
    }, account);
  }

  // Pause a selected proposal after reading its base revision but before the atomic condition.
  function pauseProposal(matches: (value: TestTicket) => boolean) {
    let release!: () => void;
    let signal!: () => void;
    const paused = new Promise<void>(resolve => { signal = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    mockBeforeCommit = async value => {
      if (!matches(value)) return;
      signal();
      await gate;
    };
    return { paused, release };
  }

  it('rebases concurrent decisions during legacy migration and preserves both digest links', async () => {
    const legacy = await attach(0);
    mockTickets.clear();
    mockKvsStore.set('issue-signoff:' + issueKey, legacy);
    const hash = legacy.analysis!.hashes.safeTxHash;
    const gate = pauseProposal(value => value.state.updatedBy === 'reviewer-A');
    const first = approve(hash, 'reviewer-A');
    await gate.paused;
    await approve(hash, 'reviewer-B');
    gate.release();
    await first;
    const result = await evaluateTreasuryTicketAction({ issueKey });
    expect(result.auditStatus.approvals.map(record => record.accountId)).toEqual(['reviewer-B', 'reviewer-A']);
    expect(result.auditStatus.chainIntact).toBe(true);
    expect(result.auditStatus.approvalsMet).toBe(true);
    expect(mockConflicts).toBe(1);
    expect(legacy.approvals).toEqual([]);
  });

  it('migrates an already approved legacy ticket without discarding its first decision', async () => {
    const original = await attach(0);
    const hash = original.analysis!.hashes.safeTxHash;
    await approve(hash, 'legacy-reviewer');
    const legacy = mockTickets.get(issueKey)!.state;
    mockKvsStore.set('issue-signoff:' + issueKey, legacy);
    mockTickets.clear();
    await approve(hash, 'second-reviewer');
    const result = await evaluateTreasuryTicketAction({ issueKey });
    expect(result.auditStatus.approvals[0]).toEqual(legacy.approvals[0]);
    expect(result.auditStatus.validCountForActiveHash).toBe(2);
    expect(result.auditStatus.chainIntact).toBe(true);
  });

  it('refuses an old-hash approval when reattachment wins the transaction', async () => {
    const original = await attach(0);
    const gate = pauseProposal(value => value.state.updatedBy === 'reviewer');
    const pending = approve(original.analysis!.hashes.safeTxHash, 'reviewer');
    await gate.paused;
    const replacement = await attach(1);
    gate.release();
    await expect(pending).rejects.toThrow(/does not match/);
    expect(mockTickets.get(issueKey)?.state.analysis?.hashes).toEqual(replacement.analysis!.hashes);
    expect(mockTickets.get(issueKey)?.state.approvals).toEqual([]);
  });

  it('preserves an approval overlapping a Rovo comment and posts exactly once', async () => {
    const original = await attach(0);
    const gate = pauseProposal(value => !!value.state.lastRovoReviewAt);
    const post = postTreasuryReviewAction({ issueKey });
    await gate.paused;
    await approve(original.analysis!.hashes.safeTxHash, 'reviewer');
    gate.release();
    await post;
    expect(mockTickets.get(issueKey)?.state.approvals).toHaveLength(1);
    expect(mockTickets.get(issueKey)?.state.lastRovoReviewAt).toBeTruthy();
    expect(mockJiraCalls.filter(call => call.url.endsWith('/comment'))).toHaveLength(1);
  });

  it('recognizes its committed revision after a lost acknowledgement', async () => {
    const original = await attach(0);
    mockLostAck = true;
    await approve(original.analysis!.hashes.safeTxHash, 'reviewer');
    expect(mockTickets.get(issueKey)?.state.approvals).toHaveLength(1);
    expect(mockTickets.get(issueKey)?.revision).toBe(2);
  });

  it('fetches from allowlisted api.safe.global and detects gateway tampering if returned payload disagrees with URL safeTxHash', async () => {
    const fixture = realMainnetFixtures[1];
    const validUrl = `https://app.safe.global/transactions/tx?safe=eth:${fixture.rawApiPayload.safe}&id=multisig_${fixture.rawApiPayload.safe}_${fixture.expectedSafeTxHash}`;

    const mockFetchOk = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(fixture.rawApiPayload),
    })) as unknown as typeof fetch;

    const fetched = await fetchTransactionFromSafeService(validUrl, {
      apiKey: 'test-token',
      fetchImpl: mockFetchOk,
    });
    expect(fetched.safeAddress).toBe(fixture.rawApiPayload.safe);
    expect(fetched.claimedSafeTxHash).toBe(fixture.expectedSafeTxHash);

    const otherFixture = realMainnetFixtures[0];
    const substituted = await fetchTransactionFromSafeService(validUrl, {
      fetchImpl: vi.fn(async () => ({
        ok: true, text: async () => JSON.stringify(otherFixture.rawApiPayload),
      })) as unknown as typeof fetch,
    });
    const { analyzeSafeTransaction: analyze } = await import('../src/core');
    expect(substituted.claimedSafeTxHash).toBe(fixture.expectedSafeTxHash);
    expect(analyze(substituted).policyDecision).toBe('BLOCK');
    expect(analyze(substituted).riskFlags.map(flag => flag.code)).toContain('HASH_MISMATCH_TAMPERING');

    // Simulate compromised Safe Gateway returning altered `to` address for the same URL hash!
    const tamperedPayload = {
      ...fixture.rawApiPayload,
      to: '0x96221423681A6d52E184D440a8eFCEbB105C7242',
    };
    const mockFetchTampered = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(tamperedPayload),
    })) as unknown as typeof fetch;

    const tamperedTx = await fetchTransactionFromSafeService(validUrl, {
      fetchImpl: mockFetchTampered,
    });
    const { analyzeSafeTransaction } = await import('../src/core');
    const tamperedAnalysis = analyzeSafeTransaction(tamperedTx);
    expect(tamperedAnalysis.policyDecision).toBe('BLOCK');
    expect(tamperedAnalysis.riskFlags.map((f) => f.code)).toContain('HASH_MISMATCH_TAMPERING');
  });
});
