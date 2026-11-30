export type SafeOperation = 0 | 1; // 0 = CALL, 1 = DELEGATECALL

export type SafeVersion = '1.4.1' | '1.3.0' | '1.2.0' | '1.1.1';

export type RiskSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export type PolicyDecision = 'PASS' | 'ESCALATE' | 'BLOCK';

export interface SafeTransactionInput {
  safeAddress: string;
  chainId: number;
  to: string;
  value: string; // wei decimal or hex string
  data: string; // 0x-prefixed hex string
  operation: SafeOperation;
  nonce: number;
  safeTxGas?: string;
  baseGas?: string;
  gasPrice?: string;
  gasToken?: string;
  refundReceiver?: string;
  safeVersion?: SafeVersion;
  expectedCurrentNonce?: number;
  claimedSafeTxHash?: string;
  sourceUrl?: string;
}

export interface NormalizedSafeTransaction {
  safeAddress: string; // EIP-55 checksummed
  chainId: number;
  chainName: string;
  chainShortName: string;
  to: string; // EIP-55 checksummed
  value: string; // decimal wei string
  data: string; // lowercase 0x-prefixed hex
  operation: SafeOperation;
  operationName: 'CALL' | 'DELEGATECALL';
  safeTxGas: string;
  baseGas: string;
  gasPrice: string;
  gasToken: string;
  refundReceiver: string;
  nonce: number;
  safeVersion: SafeVersion;
  expectedCurrentNonce?: number;
  claimedSafeTxHash?: string;
  sourceUrl?: string;
}

export interface SafeEip712Hashes {
  safeTxHash: string;
  domainSeparator: string;
  messageHash: string;
  encodedTransactionData: string;
  safeVersion: SafeVersion;
  typedData: {
    domain: {
      chainId?: number;
      verifyingContract: string;
    };
    primaryType: 'SafeTx';
    types: {
      SafeTx: Array<{ name: string; type: string }>;
    };
    message: {
      to: string;
      value: string;
      data: string;
      operation: number;
      safeTxGas: string;
      baseGas: string;
      gasPrice: string;
      gasToken: string;
      refundReceiver: string;
      nonce: number;
    };
  };
}

export type DecodedCallCategory =
  | 'native_transfer'
  | 'erc20'
  | 'safe_governance'
  | 'multisend'
  | 'proxy_upgrade'
  | 'unknown_call'
  | 'delegatecall_raw';

export interface DecodedParameter {
  name: string;
  type: string;
  value: string;
  formatted?: string;
}

export interface TokenTransferDetail {
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  isKnownToken: boolean;
  counterparty: string; // recipient or spender
  rawAmount: string;
  formattedAmount: string;
  isUnlimitedApproval: boolean;
  action: 'transfer' | 'approve' | 'transferFrom' | 'increaseAllowance' | 'decreaseAllowance' | 'permit2Approve';
}

export interface DecodedCall {
  callIndex: string; // e.g., "0", "0.1", "0.2" for nested MultiSend
  depth: number;
  operation: SafeOperation;
  operationName: 'CALL' | 'DELEGATECALL';
  to: string;
  toLabel?: string;
  value: string;
  formattedEthValue: string;
  data: string;
  dataByteLength: number;
  selector: string | null;
  category: DecodedCallCategory;
  standard: string; // e.g., "ERC-20", "Safe OwnerManager", "Safe MultiSend", "EIP-1967 Proxy", "Native Transfer", "Raw Calldata"
  method: string; // e.g., "transfer", "approve", "swapOwner", "multiSend", "nativeTransfer", "unknown(0x12345678)"
  signature: string | null;
  summary: string;
  params: DecodedParameter[];
  tokenDetail?: TokenTransferDetail;
  subCalls?: DecodedCall[];
}

