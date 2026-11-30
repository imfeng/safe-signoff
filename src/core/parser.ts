import { getAddress, isAddress, ZeroAddress } from 'ethers';
import { getChainMetadata, SHORTNAME_TO_CHAIN_ID } from './knownContracts';
import { NormalizedSafeTransaction, SafeOperation, SafeTransactionInput, SafeVersion } from './types';

export interface ParsedSafeServiceUrl {
  originalUrl: string;
  normalizedApiUrl: string;
  chainId?: number;
  chainShortName?: string;
  safeAddress?: string;
  safeTxHash: string;
}

const LEGACY_TX_SERVICE_HOST_MAP: Record<string, { shortName: string; chainId: number }> = {
  'safe-transaction-mainnet.safe.global': { shortName: 'eth', chainId: 1 },
  'safe-transaction-optimism.safe.global': { shortName: 'oeth', chainId: 10 },
  'safe-transaction-bsc.safe.global': { shortName: 'bnb', chainId: 56 },
  'safe-transaction-gnosis-chain.safe.global': { shortName: 'gno', chainId: 100 },
  'safe-transaction-polygon.safe.global': { shortName: 'pol', chainId: 137 },
  'safe-transaction-base.safe.global': { shortName: 'base', chainId: 8453 },
  'safe-transaction-arbitrum.safe.global': { shortName: 'arb1', chainId: 42161 },
  'safe-transaction-avalanche.safe.global': { shortName: 'avax', chainId: 43114 },
  'safe-transaction-sepolia.safe.global': { shortName: 'sep', chainId: 11155111 },
};

function normalizeUintString(val: unknown, fieldName: string, defaultVal = '0'): string {
  if (val === undefined || val === null || val === '') {
    return defaultVal;
  }
  if (typeof val === 'number') {
    if (!Number.isInteger(val) || val < 0) {
      throw new Error(`Invalid numeric ${fieldName}: ${val}`);
    }
    return BigInt(val).toString(10);
  }
  if (typeof val === 'bigint') {
    if (val < 0n) throw new Error(`Negative ${fieldName} is not allowed`);
    return val.toString(10);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed === '') return defaultVal;
    const n = BigInt(trimmed);
    if (n < 0n) throw new Error(`Negative ${fieldName} is not allowed`);
    return n.toString(10);
  }
  throw new Error(`Unsupported value type for ${fieldName}`);
}

function normalizeSafeVersion(ver?: string): SafeVersion {
  if (!ver) return '1.4.1';
  const cleaned = ver.trim().replace(/^v/i, '');
  if (cleaned.startsWith('1.1')) return '1.1.1';
  if (cleaned.startsWith('1.2')) return '1.2.0';
  if (cleaned.startsWith('1.3')) return '1.3.0';
  return '1.4.1';
}

function parseAddressMaybeEip3770(raw: string, fieldName: string): { address: string; chainIdFromPrefix?: number } {
  const trimmed = raw.trim();
  if (trimmed.includes(':')) {
    const [prefix, addrPart] = trimmed.split(':', 2);
    const chainIdFromPrefix = SHORTNAME_TO_CHAIN_ID[prefix.toLowerCase()];
    if (!isAddress(addrPart)) {
      throw new Error(`Invalid ${fieldName} address in EIP-3770 string: ${raw}`);
    }
    return { address: getAddress(addrPart), chainIdFromPrefix };
  }
  if (!isAddress(trimmed)) {
    throw new Error(`Invalid Ethereum address for ${fieldName}: ${raw}`);
  }
  return { address: getAddress(trimmed) };
}

