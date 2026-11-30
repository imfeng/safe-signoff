import { fetch as forgeFetch } from '@forge/api';
import { parseSafeServiceUrl, parseSafeTransactionJson } from '../core/parser';
import { NormalizedSafeTransaction, SafeVersion } from '../core/types';

export interface FetchSafeTransactionOptions {
  apiKey?: string;
  safeVersion?: SafeVersion;
  expectedCurrentNonce?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Optional external lookup for Safe Transaction Service / Safe Queue Service URLs.
 * - Strictly restricted to allowlisted `https://api.safe.global` endpoints via `parseSafeServiceUrl`.
 * - Preserves the URL's `safeTxHash` as `claimedSafeTxHash` so our offline EIP-712 engine
 *   independently recomputes and verifies the hash to catch API/gateway tampering.
 */
export async function fetchTransactionFromSafeService(
  rawUrl: string,
  options?: FetchSafeTransactionOptions,
): Promise<NormalizedSafeTransaction> {
  const parsedUrl = parseSafeServiceUrl(rawUrl);

  // Double-enforce single allowlisted egress host before making network request
  const target = new URL(parsedUrl.normalizedApiUrl);
  if (target.protocol !== 'https:' || target.hostname !== 'api.safe.global') {
    throw new Error(`Blocked egress to non-allowlisted host: ${target.hostname}`);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options?.apiKey) {
    headers.Authorization = `Bearer ${options.apiKey}`;
  }

  const httpFetch = options?.fetchImpl ?? (forgeFetch as unknown as typeof fetch);
  const response = await httpFetch(parsedUrl.normalizedApiUrl, {
    method: 'GET',
    headers,
    redirect: 'error', // Refuse cross-host redirects so Authorization headers never leak and tampering fails loudly
  });

  if (!response.ok) {
    throw new Error(
      `Safe Transaction Service returned HTTP ${response.status} for ${parsedUrl.normalizedApiUrl}. ` +
        'You can always paste the raw Safe transaction parameters or JSON directly for 100% offline decoding.',
    );
  }

  const bodyText = await response.text();
  const normalized = parseSafeTransactionJson(bodyText, {
    chainId: parsedUrl.chainId,
    safeAddress: parsedUrl.safeAddress,
    safeVersion: options?.safeVersion,
    expectedCurrentNonce: options?.expectedCurrentNonce,
  });

  return {
    ...normalized,
    claimedSafeTxHash: normalized.claimedSafeTxHash ?? parsedUrl.safeTxHash,
    sourceUrl: parsedUrl.originalUrl,
  };
}
