import { AbiCoder, concat, getAddress, keccak256, toUtf8Bytes } from 'ethers';
import { NormalizedSafeTransaction, SafeEip712Hashes, SafeVersion } from './types';

/**
 * Official Safe v1.3.0 & v1.4.1 EIP-712 typehashes from Safe.sol / GnosisSafe.sol:
 * - DOMAIN_SEPARATOR_TYPEHASH = keccak256("EIP712Domain(uint256 chainId,address verifyingContract)")
 *   = 0x47e79534a245952e8b16893a336b85a3d9ea9fa8c573f3d803afb92a79469218
 * - SAFE_TX_TYPEHASH = keccak256("SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)")
 *   = 0xbb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8
 *
 * Legacy Safe v1.0.0 - v1.2.0 omitted chainId in EIP712Domain:
 * - DOMAIN_SEPARATOR_TYPEHASH_LEGACY = keccak256("EIP712Domain(address verifyingContract)")
 *   = 0x035aff83d86937d35b32e04f0ddc6ff469290eef2f1b692d8a815c89404d4749
 */
export const SAFE_DOMAIN_SEPARATOR_TYPEHASH_V130 = keccak256(
  toUtf8Bytes('EIP712Domain(uint256 chainId,address verifyingContract)'),
);

export const SAFE_DOMAIN_SEPARATOR_TYPEHASH_LEGACY = keccak256(
  toUtf8Bytes('EIP712Domain(address verifyingContract)'),
);

export const SAFE_TX_TYPEHASH = keccak256(
  toUtf8Bytes(
    'SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)',
  ),
);

export const SAFE_TX_EIP712_TYPES = {
  SafeTx: [
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'data', type: 'bytes' },
    { name: 'operation', type: 'uint8' },
    { name: 'safeTxGas', type: 'uint256' },
    { name: 'baseGas', type: 'uint256' },
    { name: 'gasPrice', type: 'uint256' },
    { name: 'gasToken', type: 'address' },
    { name: 'refundReceiver', type: 'address' },
    { name: 'nonce', type: 'uint256' },
  ],
};

function usesLegacyDomainWithoutChainId(version: SafeVersion): boolean {
  return version === '1.1.1' || version === '1.2.0';
}

/**
 * Deterministically computes the Safe EIP-712 Domain Hash (`domainSeparator`),
 * Message Struct Hash (`messageHash`), raw preimage (`encodedTransactionData`),
 * and `safeTxHash` (`Safe.getTransactionHash`) completely offline.
 *
 * Hardware wallets (Ledger, Trezor, Keystone, Lattice1) display either:
 * - `domainSeparator` ("Domain Hash") + `messageHash` ("Message Hash"), and/or
 * - `safeTxHash` alongside structured EIP-712 fields.
 */
export function computeSafeTransactionHashes(tx: NormalizedSafeTransaction): SafeEip712Hashes {
  const coder = AbiCoder.defaultAbiCoder();
  const safeAddress = getAddress(tx.safeAddress);
  const to = getAddress(tx.to);
  const gasToken = getAddress(tx.gasToken);
  const refundReceiver = getAddress(tx.refundReceiver);
  const isLegacy = usesLegacyDomainWithoutChainId(tx.safeVersion);

  const domainSeparator = isLegacy
    ? keccak256(coder.encode(['bytes32', 'address'], [SAFE_DOMAIN_SEPARATOR_TYPEHASH_LEGACY, safeAddress]))
    : keccak256(
        coder.encode(
          ['bytes32', 'uint256', 'address'],
          [SAFE_DOMAIN_SEPARATOR_TYPEHASH_V130, BigInt(tx.chainId), safeAddress],
        ),
      );

  const dataHash = keccak256(tx.data);

  const messageHash = keccak256(
    coder.encode(
      [
        'bytes32',
        'address',
        'uint256',
        'bytes32',
        'uint8',
        'uint256',
        'uint256',
        'uint256',
        'address',
        'address',
        'uint256',
      ],
      [
        SAFE_TX_TYPEHASH,
        to,
        BigInt(tx.value),
        dataHash,
        tx.operation,
        BigInt(tx.safeTxGas),
        BigInt(tx.baseGas),
        BigInt(tx.gasPrice),
        gasToken,
        refundReceiver,
        BigInt(tx.nonce),
      ],
    ),
  );

  // Matches Safe.encodeTransactionData: abi.encodePacked(bytes1(0x19), bytes1(0x01), domainSeparator, safeTxHashStruct)
  const encodedTransactionData = concat(['0x1901', domainSeparator, messageHash]);
  const safeTxHash = keccak256(encodedTransactionData);

  return {
    safeTxHash,
    domainSeparator,
    messageHash,
    encodedTransactionData,
    safeVersion: tx.safeVersion,
    typedData: {
      domain: isLegacy
        ? { verifyingContract: safeAddress }
        : { chainId: tx.chainId, verifyingContract: safeAddress },
      primaryType: 'SafeTx',
      types: {
        SafeTx: [...SAFE_TX_EIP712_TYPES.SafeTx],
      },
      message: {
        to,
        value: tx.value,
        data: tx.data,
        operation: tx.operation,
        safeTxGas: tx.safeTxGas,
        baseGas: tx.baseGas,
        gasPrice: tx.gasPrice,
        gasToken,
        refundReceiver,
        nonce: tx.nonce,
      },
    },
  };
}