export function normalizeSafeTransaction(input: SafeTransactionInput): NormalizedSafeTransaction {
  const safeParsed = parseAddressMaybeEip3770(input.safeAddress, 'safeAddress');
  const toParsed = parseAddressMaybeEip3770(input.to, 'to');
  const chainId = Number(input.chainId || safeParsed.chainIdFromPrefix || 1);
  if (!Number.isInteger(chainId) || chainId <= 0) {
    throw new Error(`Invalid chainId: ${input.chainId}`);
  }
  const chainMeta = getChainMetadata(chainId);

  const opNum = Number(input.operation ?? 0);
  if (opNum !== 0 && opNum !== 1) {
    throw new Error(`Invalid Safe operation: ${input.operation} (must be 0 for CALL or 1 for DELEGATECALL)`);
  }
  const operation: SafeOperation = opNum === 1 ? 1 : 0;

  const nonceNum = Number(input.nonce);
  if (!Number.isInteger(nonceNum) || nonceNum < 0) {
    throw new Error(`Invalid Safe nonce: ${input.nonce}`);
  }

  const dataTrimmed = (input.data ?? '0x').trim();
  const dataNormalized =
    dataTrimmed === '' || dataTrimmed === '0x' || dataTrimmed === '0X'
      ? '0x'
      : (dataTrimmed.startsWith('0x') || dataTrimmed.startsWith('0X')
          ? `0x${dataTrimmed.slice(2)}`
          : `0x${dataTrimmed}`
        ).toLowerCase();

  if (dataNormalized !== '0x' && (dataNormalized.length % 2 !== 0 || !/^0x[0-9a-f]+$/.test(dataNormalized))) {
    throw new Error(`Invalid hex calldata: ${input.data}`);
  }

  const gasToken = input.gasToken && input.gasToken.trim() !== '' ? getAddress(input.gasToken.trim()) : ZeroAddress;
  const refundReceiver =
    input.refundReceiver && input.refundReceiver.trim() !== '' ? getAddress(input.refundReceiver.trim()) : ZeroAddress;

  const claimedSafeTxHash =
    input.claimedSafeTxHash && /^0x[0-9a-fA-F]{64}$/.test(input.claimedSafeTxHash.trim())
      ? input.claimedSafeTxHash.trim().toLowerCase()
      : undefined;

  return {
    safeAddress: safeParsed.address,
    chainId,
    chainName: chainMeta.name,
    chainShortName: chainMeta.shortName,
    to: toParsed.address,
    value: normalizeUintString(input.value, 'value', '0'),
    data: dataNormalized,
    operation,
    operationName: operation === 1 ? 'DELEGATECALL' : 'CALL',
    safeTxGas: normalizeUintString(input.safeTxGas, 'safeTxGas', '0'),
    baseGas: normalizeUintString(input.baseGas, 'baseGas', '0'),
    gasPrice: normalizeUintString(input.gasPrice, 'gasPrice', '0'),
    gasToken,
    refundReceiver,
    nonce: nonceNum,
    safeVersion: normalizeSafeVersion(input.safeVersion),
    expectedCurrentNonce:
      input.expectedCurrentNonce !== undefined && Number.isInteger(Number(input.expectedCurrentNonce))
        ? Number(input.expectedCurrentNonce)
        : undefined,
    claimedSafeTxHash,
    sourceUrl: input.sourceUrl,
  };
}

/**
 * Parses a pasted JSON string from:
 * - Safe Transaction Service API (`/api/v1/multisig-transactions/...` or `/api/v2/...`)
 * - Safe Queue Service API (`/queue/api/v1/multisig-transactions/...`)
 * - EIP-712 TypedData JSON (`{ domain, types, message }`)
 * - Direct SafeTransactionInput JSON object
 */