export interface RiskFlag {
  id: string;
  code:
    | 'UNTRUSTED_DELEGATECALL'
    | 'DELEGATECALL_SELECTOR_SPOOFING'
    | 'NESTED_DELEGATECALL'
    | 'MULTISEND_DELEGATECALL_CAPABLE'
    | 'UNKNOWN_TARGET'
    | 'ADDRESS_NOT_IN_ALLOWLIST'
    | 'APPROVE_UNLIMITED'
    | 'APPROVAL_ABOVE_POLICY_LIMIT'
    | 'OWNER_OR_THRESHOLD_CHANGE'
    | 'SINGLE_SIGNER_THRESHOLD'
    | 'MODULE_CHANGE'
    | 'GUARD_OR_FALLBACK_CHANGE'
    | 'PROXY_IMPLEMENTATION_UPGRADE'
    | 'VALUE_ABOVE_POLICY_LIMIT'
    | 'TOKEN_AMOUNT_ABOVE_POLICY_LIMIT'
    | 'NONCE_GAP'
    | 'NONCE_STALE_OR_CONFLICT'
    | 'HASH_MISMATCH_TAMPERING'
    | 'CHAIN_NOT_ALLOWED'
    | 'NONZERO_GAS_REFUND_PARAMS';
  severity: RiskSeverity;
  title: string;
  detail: string;
  remediation: string;
  callIndex?: string;
}

export interface AllowlistEntry {
  address: string; // EIP-55 checksummed
  label: string;
  chains?: number[]; // omit or empty = all allowed chains
  allowDelegateCall?: boolean;
}

export interface TokenPolicyLimit {
  symbol: string; // e.g., "USDC", "USDT", "DAI", "WETH", "WBTC"
  maxTransferAmount: string; // human-readable decimal units, e.g., "100000" for 100,000 USDC
  maxApproveAmount: string;
}

export interface TreasuryPolicy {
  policyName: string;
  updatedAt: string;
  updatedBy?: string;
  allowedChainIds: number[];
  maxNativeValueEth: string; // e.g. "25" ETH per transaction (aggregated across MultiSend)
  requireAllowlistForTargets: boolean;
  requireAllowlistForRecipients: boolean;
  requiredJiraApprovals: number; // e.g. 2 JSM sign-offs required
  allowlist: AllowlistEntry[];
  tokenLimits: TokenPolicyLimit[];
  safeCurrentNonces: Record<string, number>; // key: `${chainId}:${checksummedSafeAddress}`
}

export interface SafeSignoffAnalysis {
  analyzedAt: string;
  offlineVerified: boolean;
  transaction: NormalizedSafeTransaction;
  hashes: SafeEip712Hashes;
  decodedCall: DecodedCall;
  flattenedCalls: DecodedCall[];
  riskFlags: RiskFlag[];
  overallSeverity: RiskSeverity;
  riskScore: number; // 0..100
  policyDecision: PolicyDecision;
  aggregates: {
    totalNativeValueWei: string;
    totalNativeValueEth: string;
    totalCallCount: number;
    hasDelegateCall: boolean;
    tokenOutflows: Array<{
      symbol: string;
      tokenAddress: string;
      decimals: number;
      rawTotal: string;
      formattedTotal: string;
    }>;
  };
  plainEnglishSummary: string[];
}

export interface AuditApprovalRecord {
  id: string;
  issueKey: string;
  accountId: string;
  displayName: string;
  decision: 'APPROVED' | 'REJECTED';
  attestedSafeTxHash: string;
  attestedDomainSeparator: string;
  attestedMessageHash: string;
  hardwareWalletVerified: boolean;
  note?: string;
  timestamp: string;
  recordDigest: string; // deterministic keccak256 over previous digest + approval fields (tamper-evident hash chain)
}

export interface IssueSignoffState {
  issueKey: string;
  updatedAt: string;
  updatedBy?: string;
  rawInput?: string;
  analysis: SafeSignoffAnalysis | null;
  approvals: AuditApprovalRecord[];
  lastRovoReviewAt?: string;
}
