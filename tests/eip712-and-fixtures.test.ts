import { TypedDataEncoder } from 'ethers';
import { describe, expect, it } from 'vitest';
import realMainnetFixtures from './fixtures/real-mainnet-safe-txs.json';
import {
  analyzeSafeTransaction,
  computeSafeTransactionHashes,
  parseSafeServiceUrl,
  parseSafeTransactionJson,
  SAFE_DOMAIN_SEPARATOR_TYPEHASH_LEGACY,
  SAFE_DOMAIN_SEPARATOR_TYPEHASH_V130,
  SAFE_TRANSACTION_PRESETS,
  SAFE_TX_TYPEHASH,
  SafeVersion,
} from '../src/core';

describe('EIP-712 Safe Transaction Hashing & Verifiable Mainnet Fixtures (100% Offline)', () => {
  it('matches official Safe.sol v1.3.0 / v1.4.1 & legacy EIP-712 typehash constants', () => {
    expect(SAFE_DOMAIN_SEPARATOR_TYPEHASH_V130).toBe(
      '0x47e79534a245952e8b16893a336b85a3d9ea9fa8c573f3d803afb92a79469218',
    );
    expect(SAFE_DOMAIN_SEPARATOR_TYPEHASH_LEGACY).toBe(
      '0x035aff83d86937d35b32e04f0ddc6ff469290eef2f1b692d8a815c89404d4749',
    );
    expect(SAFE_TX_TYPEHASH).toBe(
      '0xbb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8',
    );
  });

  it('reproduces exact on-chain safeTxHash for real executed Ethereum Mainnet Safe transactions with zero RPC calls', () => {
    for (const fixture of realMainnetFixtures) {
      const normalized = parseSafeTransactionJson(JSON.stringify(fixture.rawApiPayload), {
        chainId: fixture.chainId,
        safeVersion: fixture.safeVersion as SafeVersion,
      });

      const hashes = computeSafeTransactionHashes(normalized);
      expect(hashes.safeTxHash).toBe(fixture.expectedSafeTxHash);

      // Cross-verify against independent ethers v6 EIP-712 TypedDataEncoder
      const ethersComputed = TypedDataEncoder.hash(
        hashes.typedData.domain,
        hashes.typedData.types,
        hashes.typedData.message,
      );
      expect(ethersComputed).toBe(fixture.expectedSafeTxHash);

      // Verify deterministic ABI decoding on each real Mainnet payload
      const analysis = analyzeSafeTransaction(normalized);
      expect(analysis.decodedCall.method).toBe(fixture.expectedMethod);
      expect(analysis.riskFlags.some((f) => f.code === 'HASH_MISMATCH_TAMPERING')).toBe(false);
    }

    // Specifically verify that ENS Endowment Safe's real MultiSendCallOnly tx unpacks both module calls
    const ensMultiSendFixture = realMainnetFixtures[1];
    const ensAnalysis = analyzeSafeTransaction(
      parseSafeTransactionJson(JSON.stringify(ensMultiSendFixture.rawApiPayload), {
        chainId: 1,
        safeVersion: '1.4.1',
      }),
    );
    expect(ensAnalysis.decodedCall.subCalls).toHaveLength(2);
    expect(ensAnalysis.decodedCall.subCalls?.[0].method).toBe('disableModule');
    expect(ensAnalysis.decodedCall.subCalls?.[1].method).toBe('enableModule');
    expect(ensAnalysis.riskFlags.some((f) => f.code === 'MODULE_CHANGE')).toBe(true);
  });

  it('verifies pinned safeTxHash, domainSeparator, and messageHash across all 5 Safe Sign-off presets', () => {
    const expectedHashes: Record<
      string,
      { safeTxHash: string; domainSeparator: string; messageHash: string }
    > = {
      'clean-usdc-payroll': {
        safeTxHash: '0x926a73e38c9970ff29ecf6139977a27ddc1b4d1a2ccd04daa29a60af61a97248',
        domainSeparator: '0x12a64f633495e165fc39cb0707c1bfbb5c55d857002698a04ad3a2ba5c38422b',
        messageHash: '0x5a7b95ca5ca6cc03818cbfd637ec5eb2229dd05c39b6e076945443172db74361',
      },
      'bybit-feb2025-exploit-vector': {
        safeTxHash: '0xa847b2a195e76cc8b700484cdbee25d0e8dc48bc7ae02b114dca566646a2118c',
        domainSeparator: '0xb3ded2bdbff5db1a87f6d551fa256e9f2bd6517a3bb84f4c2ea863fb3a559622',
        messageHash: '0x82b4f0c14600b742d442527dc6e5c959cdf83bb28e7a380399cbb616e3618eca',
      },
      'unlimited-approval-unallowlisted-spender': {
        safeTxHash: '0x7f237303bb86313112f89a5f1887fc8e9768ff70f333733ecef051aeafb08525',
        domainSeparator: '0x12a64f633495e165fc39cb0707c1bfbb5c55d857002698a04ad3a2ba5c38422b',
        messageHash: '0x3cd1bb44b85e3c3911869b6b6d0eaebbe52e3a9124c7131ecbd05e7aca3369fc',
      },
      'multisend-batch-split-limit-evasion': {
        safeTxHash: '0x5cad333c86c3d5d54e1d5861cac58d170cefee11560754c406b50da6b6edbd8e',
        domainSeparator: '0x12a64f633495e165fc39cb0707c1bfbb5c55d857002698a04ad3a2ba5c38422b',
        messageHash: '0xd1bcbbbef6ce08f331f38dc35f84e1d344f34c42ca490050f530eefc5e78ee29',
      },
      'guard-removal-and-proxy-upgrade': {
        safeTxHash: '0x311fac697a78abb7a9406ba68a516adb6329531d1ff3bab552103a8ef24c6f6f',
        domainSeparator: '0x12a64f633495e165fc39cb0707c1bfbb5c55d857002698a04ad3a2ba5c38422b',
        messageHash: '0xcde11d4e986f1e77368731a47acb1f84f8188fdb101cde3e088bd044b2ebbc8f',
      },
    };

    for (const preset of SAFE_TRANSACTION_PRESETS) {
      const analysis = analyzeSafeTransaction(preset.input);
      expect(analysis.hashes.safeTxHash).toBe(expectedHashes[preset.id].safeTxHash);
      expect(analysis.hashes.domainSeparator).toBe(expectedHashes[preset.id].domainSeparator);
      expect(analysis.hashes.messageHash).toBe(expectedHashes[preset.id].messageHash);
    }
  });

  it('parses Safe{Wallet}, Safe Transaction Service, and Safe Queue Service URLs to canonical api.safe.global', () => {
    const hash = '0x5fc3f3c21c7d630b5f0ff54f23da24b6bf414a96e2b83c74be2d93c6dab2941c';

    const appUrl = parseSafeServiceUrl(
      `https://app.safe.global/transactions/tx?safe=eth:0x4F2083f5fBede34C2714aFfb3105539775f7FE64&id=multisig_0x4F2083f5fBede34C2714aFfb3105539775f7FE64_${hash}`,
    );
    expect(appUrl.chainId).toBe(1);
    expect(appUrl.safeAddress).toBe('0x4F2083f5fBede34C2714aFfb3105539775f7FE64');
    expect(appUrl.safeTxHash).toBe(hash);
    expect(appUrl.normalizedApiUrl).toBe(
      `https://api.safe.global/tx-service/eth/api/v2/multisig-transactions/${hash}/`,
    );

    const legacyUrl = parseSafeServiceUrl(
      `https://safe-transaction-arbitrum.safe.global/api/v1/multisig-transactions/${hash}/`,
    );
    expect(legacyUrl.chainId).toBe(42161);
    expect(legacyUrl.normalizedApiUrl).toBe(
      `https://api.safe.global/tx-service/arb1/api/v2/multisig-transactions/${hash}/`,
    );

    const queueUrl = parseSafeServiceUrl(
      `https://api.safe.global/queue/api/v1/multisig-transactions/${hash}`,
    );
    expect(queueUrl.normalizedApiUrl).toBe(
      `https://api.safe.global/queue/api/v1/multisig-transactions/${hash}`,
    );

    // Reject SSRF / untrusted hosts & non-HTTPS
    expect(() =>
      parseSafeServiceUrl(`https://evil-phishing.example.com/api/v1/multisig-transactions/${hash}`),
    ).toThrow(/Untrusted host/);
    expect(() =>
      parseSafeServiceUrl(`http://api.safe.global/queue/api/v1/multisig-transactions/${hash}`),
    ).toThrow(/Only HTTPS/);
  });

  it('parses EIP-712 TypedData JSON format directly', () => {
    const preset = SAFE_TRANSACTION_PRESETS[0];
    const firstPass = analyzeSafeTransaction(preset.input);
    const reparsed = parseSafeTransactionJson(JSON.stringify(firstPass.hashes.typedData));
    const secondPass = analyzeSafeTransaction(reparsed);
    expect(secondPass.hashes.safeTxHash).toBe(firstPass.hashes.safeTxHash);
  });
});
