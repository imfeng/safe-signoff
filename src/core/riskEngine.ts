import { formatEther, formatUnits, getAddress, keccak256, parseEther, parseUnits, toUtf8Bytes, ZeroAddress } from 'ethers';
import { decodeCall, flattenDecodedCalls } from './decoder';
import { createDefaultTreasuryPolicy, findAllowlistEntry } from './defaultPolicy';
import { computeSafeTransactionHashes } from './eip712';
import { getChainMetadata, lookupCanonicalContract, lookupKnownToken } from './knownContracts';
import { normalizeSafeTransaction } from './parser';
import {
  AuditApprovalRecord,
  DecodedCall,
  NormalizedSafeTransaction,
  PolicyDecision,
  RiskFlag,
  RiskSeverity,
  SafeSignoffAnalysis,
  SafeTransactionInput,
  TreasuryPolicy,
} from './types';

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0,
};

const SEVERITY_SCORE_WEIGHT: Record<RiskSeverity, number> = {
  CRITICAL: 55,
  HIGH: 30,
  MEDIUM: 15,
  LOW: 5,
  INFO: 0,
};

export function analyzeSafeTransaction(
  input: SafeTransactionInput | NormalizedSafeTransaction,
  policyInput?: TreasuryPolicy,
  nowIso?: string,
): SafeSignoffAnalysis {
  const policy = policyInput ?? createDefaultTreasuryPolicy();
  const tx: NormalizedSafeTransaction =
    'operationName' in input && 'chainShortName' in input
      ? input
      : normalizeSafeTransaction(input as SafeTransactionInput);

  const hashes = computeSafeTransactionHashes(tx);
  const decodedCall = decodeCall({
    chainId: tx.chainId,
    safeAddress: tx.safeAddress,
    to: tx.to,
    value: tx.value,
    data: tx.data,
    operation: tx.operation,
    callIndex: '0',
    depth: 0,
  });

  const flattenedCalls = flattenDecodedCalls(decodedCall);
  const riskFlags: RiskFlag[] = [];
  const chainMeta = getChainMetadata(tx.chainId);

  // 1. Verify claimedSafeTxHash if supplied (detects gateway/UI payload replacement like Feb 2025 Bybit attack)
  if (tx.claimedSafeTxHash && tx.claimedSafeTxHash.toLowerCase() !== hashes.safeTxHash.toLowerCase()) {
    riskFlags.push({
      id: 'hash-mismatch',
      code: 'HASH_MISMATCH_TAMPERING',
      severity: 'CRITICAL',
      title: 'SafeTxHash mismatch (potential payload tampering)',
      detail: `Claimed safeTxHash (${tx.claimedSafeTxHash}) does NOT match the deterministic EIP-712 hash (${hashes.safeTxHash}) computed from the transaction parameters.`,
      remediation:
        'DO NOT SIGN. Treat as active front-end or API tampering. Independently verify the proposal source and discard this transaction.',
    });
  }

  // 2. Check allowed chain policy
  if (!policy.allowedChainIds.includes(tx.chainId)) {
    riskFlags.push({
      id: `chain-${tx.chainId}`,
      code: 'CHAIN_NOT_ALLOWED',
      severity: 'HIGH',
      title: `Chain ${chainMeta.name} (chainId ${tx.chainId}) is not in Treasury Policy`,
      detail: `Transaction targets chainId ${tx.chainId}, which is outside allowed chains [${policy.allowedChainIds.join(', ')}].`,
      remediation: 'Verify chainId against the intended network or request a Treasury Policy exception from an administrator.',
    });
  }

  // 3. Check nonce gap / stale nonce
  const safeNonceKey = `${tx.chainId}:${tx.safeAddress}`;
  const expectedNonce =
    tx.expectedCurrentNonce !== undefined ? tx.expectedCurrentNonce : policy.safeCurrentNonces[safeNonceKey];

  if (expectedNonce !== undefined) {
    if (tx.nonce > expectedNonce) {
      const gap = tx.nonce - expectedNonce;
      riskFlags.push({
        id: `nonce-gap-${tx.nonce}`,
        code: 'NONCE_GAP',
        severity: gap > 2 ? 'HIGH' : 'MEDIUM',
        title: `Nonce gap detected (tx nonce ${tx.nonce} vs current Safe nonce ${expectedNonce})`,
        detail: `There are ${gap} unexecuted nonce slot(s) (${expectedNonce}..${tx.nonce - 1}) ahead of this transaction. Safe executes nonces strictly sequentially.`,
        remediation:
          'Review all queued proposals for nonces ' +
          `${expectedNonce} through ${tx.nonce - 1} before signing, or adjust the nonce to ${expectedNonce}.`,
      });
    } else if (tx.nonce < expectedNonce) {
      riskFlags.push({
        id: `nonce-stale-${tx.nonce}`,
        code: 'NONCE_STALE_OR_CONFLICT',
        severity: 'HIGH',
        title: `Stale or conflicting nonce (tx nonce ${tx.nonce} < current Safe nonce ${expectedNonce})`,
        detail: `Safe nonce ${tx.nonce} is below the expected current nonce ${expectedNonce}, indicating an already-executed nonce or competing replacement transaction.`,
        remediation: 'Do not sign stale proposals. Re-create the transaction at the current Safe nonce.',
      });
    }
  }

  // 4. Non-zero gas refund check (subtle Safe gas refund drain vector)
  if (BigInt(tx.gasPrice) > 0n) {
    const refundAddr = tx.refundReceiver;
    const isZero = refundAddr === ZeroAddress;
    const refundAllowlisted = !isZero && Boolean(findAllowlistEntry(policy, refundAddr, tx.chainId));
    if (isZero || !refundAllowlisted) {
      riskFlags.push({
        id: 'nonzero-gas-refund',
        code: 'NONZERO_GAS_REFUND_PARAMS',
        severity: 'MEDIUM',
        title: 'Non-zero Safe gas refund configured',
        detail: `gasPrice=${tx.gasPrice}, safeTxGas=${tx.safeTxGas}, baseGas=${tx.baseGas}, refundReceiver=${refundAddr}. Non-zero gas refund parameters reimburse the executor directly from Safe funds.`,
        remediation:
          'Standard institutional Safe transactions set gasPrice=0 so relayers/executors cannot extract excess gas refunds from the vault.',
      });
    }
  }

  // Track aggregated native & ERC-20 outflows across all leaf calls (prevents MultiSend split-evasion)
  let totalNativeValueWei = 0n;
  const tokenOutflowMap = new Map<
    string,
    { symbol: string; tokenAddress: string; decimals: number; rawTotal: bigint }
  >();

  // 5. Evaluate every call (top-level + unpacked MultiSend sub-calls)
  for (const call of flattenedCalls) {
    const isSelf = call.to.toLowerCase() === tx.safeAddress.toLowerCase();
    const canonical = lookupCanonicalContract(call.to);
    const knownToken = lookupKnownToken(tx.chainId, call.to);
    const targetAllowlist = findAllowlistEntry(policy, call.to, tx.chainId);

    // Count native ETH outflow on non-multisend-container calls (or top-level if not multisend)
    if (call.category !== 'multisend') {
      totalNativeValueWei += BigInt(call.value);
    } else if (BigInt(call.value) > 0n) {
      totalNativeValueWei += BigInt(call.value);
    }

    // 5a. DELEGATECALL checks
    if (call.operation === 1) {
      const isTrustedMultiSendCallOnly = canonical?.kind === 'multisend_call_only' && call.depth === 0;
      const isCanonicalMultiSend = canonical?.kind === 'multisend' && call.depth === 0;
      const explicitlyAllowedDelegate = Boolean(targetAllowlist?.allowDelegateCall);

      if (call.depth > 0) {
        riskFlags.push({
          id: `nested-delegatecall-${call.callIndex}`,
          code: 'NESTED_DELEGATECALL',
          severity: 'CRITICAL',
          callIndex: call.callIndex,
          title: `Nested DELEGATECALL inside batch (call #${call.callIndex})`,
          detail: `Sub-transaction #${call.callIndex} executes DELEGATECALL to ${call.to} in the Safe's own storage context, allowing arbitrary overwrite of owners, threshold, or masterCopy slot 0.`,
          remediation:
            'REJECT IMMEDIATELY unless audited by smart-contract security. Use MultiSendCallOnly (operation=0 sub-calls) for treasury batches.',
        });
      } else if (!isTrustedMultiSendCallOnly && !isCanonicalMultiSend && !explicitlyAllowedDelegate) {
        riskFlags.push({
          id: `untrusted-delegatecall-${call.callIndex}`,
          code: 'UNTRUSTED_DELEGATECALL',
          severity: 'CRITICAL',
          callIndex: call.callIndex,
          title: `DELEGATECALL (operation=1) to untrusted contract ${call.to}`,
          detail: `Transaction delegates execution to ${call.toLabel ?? call.to}. In Safe proxies, DELEGATECALL grants full write access to the Safe's storage (including slot 0 implementation pointer, owners, and modules).`,
          remediation:
            'DO NOT SIGN. Standard transfers and DeFi interactions use CALL (operation=0). Only allowlisted MultiSendCallOnly contracts should use operation=1.',
        });

        // Detect selector spoofing (exact Feb 2025 Bybit exploit technique: ERC-20 transfer selector + operation=1)
        if (call.category === 'erc20') {
          riskFlags.push({
            id: `selector-spoofing-${call.callIndex}`,
            code: 'DELEGATECALL_SELECTOR_SPOOFING',
            severity: 'CRITICAL',
            callIndex: call.callIndex,
            title: `Deceptive ERC-20 ${call.method}() selector used with DELEGATECALL`,
            detail: `Call #${call.callIndex} uses standard ERC-20 selector ${call.selector} (${call.signature}) with operation=1 (DELEGATECALL) on ${call.to}. An attacker contract can implement ${call.method}() to overwrite storage slot 0 (Safe masterCopy hijack, identical to the Feb 2025 Bybit exploit vector).`,
            remediation:
              'CRITICAL EXPLOIT INDICATOR. Reject this transaction immediately and escalate to Security Incident Response.',
          });
        }
      } else if (isCanonicalMultiSend) {
        riskFlags.push({
          id: `multisend-delegate-capable-${call.callIndex}`,
          code: 'MULTISEND_DELEGATECALL_CAPABLE',
          severity: 'MEDIUM',
          callIndex: call.callIndex,
          title: 'Batch uses MultiSend instead of MultiSendCallOnly',
          detail: `Transaction calls ${call.toLabel ?? call.to} via DELEGATECALL. Unlike MultiSendCallOnly, MultiSend permits nested delegatecalls if crafted in packed bytes.`,
          remediation: 'Prefer Safe MultiSendCallOnly (0x40A2... / 0x9641...) for routine treasury batch payouts.',
        });
      }
    }

    // 5b. Safe Governance / Owner / Threshold / Module / Guard / Fallback / MasterCopy checks
    if (call.category === 'safe_governance') {
      const byName = Object.fromEntries(call.params.map((p) => [p.name, p.value]));

      if (
        call.method === 'addOwnerWithThreshold' ||
        call.method === 'removeOwner' ||
        call.method === 'swapOwner' ||
        call.method === 'changeThreshold'
      ) {
        const newThreshold = byName._threshold !== undefined ? Number(byName._threshold) : undefined;
        riskFlags.push({
          id: `gov-owner-${call.callIndex}`,
          code: 'OWNER_OR_THRESHOLD_CHANGE',
          severity: 'HIGH',
          callIndex: call.callIndex,
          title: `Safe signer / threshold modification: ${call.method}`,
          detail: `${call.summary} (call #${call.callIndex}). Modifies who controls the multisig treasury.`,
          remediation: 'Verify out-of-band with all existing Safe signers and confirm hardware wallet ownership of any new signer address.',
        });

        if (newThreshold === 1) {
          riskFlags.push({
            id: `gov-threshold-1-${call.callIndex}`,
            code: 'SINGLE_SIGNER_THRESHOLD',
            severity: 'CRITICAL',
            callIndex: call.callIndex,
            title: 'Multisig threshold reduced to 1 (single point of compromise)',
            detail: `Call #${call.callIndex} sets _threshold = 1, removing multi-party control over the Safe.`,
            remediation: 'Reject unless retiring an empty vault. Institutional treasuries must maintain threshold >= 2.',
          });
        }
      }

      if (call.method === 'enableModule' || call.method === 'disableModule') {
        riskFlags.push({
          id: `gov-module-${call.callIndex}`,
          code: 'MODULE_CHANGE',
          severity: call.method === 'enableModule' ? 'CRITICAL' : 'HIGH',
          callIndex: call.callIndex,
          title: `Safe module change: ${call.method}`,
          detail: `${call.summary}. Enabled Safe modules can execute arbitrary transactions WITHOUT collecting owner signatures.`,
          remediation: 'Audit the module contract address and verify governance authorization before signing.',
        });
      }

      if (
        call.method === 'setGuard' ||
        call.method === 'setModuleGuard' ||
        call.method === 'setFallbackHandler'
      ) {
        const targetAddr = byName.guard ?? byName.moduleGuard ?? byName.handler ?? '';
        const isRemovingGuard =
          (call.method === 'setGuard' || call.method === 'setModuleGuard') && targetAddr === ZeroAddress;
        riskFlags.push({
          id: `gov-guard-${call.callIndex}`,
          code: 'GUARD_OR_FALLBACK_CHANGE',
          severity: 'CRITICAL',
          callIndex: call.callIndex,
          title: isRemovingGuard
            ? `Disabling Safe security guard (${call.method} to 0x0)`
            : `Modifying Safe ${call.method}`,
          detail: `${call.summary}. Changing or removing a Guard or FallbackHandler alters on-chain transaction enforcement hooks.`,
          remediation: 'Confirm change-control authorization from the CISO / Security Architecture team.',
        });
      }

      if (call.method === 'changeMasterCopy') {
        riskFlags.push({
          id: `gov-mastercopy-${call.callIndex}`,
          code: 'PROXY_IMPLEMENTATION_UPGRADE',
          severity: 'CRITICAL',
          callIndex: call.callIndex,
          title: `Safe singleton implementation change (${byName._masterCopy})`,
          detail: `${call.summary}. Replaces the core smart contract code governing this Safe.`,
          remediation: 'Verify new masterCopy address against official Safe release deployments byte-for-byte.',
        });
      }
    }

    // 5c. Proxy Upgrade checks
    if (call.category === 'proxy_upgrade') {
      const implAddr =
        call.params.find((p) => p.name === 'newImplementation' || p.name === 'implementation' || p.name === 'newAdmin')
          ?.value ?? 'unknown';
      const implAllowlisted = implAddr !== 'unknown' && Boolean(findAllowlistEntry(policy, implAddr, tx.chainId));
      riskFlags.push({
        id: `proxy-upgrade-${call.callIndex}`,
        code: 'PROXY_IMPLEMENTATION_UPGRADE',
        severity: 'CRITICAL',
        callIndex: call.callIndex,
        title: `Smart contract proxy upgrade: ${call.method}`,
        detail: `${call.summary}. New implementation/admin ${implAddr} is ${implAllowlisted ? 'in allowlist' : 'NOT in allowlist'}.`,
        remediation:
          'Verify deterministic build hash, audit report, and on-chain bytecode of the new implementation contract before approving.',
      });
    }

    // 5d. Unknown target / unallowlisted target checks (skip MultiSend container if already canonical)
    const isKnownCanonicalMultiSend =
      call.category === 'multisend' &&
      (canonical?.kind === 'multisend' || canonical?.kind === 'multisend_call_only');

    if (!isSelf && !isKnownCanonicalMultiSend) {
      const isRecognizedContract = Boolean(canonical || knownToken || targetAllowlist);
      if (!isRecognizedContract && call.category === 'unknown_call') {
        riskFlags.push({
          id: `unknown-target-${call.callIndex}`,
          code: 'UNKNOWN_TARGET',
          severity: 'HIGH',
          callIndex: call.callIndex,
          title: `Unverified contract & unknown selector on ${call.to}`,
          detail: `Call #${call.callIndex} invokes unknown selector ${call.selector} (${call.dataByteLength} bytes) on unrecognized target ${call.to}.`,
          remediation: 'Verify contract source code on block explorer and confirm ABI specification before signing.',
        });
      } else if (!isRecognizedContract) {
        riskFlags.push({
          id: `unknown-addr-${call.callIndex}`,
          code: 'UNKNOWN_TARGET',
          severity: 'MEDIUM',
          callIndex: call.callIndex,
          title: `Unrecognized target address ${call.to}`,
          detail: `Call #${call.callIndex} interacts with ${call.to}, which is not a known canonical protocol, token, or allowlisted address.`,
          remediation: 'Confirm counterparty address ownership and add to the Treasury Allowlist if recurring.',
        });
      }

      if (policy.requireAllowlistForTargets && !targetAllowlist) {
        riskFlags.push({
          id: `target-not-allowlisted-${call.callIndex}`,
          code: 'ADDRESS_NOT_IN_ALLOWLIST',
          severity: 'HIGH',
          callIndex: call.callIndex,
          title: `Target address not in Treasury Allowlist (${call.to})`,
          detail: `Call #${call.callIndex} targets ${call.toLabel ? `${call.toLabel} (${call.to})` : call.to}, which is not allowlisted under "${policy.policyName}".`,
          remediation: 'Verify destination address against signed invoice / counterparty registry or update Treasury Policy.',
        });
      }
    }

    // 5e. ERC-20 / Permit2 recipient allowlist, unlimited approval, and token limits
    if (call.tokenDetail && call.operation === 0) {
      const td = call.tokenDetail;
      const counterpartyAllowlisted = Boolean(findAllowlistEntry(policy, td.counterparty, tx.chainId));

      if (policy.requireAllowlistForRecipients && !counterpartyAllowlisted && td.action !== 'decreaseAllowance') {
        const roleLabel =
          td.action === 'approve' || td.action === 'increaseAllowance' || td.action === 'permit2Approve'
            ? 'Spender'
            : 'Recipient';
        riskFlags.push({
          id: `counterparty-not-allowlisted-${call.callIndex}`,
          code: 'ADDRESS_NOT_IN_ALLOWLIST',
          severity: 'HIGH',
          callIndex: call.callIndex,
          title: `${roleLabel} address not in Treasury Allowlist (${td.counterparty})`,
          detail: `Call #${call.callIndex} (${td.action} on ${td.tokenSymbol}) designates ${td.counterparty}, which is NOT in the Treasury Allowlist.`,
          remediation: `Confirm ${roleLabel.toLowerCase()} ${td.counterparty} out-of-band before approving.`,
        });
      }

      if (td.isUnlimitedApproval) {
        riskFlags.push({
          id: `unlimited-approval-${call.callIndex}`,
          code: 'APPROVE_UNLIMITED',
          severity: 'HIGH',
          callIndex: call.callIndex,
          title: `Unlimited ${td.tokenSymbol} token approval granted to ${td.counterparty}`,
          detail: `Call #${call.callIndex} grants near-infinite ${td.tokenSymbol} spending authority (raw amount ${td.rawAmount}) to ${td.counterparty}. If ${td.counterparty} is compromised or upgradable, the Safe's entire ${td.tokenSymbol} balance can be drained.`,
          remediation: 'Scope ERC-20 approvals to the exact required transaction amount rather than uint256.max.',
        });
      } else if (
        td.isKnownToken &&
        (td.action === 'approve' || td.action === 'increaseAllowance' || td.action === 'permit2Approve')
      ) {
        const tokenPolicy = policy.tokenLimits.find(
          (l) => l.symbol.toUpperCase() === td.tokenSymbol.toUpperCase(),
        );
        if (tokenPolicy) {
          const maxApproveRaw = parseUnits(tokenPolicy.maxApproveAmount, td.tokenDecimals);
          if (BigInt(td.rawAmount) > maxApproveRaw) {
            riskFlags.push({
              id: `approve-over-limit-${call.callIndex}`,
              code: 'APPROVAL_ABOVE_POLICY_LIMIT',
              severity: 'HIGH',
              callIndex: call.callIndex,
              title: `${td.tokenSymbol} approval exceeds policy limit (${td.formattedAmount} > ${tokenPolicy.maxApproveAmount} ${td.tokenSymbol})`,
              detail: `Call #${call.callIndex} approves ${td.formattedAmount} for ${td.counterparty}, exceeding the policy cap of ${tokenPolicy.maxApproveAmount} ${td.tokenSymbol}.`,
              remediation: 'Reduce allowance amount or escalate for executive treasury sign-off.',
            });
          }
        }
      }

      // Accumulate token transfer outflows across batch
      if (td.action === 'transfer' || td.action === 'transferFrom') {
        const key = td.tokenAddress.toLowerCase();
        const existing = tokenOutflowMap.get(key);
        if (existing) {
          existing.rawTotal += BigInt(td.rawAmount);
        } else {
          tokenOutflowMap.set(key, {
            symbol: td.tokenSymbol,
            tokenAddress: td.tokenAddress,
            decimals: td.tokenDecimals,
            rawTotal: BigInt(td.rawAmount),
          });
        }
      }
    }
  }

  // 6. Aggregate native ETH limit check (catches both single transfer & split MultiSend transfers)
  const maxNativeWei = parseEther(policy.maxNativeValueEth || '0');
  if (totalNativeValueWei > maxNativeWei) {
    const formattedTotal = `${formatEther(totalNativeValueWei)} ${chainMeta.nativeSymbol}`;
    riskFlags.push({
      id: 'native-value-above-limit',
      code: 'VALUE_ABOVE_POLICY_LIMIT',
      severity: totalNativeValueWei >= maxNativeWei * 4n ? 'CRITICAL' : 'HIGH',
      title: `Total native outflow (${formattedTotal}) exceeds policy limit (${policy.maxNativeValueEth} ${chainMeta.nativeSymbol})`,
      detail: `Aggregated native value across all calls in this Safe transaction is ${formattedTotal}, exceeding the configured limit of ${policy.maxNativeValueEth} ${chainMeta.nativeSymbol}.`,
      remediation: 'Require CFO / secondary executive hardware-wallet verification before approving.',
    });
  }

  // 7. Aggregate ERC-20 token outflow limit checks (catches split MultiSend token transfers too)
  const tokenOutflows = Array.from(tokenOutflowMap.values()).map((entry) => {
    const known = lookupKnownToken(tx.chainId, entry.tokenAddress);
    const formattedTotal = known
      ? `${formatUnits(entry.rawTotal, entry.decimals)} ${entry.symbol}`
      : `${entry.rawTotal.toString(10)} raw units (${entry.symbol})`;

    if (known) {
      const tokenPolicy = policy.tokenLimits.find((l) => l.symbol.toUpperCase() === entry.symbol.toUpperCase());
      if (tokenPolicy) {
        const maxTransferRaw = parseUnits(tokenPolicy.maxTransferAmount, entry.decimals);
        if (entry.rawTotal > maxTransferRaw) {
          riskFlags.push({
            id: `token-outflow-limit-${entry.symbol}`,
            code: 'TOKEN_AMOUNT_ABOVE_POLICY_LIMIT',
            severity: entry.rawTotal >= maxTransferRaw * 4n ? 'CRITICAL' : 'HIGH',
            title: `Total ${entry.symbol} transfer (${formattedTotal}) exceeds policy limit (${tokenPolicy.maxTransferAmount} ${entry.symbol})`,
            detail: `Aggregated ${entry.symbol} outflow across this transaction is ${formattedTotal}, above the "${policy.policyName}" limit of ${tokenPolicy.maxTransferAmount} ${entry.symbol}.`,
            remediation: 'Require executive treasury sign-off and out-of-band beneficiary confirmation.',
          });
        }
      }
    }

    return {
      symbol: entry.symbol,
      tokenAddress: entry.tokenAddress,
      decimals: entry.decimals,
      rawTotal: entry.rawTotal.toString(10),
      formattedTotal,
    };
  });

  // Sort flags deterministically: highest severity first
  riskFlags.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  const overallSeverity: RiskSeverity =
    riskFlags.length === 0 ? 'LOW' : riskFlags[0].severity === 'INFO' ? 'LOW' : riskFlags[0].severity;

  const rawScore = riskFlags.reduce((acc, f) => acc + SEVERITY_SCORE_WEIGHT[f.severity], 0);
  const riskScore = Math.min(100, rawScore);

  const hasCritical = riskFlags.some((f) => f.severity === 'CRITICAL');
  const hasHighOrMedium = riskFlags.some((f) => f.severity === 'HIGH' || f.severity === 'MEDIUM');
  const policyDecision: PolicyDecision = hasCritical ? 'BLOCK' : hasHighOrMedium ? 'ESCALATE' : 'PASS';

  const leafCalls = flattenedCalls.filter((c) => c.category !== 'multisend');
  const plainEnglishSummary = buildPlainEnglishSummary(tx, hashes.safeTxHash, decodedCall, leafCalls, riskFlags, policyDecision);

  return {
    analyzedAt: nowIso ?? new Date().toISOString(),
    offlineVerified: true,
    transaction: tx,
    hashes,
    decodedCall,
    flattenedCalls,
    riskFlags,
    overallSeverity,
    riskScore,
    policyDecision,
    aggregates: {
      totalNativeValueWei: totalNativeValueWei.toString(10),
      totalNativeValueEth: `${formatEther(totalNativeValueWei)} ${chainMeta.nativeSymbol}`,
      totalCallCount: leafCalls.length,
      hasDelegateCall: flattenedCalls.some((c) => c.operation === 1),
      tokenOutflows,
    },
    plainEnglishSummary,
  };
}

