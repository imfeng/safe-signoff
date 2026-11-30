import { concat, getAddress, getBytes, hexlify, Interface, zeroPadValue } from 'ethers';
import { SafeOperation } from './types';

export const ERC20_ABI = [
  'function transfer(address to, uint256 amount) returns (bool)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function transferFrom(address from, address to, uint256 amount) returns (bool)',
  'function increaseAllowance(address spender, uint256 addedValue) returns (bool)',
  'function decreaseAllowance(address spender, uint256 subtractedValue) returns (bool)',
] as const;

export const PERMIT2_ABI = [
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
  'function lockdown(tuple(address token, address spender)[] approvals)',
] as const;

export const SAFE_GOVERNANCE_ABI = [
  'function addOwnerWithThreshold(address owner, uint256 _threshold)',
  'function removeOwner(address prevOwner, address owner, uint256 _threshold)',
  'function swapOwner(address prevOwner, address oldOwner, address newOwner)',
  'function changeThreshold(uint256 _threshold)',
  'function enableModule(address module)',
  'function disableModule(address prevModule, address module)',
  'function setGuard(address guard)',
  'function setModuleGuard(address moduleGuard)',
  'function setFallbackHandler(address handler)',
  'function changeMasterCopy(address _masterCopy)',
  'function approveHash(bytes32 hashToApprove)',
  'function signMessage(bytes _data)',
  'function execTransactionFromModule(address to, uint256 value, bytes data, uint8 operation) returns (bool success)',
] as const;

export const MULTISEND_ABI = ['function multiSend(bytes transactions) payable'] as const;

export const PROXY_UPGRADE_ABI = [
  'function upgradeTo(address newImplementation)',
  'function upgradeToAndCall(address newImplementation, bytes data) payable',
  'function upgrade(address proxy, address implementation)',
  'function upgradeAndCall(address proxy, address implementation, bytes data) payable',
  'function changeAdmin(address newAdmin)',
  'function changeProxyAdmin(address proxy, address newAdmin)',
  'function upgradeBeaconToAndCall(address newImplementation, bytes data)',
] as const;

export const ERC20_INTERFACE = new Interface(ERC20_ABI);
export const PERMIT2_INTERFACE = new Interface(PERMIT2_ABI);
export const SAFE_GOVERNANCE_INTERFACE = new Interface(SAFE_GOVERNANCE_ABI);
export const MULTISEND_INTERFACE = new Interface(MULTISEND_ABI);
export const PROXY_UPGRADE_INTERFACE = new Interface(PROXY_UPGRADE_ABI);

export interface UnpackedMultiSendEntry {
  operation: SafeOperation;
  to: string;
  value: string;
  data: string;
}

/**
 * Unpacks Safe MultiSend packed bytes (`transactions` parameter of `multiSend(bytes)`).
 * Official Safe MultiSend binary layout per entry (85-byte header + dataLength bytes):
 * - operation: uint8 (1 byte, 0 = CALL, 1 = DELEGATECALL)
 * - to: address (20 bytes)
 * - value: uint256 (32 bytes, big-endian)
 * - dataLength: uint256 (32 bytes, big-endian)
 * - data: bytes (dataLength bytes)
 */
export function unpackMultiSendTransactions(packedHex: string): UnpackedMultiSendEntry[] {
  const bytes = getBytes(packedHex);
  const entries: UnpackedMultiSendEntry[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    if (offset + 85 > bytes.length) {
      throw new Error(
        `Truncated MultiSend entry at byte offset ${offset}: need at least 85 header bytes, remaining ${bytes.length - offset}`,
      );
    }

    const opByte = bytes[offset];
    if (opByte !== 0 && opByte !== 1) {
      throw new Error(`Invalid MultiSend operation byte ${opByte} at offset ${offset} (expected 0 or 1)`);
    }
    const operation: SafeOperation = opByte === 1 ? 1 : 0;

    const toHex = hexlify(bytes.slice(offset + 1, offset + 21));
    const to = getAddress(toHex);

    const valueHex = hexlify(bytes.slice(offset + 21, offset + 53));
    const value = BigInt(valueHex).toString(10);

    const dataLenHex = hexlify(bytes.slice(offset + 53, offset + 85));
    const dataLengthBig = BigInt(dataLenHex);
    if (dataLengthBig > BigInt(bytes.length - (offset + 85))) {
      throw new Error(
        `Truncated MultiSend data payload at offset ${offset}: declared length ${dataLengthBig.toString()} exceeds remaining bytes ${bytes.length - (offset + 85)}`,
      );
    }
    const dataLength = Number(dataLengthBig);
    const dataBytes = bytes.slice(offset + 85, offset + 85 + dataLength);
    const data = dataLength === 0 ? '0x' : hexlify(dataBytes);

    entries.push({ operation, to, value, data });
    offset += 85 + dataLength;
  }

  return entries;
}

/**
 * Encodes an array of transactions into Safe `multiSend(bytes)` calldata.
 * Used for deterministic round-trip verification and test fixtures.
 */
export function encodeMultiSendCalldata(entries: UnpackedMultiSendEntry[]): string {
  const packedEntries = entries.map((entry) => {
    const opHex = entry.operation === 1 ? '0x01' : '0x00';
    const toBytes = getBytes(getAddress(entry.to));
    const valueBytes = zeroPadValue(
      '0x' + BigInt(entry.value).toString(16).padStart(2, '0').replace(/^0+(?=[0-9a-f]{2})/, ''),
      32,
    );
    const rawDataBytes = entry.data && entry.data !== '0x' ? getBytes(entry.data) : new Uint8Array(0);
    const lenBytes = zeroPadValue('0x' + rawDataBytes.length.toString(16).padStart(2, '0'), 32);
    return concat([opHex, toBytes, valueBytes, lenBytes, rawDataBytes]);
  });

  const allPacked = packedEntries.length > 0 ? concat(packedEntries) : '0x';
  return MULTISEND_INTERFACE.encodeFunctionData('multiSend', [allPacked]);
}
