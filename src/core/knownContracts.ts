import { getAddress } from 'ethers';

export interface ChainMetadata {
  chainId: number;
  name: string;
  shortName: string; // EIP-3770 short name used by Safe{Wallet} & Safe Transaction Service
  nativeSymbol: string;
}

export const KNOWN_CHAINS: Record<number, ChainMetadata> = {
  1: { chainId: 1, name: 'Ethereum Mainnet', shortName: 'eth', nativeSymbol: 'ETH' },
  10: { chainId: 10, name: 'OP Mainnet', shortName: 'oeth', nativeSymbol: 'ETH' },
  56: { chainId: 56, name: 'BNB Smart Chain', shortName: 'bnb', nativeSymbol: 'BNB' },
  100: { chainId: 100, name: 'Gnosis Chain', shortName: 'gno', nativeSymbol: 'xDAI' },
  137: { chainId: 137, name: 'Polygon PoS', shortName: 'pol', nativeSymbol: 'POL' },
  8453: { chainId: 8453, name: 'Base', shortName: 'base', nativeSymbol: 'ETH' },
  42161: { chainId: 42161, name: 'Arbitrum One', shortName: 'arb1', nativeSymbol: 'ETH' },
  43114: { chainId: 43114, name: 'Avalanche C-Chain', shortName: 'avax', nativeSymbol: 'AVAX' },
  11155111: { chainId: 11155111, name: 'Sepolia Testnet', shortName: 'sep', nativeSymbol: 'SEP' },
};

export const SHORTNAME_TO_CHAIN_ID: Record<string, number> = {
  eth: 1,
  mainnet: 1,
  oeth: 10,
  optimism: 10,
  bnb: 56,
  bsc: 56,
  gno: 100,
  gnosis: 100,
  pol: 137,
  matic: 137,
  polygon: 137,
  base: 8453,
  arb1: 42161,
  arbitrum: 42161,
  avax: 43114,
  avalanche: 43114,
  sep: 11155111,
  sepolia: 11155111,
};

export function getChainMetadata(chainId: number): ChainMetadata {
  return (
    KNOWN_CHAINS[chainId] ?? {
      chainId,
      name: `Chain ${chainId}`,
      shortName: `chain-${chainId}`,
      nativeSymbol: 'ETH',
    }
  );
}

export interface CanonicalSafeContract {
  address: string;
  label: string;
  kind: 'multisend' | 'multisend_call_only' | 'fallback_handler' | 'safe_singleton' | 'sign_message_lib' | 'permit2';
}

const RAW_CANONICAL_CONTRACTS: CanonicalSafeContract[] = [
  // Official Safe MultiSendCallOnly (safe for delegatecall because sub-calls cannot delegatecall)
  {
    address: '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D',
    label: 'Safe: MultiSendCallOnly v1.3.0',
    kind: 'multisend_call_only',
  },
  {
    address: '0x9641d764fc13c8B624c04430C7356C1C7C8102e2',
    label: 'Safe: MultiSendCallOnly v1.4.1',
    kind: 'multisend_call_only',
  },
  // Official Safe MultiSend (allows nested delegatecall inside batch)
  {
    address: '0xA238CBeb142c10Ef7Ad8442C6D1f9E89e07e7761',
    label: 'Safe: MultiSend v1.3.0',
    kind: 'multisend',
  },
  {
    address: '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526',
    label: 'Safe: MultiSend v1.4.1',
    kind: 'multisend',
  },
  {
    address: '0x8D29bE29923b68abfDD21e541b9374737B49cdAD',
    label: 'Safe: MultiSend v1.1.1',
    kind: 'multisend',
  },
  // Official Safe Fallback Handlers & Singletons
  {
    address: '0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4',
    label: 'Safe: CompatibilityFallbackHandler v1.3.0',
    kind: 'fallback_handler',
  },
  {
    address: '0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99',
    label: 'Safe: CompatibilityFallbackHandler v1.4.1',
    kind: 'fallback_handler',
  },
  {
    address: '0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552',
    label: 'Safe: Singleton v1.3.0',
    kind: 'safe_singleton',
  },
  {
    address: '0x41675C099F32341bf84BFc5382aF534df5C7461a',
    label: 'Safe: Singleton v1.4.1',
    kind: 'safe_singleton',
  },
  {
    address: '0x34CfAC646f301356fAa8B21e94227e3583Fe3F5F',
    label: 'Safe: Singleton v1.1.1',
    kind: 'safe_singleton',
  },
  {
    address: '0xA65387F16B013cf2Af4605Ad8aA5ec25a2cbA3a2',
    label: 'Safe: SignMessageLib v1.3.0',
    kind: 'sign_message_lib',
  },
  {
    address: '0xd53cd0aB83D845Ac265BE939c57F53AD838012c9',
    label: 'Safe: SignMessageLib v1.4.1',
    kind: 'sign_message_lib',
  },
  {
    address: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    label: 'Uniswap Permit2',
    kind: 'permit2',
  },
];