function buildPlainEnglishSummary(
  tx: NormalizedSafeTransaction,
  safeTxHash: string,
  rootCall: DecodedCall,
  leafCalls: DecodedCall[],
  riskFlags: RiskFlag[],
  decision: PolicyDecision,
): string[] {
  const lines: string[] = [];
  lines.push(
    `Safe ${tx.safeAddress} on ${tx.chainName} (chainId ${tx.chainId}, nonce ${tx.nonce}, Safe v${tx.safeVersion}) — Policy Verdict: ${decision}.`,
  );
  lines.push(`Deterministic EIP-712 safeTxHash: ${safeTxHash}.`);

  if (rootCall.category === 'multisend' && rootCall.subCalls) {
    lines.push(`Batched transaction (${rootCall.standard}) containing ${rootCall.subCalls.length} sub-operations:`);
    for (const sub of leafCalls) {
      lines.push(`  • [Call #${sub.callIndex}] ${sub.summary}`);
    }
  } else {
    lines.push(`Operation: ${rootCall.summary}.`);
  }

  if (riskFlags.length === 0) {
    lines.push('No policy violations or structural risks detected; ready for standard hardware-wallet hash comparison.');
  } else {
    lines.push(
      `Detected ${riskFlags.length} risk flag(s): ` +
        riskFlags.map((f) => `[${f.severity}] ${f.title}`).join('; ') +
        '.',
    );
  }

  return lines;
}

