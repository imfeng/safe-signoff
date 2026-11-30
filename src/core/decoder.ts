import { formatEther, formatUnits, getAddress, getBytes } from 'ethers';
import {
  ERC20_INTERFACE,
  MULTISEND_INTERFACE,
  PERMIT2_INTERFACE,
  PROXY_UPGRADE_INTERFACE,
  SAFE_GOVERNANCE_INTERFACE,
  unpackMultiSendTransactions,
} from './abis';
import { getChainMetadata, lookupCanonicalContract, lookupKnownToken } from './knownContracts';
import { DecodedCall, DecodedParameter, SafeOperation, TokenTransferDetail } from './types';

const MAX_DECODE_DEPTH = 5;
// Treat >= 2^128 - 1 (including uint160.max and uint256.max) as effectively unlimited token approval
export const UNLIMITED_APPROVAL_THRESHOLD = (1n << 128n) - 1n;

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function normalizeHexData(data: string): string {
  const trimmed = (data || '0x').trim();
  if (trimmed === '' || trimmed === '0x' || trimmed === '0X') {
    return '0x';
  }
  const prefixed = trimmed.startsWith('0x') || trimmed.startsWith('0X') ? `0x${trimmed.slice(2)}` : `0x${trimmed}`;
  if (prefixed.length % 2 !== 0 || !/^0x[0-9a-fA-F]*$/.test(prefixed)) {
    throw new Error(`Invalid hex calldata: ${data}`);
  }
  return prefixed.toLowerCase();
}