export const CANONICAL_CONTRACTS_BY_ADDRESS: Record<string, CanonicalSafeContract> = Object.fromEntries(
  RAW_CANONICAL_CONTRACTS.map((entry) => {
    const checksummed = getAddress(entry.address);
    return [checksummed.toLowerCase(), { ...entry, address: checksummed }];
  }),
);

export interface KnownTokenInfo {
  chainId: number;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
}

const RAW_KNOWN_TOKENS: KnownTokenInfo[] = [
  // Ethereum Mainnet (1)
  { chainId: 1, address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  { chainId: 1, address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: 'USDT', name: 'Tether USD', decimals: 6 },
  { chainId: 1, address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', symbol: 'DAI', name: 'Dai Stablecoin', decimals: 18 },
  { chainId: 1, address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
  { chainId: 1, address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', symbol: 'WBTC', name: 'Wrapped BTC', decimals: 8 },
  { chainId: 1, address: '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', symbol: 'stETH', name: 'Lido Staked Ether', decimals: 18 },
  // Base (8453)
  { chainId: 8453, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin (Base)', decimals: 6 },
  { chainId: 8453, address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether (Base)', decimals: 18 },
  // Arbitrum One (42161)
  { chainId: 42161, address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', symbol: 'USDC', name: 'USD Coin (Arbitrum)', decimals: 6 },
  { chainId: 42161, address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', symbol: 'USDT', name: 'Tether USD (Arbitrum)', decimals: 6 },
  { chainId: 42161, address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', symbol: 'WETH', name: 'Wrapped Ether (Arbitrum)', decimals: 18 },
  // OP Mainnet (10)
  { chainId: 10, address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', symbol: 'USDC', name: 'USD Coin (Optimism)', decimals: 6 },
  { chainId: 10, address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether (Optimism)', decimals: 18 },
  // Polygon PoS (137)
  { chainId: 137, address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', symbol: 'USDC', name: 'USD Coin (Polygon)', decimals: 6 },
  // Sepolia (11155111)
  { chainId: 11155111, address: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', symbol: 'USDC', name: 'Circle Testnet USDC (Sepolia)', decimals: 6 },
];

export const KNOWN_TOKENS_MAP: Record<string, KnownTokenInfo> = Object.fromEntries(
  RAW_KNOWN_TOKENS.map((t) => {
    const checksummed = getAddress(t.address);
    return [`${t.chainId}:${checksummed.toLowerCase()}`, { ...t, address: checksummed }];
  }),
);

export function lookupKnownToken(chainId: number, address: string): KnownTokenInfo | undefined {
  return KNOWN_TOKENS_MAP[`${chainId}:${address.toLowerCase()}`];
}

export function lookupCanonicalContract(address: string): CanonicalSafeContract | undefined {
  return CANONICAL_CONTRACTS_BY_ADDRESS[address.toLowerCase()];
}