/**
 * Creates a tamper-evident audit trail record bound to the exact `safeTxHash`,
 * `domainSeparator`, `messageHash`, Jira `accountId`, and previous record's `recordDigest`.
 */
export function createAuditApprovalRecord(params: {
  issueKey: string;
  accountId: string;
  displayName: string;
  decision: 'APPROVED' | 'REJECTED';
  attestedSafeTxHash: string;
  attestedDomainSeparator: string;
  attestedMessageHash: string;
  hardwareWalletVerified: boolean;
  note?: string;
  previousDigest?: string;
  timestamp?: string;
}): AuditApprovalRecord {
  const timestamp = params.timestamp ?? new Date().toISOString();
  const prev = params.previousDigest ?? '0x0000000000000000000000000000000000000000000000000000000000000000';
  const canonicalPayload = [
    prev,
    params.issueKey,
    params.accountId,
    params.decision,
    params.attestedSafeTxHash.toLowerCase(),
    params.attestedDomainSeparator.toLowerCase(),
    params.attestedMessageHash.toLowerCase(),
    String(params.hardwareWalletVerified),
    timestamp,
    (params.note ?? '').trim(),
  ].join('|');

  const recordDigest = keccak256(toUtf8Bytes(canonicalPayload));
  const id = `sig-${recordDigest.slice(2, 14)}`;

  return {
    id,
    issueKey: params.issueKey,
    accountId: params.accountId,
    displayName: params.displayName,
    decision: params.decision,
    attestedSafeTxHash: params.attestedSafeTxHash.toLowerCase(),
    attestedDomainSeparator: params.attestedDomainSeparator.toLowerCase(),
    attestedMessageHash: params.attestedMessageHash.toLowerCase(),
    hardwareWalletVerified: params.hardwareWalletVerified,
    note: params.note?.trim() || undefined,
    timestamp,
    recordDigest,
  };
}

