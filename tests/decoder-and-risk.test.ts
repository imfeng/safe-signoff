import { MaxUint256, parseEther, parseUnits } from 'ethers';
import { describe, expect, it } from 'vitest';
import {
  analyzeSafeTransaction,
  createAuditApprovalRecord,
  createDefaultTreasuryPolicy,
  encodeMultiSendCalldata,
  ERC20_INTERFACE,
  MULTISEND_INTERFACE,
  PERMIT2_INTERFACE,
  PROXY_UPGRADE_INTERFACE,
  SAFE_GOVERNANCE_INTERFACE,
  SAFE_TRANSACTION_PRESETS,
  unpackMultiSendTransactions,
  verifyAuditTrailIntegrity,
} from '../src/core';

const TREASURY_SAFE = '0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1';
const USDC_MAINNET = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const ALLOWLISTED_RECIPIENT = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const UNALLOWLISTED_RECIPIENT = '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65';
const PERMIT2_ADDRESS = '0x000000000022D473030F116dDEE9F6B43aC78BA3';

describe('Deterministic ABI Decoding, MultiSend Unpacking, and Risk/Policy Engine', () => {
  it('approves clean allowlisted ERC-20 transfers within policy limits (PASS)', () => {
    const cleanPreset = SAFE_TRANSACTION_PRESETS.find((p) => p.id === 'clean-usdc-payroll')!;
    const res = analyzeSafeTransaction(cleanPreset.input);

    expect(res.policyDecision).toBe('PASS');
    expect(res.overallSeverity).toBe('LOW');
    expect(res.riskScore).toBe(0);
    expect(res.riskFlags).toHaveLength(0);
    expect(res.decodedCall.category).toBe('erc20');
    expect(res.decodedCall.method).toBe('transfer');
    expect(res.decodedCall.tokenDetail?.formattedAmount).toBe('85000.0 USDC');
  });

  it('flags Feb 2025 Bybit-style DELEGATECALL + deceptive ERC-20 transfer selector as CRITICAL BLOCK', () => {
    const bybitPreset = SAFE_TRANSACTION_PRESETS.find((p) => p.id === 'bybit-feb2025-exploit-vector')!;
    const res = analyzeSafeTransaction(bybitPreset.input);

    expect(res.policyDecision).toBe('BLOCK');
    expect(res.overallSeverity).toBe('CRITICAL');
    const codes = res.riskFlags.map((f) => f.code);
    expect(codes).toContain('UNTRUSTED_DELEGATECALL');
    expect(codes).toContain('DELEGATECALL_SELECTOR_SPOOFING');
    expect(codes).toContain('ADDRESS_NOT_IN_ALLOWLIST');
  });

  it('flags unlimited ERC-20 & Permit2 approvals, unallowlisted spenders, and nonce gaps', () => {
    const res = analyzeSafeTransaction({
      safeAddress: TREASURY_SAFE,
      chainId: 1,
      to: USDC_MAINNET,
      value: '0',
      data: ERC20_INTERFACE.encodeFunctionData('approve', [UNALLOWLISTED_RECIPIENT, MaxUint256]),
      operation: 0,
      nonce: 50,
      expectedCurrentNonce: 47,
    });

    expect(res.policyDecision).toBe('ESCALATE');
    const codes = res.riskFlags.map((f) => f.code);
    expect(codes).toContain('APPROVE_UNLIMITED');
    expect(codes).toContain('ADDRESS_NOT_IN_ALLOWLIST');
    expect(codes).toContain('NONCE_GAP');

    // Also test Permit2 unlimiteduint160 approval
    const uint160Max = (1n << 160n) - 1n;
    const permit2Res = analyzeSafeTransaction({
      safeAddress: TREASURY_SAFE,
      chainId: 1,
      to: PERMIT2_ADDRESS,
      value: '0',
      data: PERMIT2_INTERFACE.encodeFunctionData('approve', [
        USDC_MAINNET,
        UNALLOWLISTED_RECIPIENT,
        uint160Max,
        2800000000,
      ]),
      operation: 0,
      nonce: 47,
      expectedCurrentNonce: 47,
    });
    expect(permit2Res.decodedCall.standard).toBe('Uniswap Permit2');
    expect(permit2Res.riskFlags.map((f) => f.code)).toContain('APPROVE_UNLIMITED');
  });

  it('detects stale nonces, disallowed chains, hash tampering, and non-zero gas refund drain vectors', () => {
    const res = analyzeSafeTransaction({
      safeAddress: TREASURY_SAFE,
      chainId: 999999, // Not in allowedChainIds
      to: ALLOWLISTED_RECIPIENT,
      value: parseEther('1').toString(),
      data: '0x',
      operation: 0,
      gasPrice: '50000000000',
      safeTxGas: '100000',
      refundReceiver: UNALLOWLISTED_RECIPIENT,
      nonce: 10,
      expectedCurrentNonce: 12, // Stale nonce
      claimedSafeTxHash: '0x1111111111111111111111111111111111111111111111111111111111111111',
    });

    expect(res.policyDecision).toBe('BLOCK');
    const codes = res.riskFlags.map((f) => f.code);
    expect(codes).toContain('HASH_MISMATCH_TAMPERING');
    expect(codes).toContain('CHAIN_NOT_ALLOWED');
    expect(codes).toContain('NONCE_STALE_OR_CONFLICT');
    expect(codes).toContain('NONZERO_GAS_REFUND_PARAMS');
  });

  it('round-trips MultiSend binary packing and catches split ETH & ERC-20 outflow limit evasion plus nested delegatecall', () => {
    const subEntries = [
      {
        operation: 0 as const,
        to: USDC_MAINNET,
        value: '0',
        data: ERC20_INTERFACE.encodeFunctionData('transfer', [
          ALLOWLISTED_RECIPIENT,
          parseUnits('150000', 6),
        ]),
      },
      {
        operation: 0 as const,
        to: USDC_MAINNET,
        value: '0',
        data: ERC20_INTERFACE.encodeFunctionData('transfer', [
          ALLOWLISTED_RECIPIENT,
          parseUnits('150000', 6),
        ]),
      },
      {
        operation: 1 as const, // Nested DELEGATECALL inside MultiSend!
        to: UNALLOWLISTED_RECIPIENT,
        value: '0',
        data: '0x12345678',
      },
    ];

    const multiSendData = encodeMultiSendCalldata(subEntries);
    const [packedBytes] = MULTISEND_INTERFACE.decodeFunctionData('multiSend', multiSendData);
    const unpacked = unpackMultiSendTransactions(packedBytes as string);
    expect(unpacked).toHaveLength(3);
    expect(unpacked[2].operation).toBe(1);

    const analysis = analyzeSafeTransaction({
      safeAddress: TREASURY_SAFE,
      chainId: 1,
      to: '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526', // Safe MultiSend v1.4.1
      value: '0',
      data: multiSendData,
      operation: 1,
      nonce: 42,
      expectedCurrentNonce: 42,
    });

    expect(analysis.policyDecision).toBe('BLOCK');
    const codes = analysis.riskFlags.map((f) => f.code);
    // Two 150,000 USDC transfers = 300,000 USDC > 250,000 USDC policy cap
    expect(codes).toContain('TOKEN_AMOUNT_ABOVE_POLICY_LIMIT');
    expect(codes).toContain('NESTED_DELEGATECALL');
    expect(codes).toContain('MULTISEND_DELEGATECALL_CAPABLE');
    expect(analysis.aggregates.tokenOutflows[0].formattedTotal).toBe('300000.0 USDC');
  });

  it('decodes upgradeToAndCall with inner initialization calldata and Safe owner/guard/module mutations', () => {
    const initCalldata = SAFE_GOVERNANCE_INTERFACE.encodeFunctionData('changeThreshold', [1]);
    const upgradeData = PROXY_UPGRADE_INTERFACE.encodeFunctionData('upgradeToAndCall', [
      UNALLOWLISTED_RECIPIENT,
      initCalldata,
    ]);

    const res = analyzeSafeTransaction({
      safeAddress: TREASURY_SAFE,
      chainId: 1,
      to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      value: '0',
      data: upgradeData,
      operation: 0,
      nonce: 42,
      expectedCurrentNonce: 42,
    });

    expect(res.policyDecision).toBe('BLOCK');
    expect(res.decodedCall.category).toBe('proxy_upgrade');
    expect(res.decodedCall.subCalls?.[0].method).toBe('changeThreshold');
    const codes = res.riskFlags.map((f) => f.code);
    expect(codes).toContain('PROXY_IMPLEMENTATION_UPGRADE');
    expect(codes).toContain('SINGLE_SIGNER_THRESHOLD');
  });

  it('maintains tamper-evident audit approval chains and invalidates stale hashes if tx changes', () => {
    const policy = createDefaultTreasuryPolicy();
    const txA = analyzeSafeTransaction(SAFE_TRANSACTION_PRESETS[0].input, policy);
    const txB = analyzeSafeTransaction(SAFE_TRANSACTION_PRESETS[2].input, policy);

    const rec1 = createAuditApprovalRecord({
      issueKey: 'TREAS-1',
      accountId: 'acc-alice',
      displayName: 'Alice CFO',
      decision: 'APPROVED',
      attestedSafeTxHash: txA.hashes.safeTxHash,
      attestedDomainSeparator: txA.hashes.domainSeparator,
      attestedMessageHash: txA.hashes.messageHash,
      hardwareWalletVerified: true,
      note: 'Verified on Ledger Stax',
      timestamp: '2026-12-01T10:00:00.000Z',
    });

    const rec2 = createAuditApprovalRecord({
      issueKey: 'TREAS-1',
      accountId: 'acc-bob',
      displayName: 'Bob Treasurer',
      decision: 'APPROVED',
      attestedSafeTxHash: txA.hashes.safeTxHash,
      attestedDomainSeparator: txA.hashes.domainSeparator,
      attestedMessageHash: txA.hashes.messageHash,
      hardwareWalletVerified: true,
      previousDigest: rec1.recordDigest,
      timestamp: '2026-12-01T10:05:00.000Z',
    });

    const checkActive = verifyAuditTrailIntegrity([rec1, rec2], txA.hashes.safeTxHash);
    expect(checkActive.chainIntact).toBe(true);
    expect(checkActive.validCountForActiveHash).toBe(2);
    expect(checkActive.staleHashCount).toBe(0);

    // If the ticket's transaction is subsequently swapped to txB, prior approvals become stale!
    const checkAfterSwap = verifyAuditTrailIntegrity([rec1, rec2], txB.hashes.safeTxHash);
    expect(checkAfterSwap.chainIntact).toBe(true);
    expect(checkAfterSwap.validCountForActiveHash).toBe(0);
    expect(checkAfterSwap.staleHashCount).toBe(2);

    // Tampering with an attested hash or signer breaks `chainIntact`
    const tampered = { ...rec2, accountId: 'acc-mallory' };
    const checkTampered = verifyAuditTrailIntegrity([rec1, tampered], txA.hashes.safeTxHash);
    expect(checkTampered.chainIntact).toBe(false);
  });
});