export function decodeCall(params: {
  chainId: number;
  safeAddress: string;
  to: string;
  value: string;
  data: string;
  operation: SafeOperation;
  callIndex?: string;
  depth?: number;
}): DecodedCall {
  const callIndex = params.callIndex ?? '0';
  const depth = params.depth ?? 0;
  const to = getAddress(params.to);
  const safeAddress = getAddress(params.safeAddress);
  const valueBig = BigInt(params.value || '0');
  const value = valueBig.toString(10);
  const chainMeta = getChainMetadata(params.chainId);
  const formattedEthValue = `${formatEther(valueBig)} ${chainMeta.nativeSymbol}`;
  const data = normalizeHexData(params.data);
  const dataBytes = data === '0x' ? new Uint8Array(0) : getBytes(data);
  const dataByteLength = dataBytes.length;
  const selector = dataByteLength >= 4 ? data.slice(0, 10) : null;
  const operationName = params.operation === 1 ? 'DELEGATECALL' : 'CALL';

  const canonical = lookupCanonicalContract(to);
  const knownToken = lookupKnownToken(params.chainId, to);
  const isSelfCall = to.toLowerCase() === safeAddress.toLowerCase();
  const toLabel = isSelfCall
    ? 'Self (This Safe)'
    : canonical?.label ?? (knownToken ? `${knownToken.symbol} (${knownToken.name})` : undefined);

  // 1. Empty calldata -> pure native value transfer (or empty delegatecall)
  if (dataByteLength === 0) {
    if (params.operation === 1) {
      return {
        callIndex,
        depth,
        operation: 1,
        operationName,
        to,
        toLabel,
        value,
        formattedEthValue,
        data,
        dataByteLength,
        selector: null,
        category: 'delegatecall_raw',
        standard: 'Raw DelegateCall',
        method: 'fallback()',
        signature: null,
        summary: `DELEGATECALL with empty calldata to ${toLabel ?? to}`,
        params: [],
      };
    }

    return {
      callIndex,
      depth,
      operation: 0,
      operationName,
      to,
      toLabel,
      value,
      formattedEthValue,
      data,
      dataByteLength,
      selector: null,
      category: 'native_transfer',
      standard: 'Native Transfer',
      method: 'nativeTransfer',
      signature: null,
      summary: `Transfer ${formattedEthValue} to ${toLabel ? `${toLabel} (${shortenAddress(to)})` : to}`,
      params: [
        { name: 'recipient', type: 'address', value: to },
        { name: 'value', type: 'uint256', value, formatted: formattedEthValue },
      ],
    };
  }

  // 2. MultiSend batch (`multiSend(bytes)`)
  if (selector === '0x8d80ff0a' && depth < MAX_DECODE_DEPTH) {
    try {
      const parsed = MULTISEND_INTERFACE.parseTransaction({ data, value: valueBig });
      if (parsed && parsed.name === 'multiSend') {
        const packedBytes = parsed.args[0] as string;
        const unpacked = unpackMultiSendTransactions(packedBytes);
        const subCalls = unpacked.map((entry, idx) =>
          decodeCall({
            chainId: params.chainId,
            safeAddress,
            to: entry.to,
            value: entry.value,
            data: entry.data,
            operation: entry.operation,
            callIndex: `${callIndex}.${idx + 1}`,
            depth: depth + 1,
          }),
        );

        return {
          callIndex,
          depth,
          operation: params.operation,
          operationName,
          to,
          toLabel,
          value,
          formattedEthValue,
          data,
          dataByteLength,
          selector,
          category: 'multisend',
          standard: canonical?.kind === 'multisend_call_only' ? 'Safe MultiSendCallOnly' : 'Safe MultiSend',
          method: 'multiSend',
          signature: parsed.signature,
          summary: `${operationName} MultiSend batch executing ${subCalls.length} sub-transaction(s) via ${toLabel ?? to}`,
          params: [
            {
              name: 'transactionsCount',
              type: 'uint256',
              value: String(subCalls.length),
            },
          ],
          subCalls,
        };
      }
    } catch {
      // Fall through to generic handling if malformed MultiSend bytes
    }
  }

  // 3. Safe Governance / Self-Configuration methods
  try {
    const parsedGov = SAFE_GOVERNANCE_INTERFACE.parseTransaction({ data, value: valueBig });
    if (parsedGov) {
      const decodedParams: DecodedParameter[] = parsedGov.fragment.inputs.map((input, idx) => {
        const rawVal = parsedGov.args[idx];
        const strVal = typeof rawVal === 'bigint' ? rawVal.toString(10) : String(rawVal);
        return {
          name: input.name,
          type: input.type,
          value: input.type === 'address' ? getAddress(strVal) : strVal,
        };
      });

      const summary = buildSafeGovernanceSummary(parsedGov.name, decodedParams, toLabel ?? to);

      return {
        callIndex,
        depth,
        operation: params.operation,
        operationName,
        to,
        toLabel,
        value,
        formattedEthValue,
        data,
        dataByteLength,
        selector,
        category: 'safe_governance',
        standard: 'Safe Smart Account Governance',
        method: parsedGov.name,
        signature: parsedGov.signature,
        summary,
        params: decodedParams,
      };
    }
  } catch {
    // Not a Safe governance method
  }

  // 4. Proxy Upgrade methods (EIP-1967 / Transparent / UUPS / Beacon)
  try {
    const parsedUpgrade = PROXY_UPGRADE_INTERFACE.parseTransaction({ data, value: valueBig });
    if (parsedUpgrade) {
      const decodedParams: DecodedParameter[] = parsedUpgrade.fragment.inputs.map((input, idx) => {
        const rawVal = parsedUpgrade.args[idx];
        const strVal = typeof rawVal === 'bigint' ? rawVal.toString(10) : String(rawVal);
        return {
          name: input.name,
          type: input.type,
          value: input.type === 'address' ? getAddress(strVal) : strVal,
        };
      });

      const implParam =
        decodedParams.find((p) => p.name === 'newImplementation' || p.name === 'implementation' || p.name === 'newAdmin')
          ?.value ?? 'unknown';

      const subCalls: DecodedCall[] = [];
      const initDataParam = decodedParams.find((p) => p.name === 'data' && p.type === 'bytes');
      if (initDataParam && initDataParam.value !== '0x' && depth < MAX_DECODE_DEPTH) {
        const targetImpl = implParam !== 'unknown' ? implParam : to;
        subCalls.push(
          decodeCall({
            chainId: params.chainId,
            safeAddress,
            to: targetImpl,
            value: '0',
            data: initDataParam.value,
            operation: 1,
            callIndex: `${callIndex}.init`,
            depth: depth + 1,
          }),
        );
      }

      return {
        callIndex,
        depth,
        operation: params.operation,
        operationName,
        to,
        toLabel,
        value,
        formattedEthValue,
        data,
        dataByteLength,
        selector,
        category: 'proxy_upgrade',
        standard: 'Proxy Admin / EIP-1967 Upgrade',
        method: parsedUpgrade.name,
        signature: parsedUpgrade.signature,
        summary: `Proxy ${parsedUpgrade.name} on ${toLabel ?? to} -> ${implParam}`,
        params: decodedParams,
        subCalls: subCalls.length > 0 ? subCalls : undefined,
      };
    }
  } catch {
    // Not a proxy upgrade method
  }

  // 5. Permit2 allowance methods
  try {
    const parsedPermit2 = PERMIT2_INTERFACE.parseTransaction({ data, value: valueBig });
    if (parsedPermit2 && parsedPermit2.name === 'approve') {
      const tokenAddr = getAddress(String(parsedPermit2.args[0]));
      const spender = getAddress(String(parsedPermit2.args[1]));
      const amountBig = BigInt(parsedPermit2.args[2]);
      const expirationBig = BigInt(parsedPermit2.args[3]);
      const permitToken = lookupKnownToken(params.chainId, tokenAddr);
      const decimals = permitToken?.decimals ?? 18;
      const symbol = permitToken?.symbol ?? `ERC20(${shortenAddress(tokenAddr)})`;
      const isUnlimited = amountBig >= UNLIMITED_APPROVAL_THRESHOLD;
      const formattedAmount = isUnlimited
        ? `UNLIMITED (${symbol})`
        : `${formatUnits(amountBig, decimals)} ${symbol}`;

      return {
        callIndex,
        depth,
        operation: params.operation,
        operationName,
        to,
        toLabel,
        value,
        formattedEthValue,
        data,
        dataByteLength,
        selector,
        category: 'erc20',
        standard: 'Uniswap Permit2',
        method: 'approve',
        signature: parsedPermit2.signature,
        summary: `Permit2 approve ${formattedAmount} for spender ${spender}`,
        params: [
          { name: 'token', type: 'address', value: tokenAddr },
          { name: 'spender', type: 'address', value: spender },
          { name: 'amount', type: 'uint160', value: amountBig.toString(10), formatted: formattedAmount },
          { name: 'expiration', type: 'uint48', value: expirationBig.toString(10) },
        ],
        tokenDetail: {
          tokenAddress: tokenAddr,
          tokenSymbol: symbol,
          tokenDecimals: decimals,
          isKnownToken: Boolean(permitToken),
          counterparty: spender,
          rawAmount: amountBig.toString(10),
          formattedAmount,
          isUnlimitedApproval: isUnlimited,
          action: 'permit2Approve',
        },
      };
    }
  } catch {
    // Not Permit2
  }

  // 6. ERC-20 standard methods (transfer, approve, transferFrom, increaseAllowance, decreaseAllowance)
  try {
    const parsedErc20 = ERC20_INTERFACE.parseTransaction({ data, value: valueBig });
    if (parsedErc20) {
      const decimals = knownToken?.decimals ?? 18;
      const symbol = knownToken?.symbol ?? `TOKEN(${shortenAddress(to)})`;
      let counterparty = to;
      let amountBig = 0n;
      let action: TokenTransferDetail['action'] = 'transfer';

      if (parsedErc20.name === 'transfer') {
        counterparty = getAddress(String(parsedErc20.args[0]));
        amountBig = BigInt(parsedErc20.args[1]);
        action = 'transfer';
      } else if (parsedErc20.name === 'approve') {
        counterparty = getAddress(String(parsedErc20.args[0]));
        amountBig = BigInt(parsedErc20.args[1]);
        action = 'approve';
      } else if (parsedErc20.name === 'transferFrom') {
        counterparty = getAddress(String(parsedErc20.args[1]));
        amountBig = BigInt(parsedErc20.args[2]);
        action = 'transferFrom';
      } else if (parsedErc20.name === 'increaseAllowance') {
        counterparty = getAddress(String(parsedErc20.args[0]));
        amountBig = BigInt(parsedErc20.args[1]);
        action = 'increaseAllowance';
      } else if (parsedErc20.name === 'decreaseAllowance') {
        counterparty = getAddress(String(parsedErc20.args[0]));
        amountBig = BigInt(parsedErc20.args[1]);
        action = 'decreaseAllowance';
      }

      const isApprovalAction = action === 'approve' || action === 'increaseAllowance';
      const isUnlimited = isApprovalAction && amountBig >= UNLIMITED_APPROVAL_THRESHOLD;
      const formattedAmount = isUnlimited
        ? `UNLIMITED (${symbol})`
        : knownToken
          ? `${formatUnits(amountBig, decimals)} ${symbol}`
          : `${amountBig.toString(10)} raw units (${symbol})`;

      const decodedParams: DecodedParameter[] = parsedErc20.fragment.inputs.map((input, idx) => {
        const rawVal = parsedErc20.args[idx];
        const strVal = typeof rawVal === 'bigint' ? rawVal.toString(10) : String(rawVal);
        return {
          name: input.name,
          type: input.type,
          value: input.type === 'address' ? getAddress(strVal) : strVal,
          formatted: input.type === 'uint256' ? formattedAmount : undefined,
        };
      });

      const opPrefix = params.operation === 1 ? '[DELEGATECALL!] ' : '';
      const verb =
        action === 'approve' || action === 'increaseAllowance'
          ? `Approve ${formattedAmount} to spender ${counterparty}`
          : action === 'decreaseAllowance'
            ? `Decrease ${symbol} allowance by ${formattedAmount} for ${counterparty}`
            : `Transfer ${formattedAmount} to ${counterparty}`;

      return {
        callIndex,
        depth,
        operation: params.operation,
        operationName,
        to,
        toLabel,
        value,
        formattedEthValue,
        data,
        dataByteLength,
        selector,
        category: 'erc20',
        standard: 'ERC-20',
        method: parsedErc20.name,
        signature: parsedErc20.signature,
        summary: `${opPrefix}${verb}`,
        params: decodedParams,
        tokenDetail: {
          tokenAddress: to,
          tokenSymbol: symbol,
          tokenDecimals: decimals,
          isKnownToken: Boolean(knownToken),
          counterparty,
          rawAmount: amountBig.toString(10),
          formattedAmount,
          isUnlimitedApproval: isUnlimited,
          action,
        },
      };
    }
  } catch {
    // Not ERC-20
  }

  // 7. Unknown / Custom contract selector
  return {
    callIndex,
    depth,
    operation: params.operation,
    operationName,
    to,
    toLabel,
    value,
    formattedEthValue,
    data,
    dataByteLength,
    selector,
    category: params.operation === 1 ? 'delegatecall_raw' : 'unknown_call',
    standard: 'Unverified / Custom ABI',
    method: selector ? `unknown(${selector})` : 'rawCalldata',
    signature: null,
    summary: `${operationName} to ${toLabel ?? to} invoking unverified selector ${selector ?? 'raw'} (${dataByteLength} bytes)${valueBig > 0n ? ` with ${formattedEthValue}` : ''}`,
    params: [
      { name: 'selector', type: 'bytes4', value: selector ?? '0x' },
      { name: 'calldataBytes', type: 'uint256', value: String(dataByteLength) },
    ],
  };
}

