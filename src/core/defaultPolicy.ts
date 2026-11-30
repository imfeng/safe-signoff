import { getAddress, isAddress } from 'ethers';
import { AllowlistEntry, TreasuryPolicy } from './types';

export function createDefaultTreasuryPolicy(): TreasuryPolicy {
  return {
    policyName: 'Institutional Treasury Standard Policy v1',
    updatedAt: '2026-12-01T00:00:00.000Z',
    allowedChainIds: [1, 10, 137, 8453, 42161, 11155111],
    maxNativeValueEth: '25',
    requireAllowlistForTargets: true,
    requireAllowlistForRecipients: true,
    requiredJiraApprovals: 2,
    allowlist: [
      {
        address: getAddress('0x40A2aCCbd92BCA938b02010E17A5b8929b49130D'),
        label: 'Safe MultiSendCallOnly v1.3.0',
        allowDelegateCall: true,
      },
      {
        address: getAddress('0x9641d764fc13c8B624c04430C7356C1C7C8102e2'),
        label: 'Safe MultiSendCallOnly v1.4.1',
        allowDelegateCall: true,
      },
      {
        address: getAddress('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'),
        label: 'USDC Token (Ethereum Mainnet)',
        chains: [1],
        allowDelegateCall: false,
      },
      {
        address: getAddress('0xdAC17F958D2ee523a2206206994597C13D831ec7'),
        label: 'USDT Token (Ethereum Mainnet)',
        chains: [1],
        allowDelegateCall: false,
      },
      {
        address: getAddress('0x6B175474E89094C44Da98b954EedeAC495271d0F'),
        label: 'DAI Stablecoin (Ethereum Mainnet)',
        chains: [1],
        allowDelegateCall: false,
      },
      {
        address: getAddress('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'),
        label: 'WETH (Ethereum Mainnet)',
        chains: [1],
        allowDelegateCall: false,
      },
      {
        address: getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'),
        label: 'USDC Token (Base)',
        chains: [8453],
        allowDelegateCall: false,
      },
      {
        address: getAddress('0xaf88d065e77c8cC2239327C5EDb3A432268e5831'),
        label: 'USDC Token (Arbitrum One)',
        chains: [42161],
        allowDelegateCall: false,
      },
      {
        address: getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8'),
        label: 'Treasury Operations Warm Wallet',
        allowDelegateCall: false,
      },
      {
        address: getAddress('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'),
        label: 'Verified Payroll Settlement Vault',
        allowDelegateCall: false,
      },
    ],
    tokenLimits: [
      { symbol: 'USDC', maxTransferAmount: '250000', maxApproveAmount: '250000' },
      { symbol: 'USDT', maxTransferAmount: '250000', maxApproveAmount: '250000' },
      { symbol: 'DAI', maxTransferAmount: '250000', maxApproveAmount: '250000' },
      { symbol: 'WETH', maxTransferAmount: '25', maxApproveAmount: '25' },
      { symbol: 'WBTC', maxTransferAmount: '2', maxApproveAmount: '2' },
      { symbol: 'stETH', maxTransferAmount: '25', maxApproveAmount: '25' },
    ],
    safeCurrentNonces: {},
  };
}

export function sanitizeTreasuryPolicy(partial: Partial<TreasuryPolicy>, updatedBy?: string): TreasuryPolicy {
  const base = createDefaultTreasuryPolicy();

  const allowlist: AllowlistEntry[] = Array.isArray(partial.allowlist)
    ? partial.allowlist
        .filter((entry) => entry && typeof entry.address === 'string' && isAddress(entry.address.trim()))
        .map((entry) => ({
          address: getAddress(entry.address.trim()),
          label: (entry.label || 'Allowlisted Address').trim(),
          chains: Array.isArray(entry.chains) ? entry.chains.map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined,
          allowDelegateCall: Boolean(entry.allowDelegateCall),
        }))
    : base.allowlist;

  const allowedChainIds =
    Array.isArray(partial.allowedChainIds) && partial.allowedChainIds.length > 0
      ? partial.allowedChainIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : base.allowedChainIds;

  const requiredJiraApprovals =
    partial.requiredJiraApprovals !== undefined && Number(partial.requiredJiraApprovals) >= 1
      ? Math.min(10, Math.floor(Number(partial.requiredJiraApprovals)))
      : base.requiredJiraApprovals;

  const maxNativeValueEth =
    typeof partial.maxNativeValueEth === 'string' && partial.maxNativeValueEth.trim() !== ''
      ? partial.maxNativeValueEth.trim()
      : base.maxNativeValueEth;

  const safeCurrentNonces: Record<string, number> = {};
  if (partial.safeCurrentNonces && typeof partial.safeCurrentNonces === 'object') {
    for (const [k, v] of Object.entries(partial.safeCurrentNonces)) {
      const num = Number(v);
      if (Number.isInteger(num) && num >= 0) {
        safeCurrentNonces[k] = num;
      }
    }
  }

  return {
    policyName: (partial.policyName || base.policyName).trim(),
    updatedAt: new Date().toISOString(),
    updatedBy,
    allowedChainIds,
    maxNativeValueEth,
    requireAllowlistForTargets:
      partial.requireAllowlistForTargets !== undefined
        ? Boolean(partial.requireAllowlistForTargets)
        : base.requireAllowlistForTargets,
    requireAllowlistForRecipients:
      partial.requireAllowlistForRecipients !== undefined
        ? Boolean(partial.requireAllowlistForRecipients)
        : base.requireAllowlistForRecipients,
    requiredJiraApprovals,
    allowlist,
    tokenLimits: Array.isArray(partial.tokenLimits) ? partial.tokenLimits : base.tokenLimits,
    safeCurrentNonces,
  };
}

export function findAllowlistEntry(
  policy: TreasuryPolicy,
  address: string,
  chainId: number,
): AllowlistEntry | undefined {
  const lower = address.toLowerCase();
  return policy.allowlist.find((entry) => {
    if (entry.address.toLowerCase() !== lower) return false;
    if (entry.chains && entry.chains.length > 0 && !entry.chains.includes(chainId)) {
      return false;
    }
    return true;
  });
}
