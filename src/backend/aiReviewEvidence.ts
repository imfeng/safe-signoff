import { parseUnits } from 'ethers';
import { createHash } from 'node:crypto';
import { lookupCanonicalContract } from '../core/knownContracts';
import { findAllowlistEntry } from '../core/defaultPolicy';
import type { AiReviewBinding } from '../core/aiCrossCheck';
import type { DecodedParameter, SafeSignoffAnalysis, TreasuryPolicy } from '../core/types';

const ADDRESS = /^0x[0-9a-f]{40}$/i;
const AMOUNT = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
const decimal = (value: string) => AMOUNT.test(value) ? value : null;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function toRawAmount(value: string, decimals: number): string | null {
  try {
    return parseUnits(value, decimals).toString();
  } catch {
    return null;
  }
}

function permittedParameter(param: DecodedParameter) {
  // ABI-generated field names only. Never include bytes, arbitrary strings, or formatted labels.
  if ((param.type === 'address' && ADDRESS.test(param.value)) ||
      (/^uint\d{0,3}$/.test(param.type) && /^\d+$/.test(param.value))) {
    return [{ name: param.name, value: param.value }];
  }
  return [];
}

export function buildAiReviewEvidence(analysis: SafeSignoffAnalysis, policy: TreasuryPolicy) {
  const tx = analysis.transaction;
  const { safeTxHash, domainSeparator, messageHash } = analysis.hashes;
  const calls = analysis.flattenedCalls.map((call) => {
    const token = call.tokenDetail;
    return {
      index: call.callIndex,
      to: call.to,
      operation: call.operationName,
      category: call.category,
      method: call.method,
      selector: call.selector,
      canonicalContractKind: lookupCanonicalContract(call.to)?.kind ?? null,
      valueWei: call.value,
      params: call.params.flatMap(permittedParameter),
      token: token ? {
        address: token.tokenAddress,
        symbol: token.isKnownToken ? token.tokenSymbol : null,
        decimals: token.isKnownToken ? token.tokenDecimals : null,
        counterparty: token.counterparty,
        rawAmount: token.rawAmount,
        action: token.action,
        unlimited: token.isUnlimitedApproval,
      } : null,
    };
  });
  const addresses = new Set([tx.refundReceiver]);
  const tokens = new Map<string, { symbol: string; decimals: number }>();
  for (const call of calls) {
    addresses.add(call.to);
    for (const param of call.params) {
      if (ADDRESS.test(param.value)) addresses.add(param.value);
    }
    if (call.token) {
      addresses.add(call.token.counterparty);
      if (call.token.symbol && call.token.decimals !== null) {
        tokens.set(call.token.address, { symbol: call.token.symbol, decimals: call.token.decimals });
      }
    }
  }

  return {
    transaction: {
      chainId: tx.chainId,
      walletAddress: tx.safeAddress,
      nonce: tx.nonce,
      safeVersion: tx.safeVersion,
      baseGas: tx.baseGas,
      safeTxGas: tx.safeTxGas,
      gasPrice: tx.gasPrice,
      gasToken: tx.gasToken,
      refundReceiver: tx.refundReceiver,
    },
    calls,
    amounts: {
      totalNativeValueWei: analysis.aggregates.totalNativeValueWei,
      tokenOutflows: analysis.aggregates.tokenOutflows.map((token) => ({
        address: token.tokenAddress,
        rawAmount: token.rawTotal,
      })),
    },
    rules: {
      allowedChainIds: policy.allowedChainIds,
      maxNativeValueEth: decimal(policy.maxNativeValueEth),
      expectedNonce: tx.expectedCurrentNonce ?? policy.safeCurrentNonces[`${tx.chainId}:${tx.safeAddress}`] ?? null,
      requireAllowlistForTargets: policy.requireAllowlistForTargets,
      requireAllowlistForRecipients: policy.requireAllowlistForRecipients,
      allowlistedAddressesOnThisChain: Array.from(addresses).flatMap((address) => {
        const match = findAllowlistEntry(policy, address, tx.chainId);
        return match ? [{ address, allowDelegateCall: Boolean(match.allowDelegateCall) }] : [];
      }),
      tokenLimits: Array.from(tokens).flatMap(([address, { symbol, decimals }]) => {
        const limit = policy.tokenLimits.find((entry) => entry.symbol.toUpperCase() === symbol.toUpperCase());
        return limit ? [{
          address,
          maxTransferRaw: toRawAmount(limit.maxTransferAmount, decimals),
          maxApproveRaw: toRawAmount(limit.maxApproveAmount, decimals),
        }] : [];
      }),
    },
    // Finding identifiers provide a cross-reference without exposing labels, prose, severity, or the app verdict.
    findings: analysis.riskFlags.map(({ code, callIndex }) => ({ code, callIndex })),
    hashes: { safeTxHash, domainSeparator, messageHash, claimedSafeTxHash: tx.claimedSafeTxHash ?? null },
  };
}

export type AiReviewEvidence = ReturnType<typeof buildAiReviewEvidence>;

export function aiReviewBinding(
  analysis: SafeSignoffAnalysis,
  policy: TreasuryPolicy,
  evidence = buildAiReviewEvidence(analysis, policy),
): AiReviewBinding {
  const { updatedAt, updatedBy, policyName, allowlist, ...rules } = policy;
  return {
    safeTxHash: analysis.hashes.safeTxHash,
    policyVersion: digest({
      version: 1,
      ...rules,
      allowlist: allowlist.map(({ address, chains, allowDelegateCall }) => ({ address, chains, allowDelegateCall })),
    }),
    // Claimed hash, chain on legacy wallets and expected nonce can change without changing safeTxHash.
    evidenceVersion: digest(evidence),
  };
}