/**
 * Verifies the cryptographic hash chain across an issue's approval audit trail,
 * and checks whether each approval matches the currently active `safeTxHash`.
 */
export function verifyAuditTrailIntegrity(
  approvals: AuditApprovalRecord[],
  activeSafeTxHash?: string,
): {
  chainIntact: boolean;
  validCountForActiveHash: number;
  staleHashCount: number;
  rejectionsForActiveHash: number;
} {
  let prev = '0x0000000000000000000000000000000000000000000000000000000000000000';
  let chainIntact = true;
  const activeLower = activeSafeTxHash?.toLowerCase();
  const latestDecisionByUser = new Map<string, AuditApprovalRecord>();
  let staleHashCount = 0;

  for (const rec of approvals) {
    const expected = createAuditApprovalRecord({
      issueKey: rec.issueKey,
      accountId: rec.accountId,
      displayName: rec.displayName,
      decision: rec.decision,
      attestedSafeTxHash: rec.attestedSafeTxHash,
      attestedDomainSeparator: rec.attestedDomainSeparator,
      attestedMessageHash: rec.attestedMessageHash,
      hardwareWalletVerified: rec.hardwareWalletVerified,
      note: rec.note,
      previousDigest: prev,
      timestamp: rec.timestamp,
    });
    if (expected.recordDigest !== rec.recordDigest) {
      chainIntact = false;
    }
    prev = rec.recordDigest;

    if (activeLower && rec.attestedSafeTxHash.toLowerCase() !== activeLower) {
      staleHashCount += 1;
    } else if (activeLower) {
      latestDecisionByUser.set(rec.accountId, rec);
    }
  }

  let validCountForActiveHash = 0;
  let rejectionsForActiveHash = 0;
  for (const rec of latestDecisionByUser.values()) {
    if (rec.decision === 'APPROVED' && rec.hardwareWalletVerified) {
      validCountForActiveHash += 1;
    } else if (rec.decision === 'REJECTED') {
      rejectionsForActiveHash += 1;
    }
  }

  return {
    chainIntact,
    validCountForActiveHash: chainIntact ? validCountForActiveHash : 0,
    staleHashCount,
    rejectionsForActiveHash,
  };
}

export { getAddress };
