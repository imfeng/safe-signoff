import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockKvsStore = new Map<string, unknown>();
const mockSecretStore = new Map<string, string>();
const mockJiraCalls: Array<{ url: string; method: string; body?: unknown }> = [];

let mockGrantPermissions = true;
let mockIssueDescriptionJson: string | null = null;
let mockPortalPropertyPayload: Record<string, unknown> | null = null;

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => mockKvsStore.get(key)),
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

describe('Forge Rovo Actions, UI Kit Resolvers, and Allowlisted Safe Service Client (Mocked Atlassian APIs)', () => {
  beforeEach(() => {
    mockGrantPermissions = true;
    mockKvsStore.clear();
    mockSecretStore.clear();
    mockJiraCalls.length = 0;
    mockIssueDescriptionJson = null;
    mockPortalPropertyPayload = null;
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