function buildSafeGovernanceSummary(method: string, params: DecodedParameter[], targetLabel: string): string {
  const byName = Object.fromEntries(params.map((p) => [p.name, p.value]));
  switch (method) {
    case 'addOwnerWithThreshold':
      return `Add Safe owner ${byName.owner} and set signing threshold to ${byName._threshold}`;
    case 'removeOwner':
      return `Remove Safe owner ${byName.owner} and set signing threshold to ${byName._threshold}`;
    case 'swapOwner':
      return `Swap Safe owner ${byName.oldOwner} -> ${byName.newOwner}`;
    case 'changeThreshold':
      return `Change Safe signing threshold to ${byName._threshold}`;
    case 'enableModule':
      return `Enable Safe module ${byName.module} (grants threshold-bypassing execution power)`;
    case 'disableModule':
      return `Disable Safe module ${byName.module}`;
    case 'setGuard':
      return byName.guard === '0x0000000000000000000000000000000000000000'
        ? 'Disable (remove) active Safe Transaction Guard'
        : `Set Safe Transaction Guard to ${byName.guard}`;
    case 'setModuleGuard':
      return byName.moduleGuard === '0x0000000000000000000000000000000000000000'
        ? 'Disable (remove) Safe Module Guard'
        : `Set Safe Module Guard to ${byName.moduleGuard}`;
    case 'setFallbackHandler':
      return `Set Safe Fallback Handler to ${byName.handler}`;
    case 'changeMasterCopy':
      return `Change Safe MasterCopy (implementation) to ${byName._masterCopy}`;
    default:
      return `Invoke Safe governance ${method} on ${targetLabel}`;
  }
}

export function flattenDecodedCalls(root: DecodedCall): DecodedCall[] {
  const result: DecodedCall[] = [root];
  if (root.subCalls && root.subCalls.length > 0) {
    for (const child of root.subCalls) {
      result.push(...flattenDecodedCalls(child));
    }
  }
  return result;
}