export function parseSafeTransactionJson(
  rawJson: string,
  defaults?: { chainId?: number; safeAddress?: string; safeVersion?: SafeVersion; expectedCurrentNonce?: number },
): NormalizedSafeTransaction {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`Invalid JSON payload: ${(err as Error).message}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object representing a Safe multisig transaction');
  }

  // Case 1: EIP-712 TypedData JSON ({ domain: { chainId, verifyingContract }, message: { to, value, ... } })
  if (parsed.domain && typeof parsed.domain === 'object' && parsed.message && typeof parsed.message === 'object') {
    const domain = parsed.domain as Record<string, unknown>;
    const msg = parsed.message as Record<string, unknown>;
    const inferredVersion: SafeVersion =
      defaults?.safeVersion ?? (domain.chainId === undefined ? '1.1.1' : '1.4.1');

    return normalizeSafeTransaction({
      safeAddress: String(domain.verifyingContract ?? defaults?.safeAddress ?? ''),
      chainId: Number(domain.chainId ?? defaults?.chainId ?? 1),
      to: String(msg.to ?? ''),
      value: String(msg.value ?? '0'),
      data: String(msg.data ?? '0x'),
      operation: Number(msg.operation ?? 0) as SafeOperation,
      safeTxGas: String(msg.safeTxGas ?? '0'),
      baseGas: String(msg.baseGas ?? '0'),
      gasPrice: String(msg.gasPrice ?? '0'),
      gasToken: String(msg.gasToken ?? ZeroAddress),
      refundReceiver: String(msg.refundReceiver ?? ZeroAddress),
      nonce: Number(msg.nonce ?? 0),
      safeVersion: inferredVersion,
      expectedCurrentNonce: defaults?.expectedCurrentNonce,
      claimedSafeTxHash: typeof parsed.safeTxHash === 'string' ? parsed.safeTxHash : undefined,
    });
  }

  // Case 2: Safe Transaction Service / Safe Queue Service / Safe CLI JSON
  const safeAddr = String(parsed.safe ?? parsed.safeAddress ?? defaults?.safeAddress ?? '');
  if (!safeAddr) {
    throw new Error('Missing `safeAddress` (or `safe`) in transaction JSON');
  }

  let chainId = Number(parsed.chainId ?? parsed.chain ?? defaults?.chainId ?? 0);
  if (!chainId && typeof parsed.chain === 'string') {
    chainId = SHORTNAME_TO_CHAIN_ID[parsed.chain.toLowerCase()] ?? 1;
  }
  if (!chainId) {
    const maybePrefix = safeAddr.includes(':') ? SHORTNAME_TO_CHAIN_ID[safeAddr.split(':')[0].toLowerCase()] : undefined;
    chainId = maybePrefix ?? 1;
  }

  return normalizeSafeTransaction({
    safeAddress: safeAddr,
    chainId,
    to: String(parsed.to ?? ''),
    value: String(parsed.value ?? '0'),
    data: String(parsed.data ?? '0x'),
    operation: Number(parsed.operation ?? 0) as SafeOperation,
    safeTxGas: String(parsed.safeTxGas ?? '0'),
    baseGas: String(parsed.baseGas ?? '0'),
    gasPrice: String(parsed.gasPrice ?? '0'),
    gasToken: String(parsed.gasToken ?? ZeroAddress),
    refundReceiver: String(parsed.refundReceiver ?? ZeroAddress),
    nonce: Number(parsed.nonce ?? 0),
    safeVersion: normalizeSafeVersion(
      typeof parsed.safeVersion === 'string' ? parsed.safeVersion : defaults?.safeVersion,
    ),
    expectedCurrentNonce:
      parsed.expectedCurrentNonce !== undefined
        ? Number(parsed.expectedCurrentNonce)
        : defaults?.expectedCurrentNonce,
    claimedSafeTxHash: typeof parsed.safeTxHash === 'string' ? parsed.safeTxHash : undefined,
  });
}

/**
 * Pure, deterministic parser for Safe{Wallet} web URLs and Safe Transaction Service / Queue Service URLs.
 * Rewrites all supported URLs to the single allowlisted canonical endpoint on `https://api.safe.global`.
 *
 * Supported formats:
 * 1. Safe{Wallet} UI URL:
 *    `https://app.safe.global/transactions/tx?safe=eth:0x1234...&id=multisig_0x1234..._0xabcd...`
 * 2. Canonical Safe Transaction Service v1/v2 URL:
 *    `https://api.safe.global/tx-service/eth/api/v2/multisig-transactions/0xabcd.../`
 * 3. Canonical Safe Queue Service URL:
 *    `https://api.safe.global/queue/api/v1/multisig-transactions/0xabcd...`
 * 4. Legacy per-chain Safe Transaction Service URL:
 *    `https://safe-transaction-mainnet.safe.global/api/v1/multisig-transactions/0xabcd.../`
 */
export function parseSafeServiceUrl(rawUrl: string): ParsedSafeServiceUrl {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new Error('Only HTTPS Safe URLs are permitted');
  }

  const host = parsedUrl.hostname.toLowerCase();

  // Format 1: app.safe.global web interface link
  if (host === 'app.safe.global') {
    const safeParam = parsedUrl.searchParams.get('safe') ?? '';
    const idParam = parsedUrl.searchParams.get('id') ?? '';
    const hashMatch = idParam.match(/(0x[0-9a-fA-F]{64})$/);
    if (!hashMatch) {
      throw new Error(
        'Could not extract 32-byte `safeTxHash` from app.safe.global URL `id` query parameter (expected id=multisig_<safe>_<0xsafeTxHash>)',
      );
    }
    const safeTxHash = hashMatch[1].toLowerCase();

    let chainShortName = 'eth';
    let chainId: number | undefined = 1;
    let safeAddress: string | undefined;

    if (safeParam.includes(':')) {
      const [prefix, addr] = safeParam.split(':', 2);
      chainShortName = prefix.toLowerCase();
      chainId = SHORTNAME_TO_CHAIN_ID[chainShortName];
      if (isAddress(addr)) {
        safeAddress = getAddress(addr);
      }
    } else if (isAddress(safeParam)) {
      safeAddress = getAddress(safeParam);
    }

    return {
      originalUrl: rawUrl.trim(),
      normalizedApiUrl: `https://api.safe.global/tx-service/${chainShortName}/api/v2/multisig-transactions/${safeTxHash}/`,
      chainId,
      chainShortName,
      safeAddress,
      safeTxHash,
    };
  }

  // Format 2 & 3: api.safe.global
  if (host === 'api.safe.global') {
    const txServiceMatch = parsedUrl.pathname.match(
      /^\/tx-service\/([a-z0-9-]+)\/api\/v[12]\/multisig-transactions\/(0x[0-9a-fA-F]{64})\/?$/,
    );
    if (txServiceMatch) {
      const chainShortName = txServiceMatch[1].toLowerCase();
      const safeTxHash = txServiceMatch[2].toLowerCase();
      return {
        originalUrl: rawUrl.trim(),
        normalizedApiUrl: `https://api.safe.global/tx-service/${chainShortName}/api/v2/multisig-transactions/${safeTxHash}/`,
        chainId: SHORTNAME_TO_CHAIN_ID[chainShortName],
        chainShortName,
        safeTxHash,
      };
    }

    const queueMatch = parsedUrl.pathname.match(/^\/queue\/api\/v1\/multisig-transactions\/(0x[0-9a-fA-F]{64})\/?$/);
    if (queueMatch) {
      const safeTxHash = queueMatch[1].toLowerCase();
      return {
        originalUrl: rawUrl.trim(),
        normalizedApiUrl: `https://api.safe.global/queue/api/v1/multisig-transactions/${safeTxHash}`,
        safeTxHash,
      };
    }

    throw new Error(
      `Unsupported api.safe.global path: ${parsedUrl.pathname} (expected /tx-service/{chain}/api/v2/multisig-transactions/{hash}/ or /queue/api/v1/multisig-transactions/{hash})`,
    );
  }

  // Format 4: Legacy safe-transaction-*.safe.global
  const legacyChain = LEGACY_TX_SERVICE_HOST_MAP[host];
  if (legacyChain) {
    const legacyMatch = parsedUrl.pathname.match(/^\/api\/v[12]\/multisig-transactions\/(0x[0-9a-fA-F]{64})\/?$/);
    if (!legacyMatch) {
      throw new Error(`Unsupported legacy Safe Transaction Service path: ${parsedUrl.pathname}`);
    }
    const safeTxHash = legacyMatch[1].toLowerCase();
    return {
      originalUrl: rawUrl.trim(),
      normalizedApiUrl: `https://api.safe.global/tx-service/${legacyChain.shortName}/api/v2/multisig-transactions/${safeTxHash}/`,
      chainId: legacyChain.chainId,
      chainShortName: legacyChain.shortName,
      safeTxHash,
    };
  }

  throw new Error(
    `Untrusted host "${host}". Safe Sign-off only permits allowlisted Safe Transaction Service URLs (api.safe.global / app.safe.global).`,
  );
}
