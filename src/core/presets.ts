import { MaxUint256, parseEther, parseUnits } from 'ethers';
import {
   encodeMultiSendCalldata,
  ERC20_INTERFACE,
  PROXY_UPGRADE_INTERFACE,
  SAFE_GOVERNANCE_INTERFACE,
} from './abis';
import { SafeTransactionInput } from './types';

export interface SafeTransactionPreset {
  id: string;
  title: string;
  description: string;
  sourceDocumentation: string;
  input: SafeTransactionInput;
}

const DEMO_TREASURY_SAFE = '0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1';
const ALLOWLISTED_PAYROLL_VAULT = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const ALLOWLISTED_WARM_WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const USDC_MAINNET = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const MULTISEND_CALL_ONLY_V141 = '0x9641d764fc13c8B624c04430C7356C1C7C8102e2';
const MULTISEND_V141 = '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526';

export const SAFE_TRANSACTION_PRESETS: SafeTransactionPreset[] = [
  {
    id: 'clean-usdc-payroll',
    title: '1. Clean Routine Payout — 85,000 USDC to Allowlisted Payroll Vault (PASS)',
    description:
      'Standard ERC-20 USDC transfer within policy limits to an allowlisted payroll vault at the expected Safe nonce.',
    sourceDocumentation:
      'Deterministic Safe v1.4.1 EIP-712 test vector generated with official Mainnet USDC (0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48) ABI and cross-verified against ethers v6 TypedDataEncoder.',
    input: {
      safeAddress: DEMO_TREASURY_SAFE,
      chainId: 1,
      to: USDC_MAINNET,
      value: '0',
      data: ERC20_INTERFACE.encodeFunctionData('transfer', [
        ALLOWLISTED_PAYROLL_VAULT,
        parseUnits('85000', 6),
      ]),
      operation: 0,
      nonce: 42,
      expectedCurrentNonce: 42,
      safeVersion: '1.4.1',
    },
  },
  {
    id: 'bybit-feb2025-exploit-vector',
    title: '2. Malicious DelegateCall — Feb 2025 Bybit Cold-Wallet Hijack Pattern (BLOCK)',
    description:
      'Historical exploit vector where operation=1 (DELEGATECALL) invokes a deceptive transfer(address,uint256) selector on an unverified contract to overwrite storage slot 0 (masterCopy).',
    sourceDocumentation:
      'Public forensic parameters from NCC Group "In-Depth Technical Analysis of the Bybit Hack" (https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/, published 2025-03-10): Safe 0x1Db92e2EeBC8E0c075a02BeA49a2935BcD2dFCF4, attacker contract 0x96221423681A6d52E184D440a8eFCEbB105C7242, implementation 0xbDd077f651EBe7f7b3cE16fe5F2b025BE2969516, operation=1, safeTxGas=45746.',
    input: {
      safeAddress: '0x1Db92e2EeBC8E0c075a02BeA49a2935BcD2dFCF4',
      chainId: 1,
      to: '0x96221423681A6d52E184D440a8eFCEbB105C7242',
      value: '0',
      data: '0xa9059cbb000000000000000000000000bdd077f651ebe7f7b3ce16fe5f2b025be29695160000000000000000000000000000000000000000000000000000000000000000',
      operation: 1,
      safeTxGas: '45746',
      nonce: 17,
      expectedCurrentNonce: 17,
      safeVersion: '1.1.1',
    },
  },
  {
    id: 'unlimited-approval-unallowlisted-spender',
    title: '3. Unlimited USDC Approval + Nonce Gap to Unallowlisted Spender (ESCALATE)',
    description:
      'Grants uint256.max USDC spending power to an unrecognized router address with a 3-slot nonce gap.',
    sourceDocumentation:
      'Deterministic Safe v1.4.1 EIP-712 test vector exercising ERC-20 approve(spender, MaxUint256), recipient allowlist check, and Safe nonce gap detection.',
    input: {
      safeAddress: DEMO_TREASURY_SAFE,
      chainId: 1,
      to: USDC_MAINNET,
      value: '0',
      data: ERC20_INTERFACE.encodeFunctionData('approve', [
        '0xDef1C0ded9bec7F1a1670819833240f027b25EfF',
        MaxUint256,
      ]),
      operation: 0,
      nonce: 45,
      expectedCurrentNonce: 42,
      safeVersion: '1.4.1',
    },
  },
  {
    id: 'multisend-batch-split-limit-evasion',
    title: '4. MultiSend Batch — Split ETH Outflows + Owner Threshold Reduction (BLOCK)',
    description:
      'Batches two 15 ETH transfers (30 ETH total > 25 ETH policy cap) plus addOwnerWithThreshold(..., 1) inside a MultiSendCallOnly batch.',
    sourceDocumentation:
      'Deterministic Safe v1.4.1 MultiSendCallOnly (0x9641d764fc13c8B624c04430C7356C1C7C8102e2) binary-packed batch test vector verifying recursive decoding, split-limit aggregation, and threshold=1 detection.',
    input: {
      safeAddress: DEMO_TREASURY_SAFE,
      chainId: 1,
      to: MULTISEND_CALL_ONLY_V141,
      value: '0',
      data: encodeMultiSendCalldata([
        {
          operation: 0,
          to: ALLOWLISTED_WARM_WALLET,
          value: parseEther('15').toString(),
          data: '0x',
        },
        {
          operation: 0,
          to: ALLOWLISTED_PAYROLL_VAULT,
          value: parseEther('15').toString(),
          data: '0x',
        },
        {
          operation: 0,
          to: DEMO_TREASURY_SAFE,
          value: '0',
          data: SAFE_GOVERNANCE_INTERFACE.encodeFunctionData('addOwnerWithThreshold', [
            '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
            1,
          ]),
        },
      ]),
      operation: 1,
      nonce: 42,
      expectedCurrentNonce: 42,
      safeVersion: '1.4.1',
    },
  },
  {
    id: 'guard-removal-and-proxy-upgrade',
    title: '5. MultiSend Security Bypass — Disable Safe Guard + Proxy Upgrade (BLOCK)',
    description:
      'Removes the active Safe Transaction Guard (setGuard(0x0)) and upgrades a treasury vault proxy implementation to an unallowlisted contract.',
    sourceDocumentation:
      'Deterministic Safe v1.4.1 MultiSend (0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526) batch test vector exercising GuardManager.setGuard(0x0) and EIP-1967 upgradeTo(address).',
    input: {
      safeAddress: DEMO_TREASURY_SAFE,
      chainId: 1,
      to: MULTISEND_V141,
      value: '0',
      data: encodeMultiSendCalldata([
        {
          operation: 0,
          to: DEMO_TREASURY_SAFE,
          value: '0',
          data: SAFE_GOVERNANCE_INTERFACE.encodeFunctionData('setGuard', [
            '0x0000000000000000000000000000000000000000',
          ]),
        },
        {
          operation: 0,
          to: '0x1111111254EEB25477B68fb85Ed929f73A960582',
          value: '0',
          data: PROXY_UPGRADE_INTERFACE.encodeFunctionData('upgradeTo', [
            '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
          ]),
        },
      ]),
      operation: 1,
      nonce: 42,
      expectedCurrentNonce: 42,
      safeVersion: '1.4.1',
    },
  },
];
