import React from 'react';
import {
  Badge,
  Box,
  Code,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

export async function callResolver<T>(
  functionKey: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const result = payload !== undefined ? await invoke(functionKey, payload) : await invoke(functionKey);
  return result as unknown as T;
}
import type {
  DecodedCall,
  PolicyDecision,
  RiskFlag,
  RiskSeverity,
  SafeSignoffAnalysis,
} from '../core/types';

export function severityAppearance(
  severity: RiskSeverity,
): 'danger' | 'warning' | 'information' | 'success' | 'neutral' {
  switch (severity) {
    case 'CRITICAL':
      return 'danger';
    case 'HIGH':
      return 'warning';
    case 'MEDIUM':
      return 'information';
    case 'LOW':
      return 'success';
    default:
      return 'neutral';
  }
}

export function verdictAppearance(decision: PolicyDecision): 'error' | 'warning' | 'success' {
  switch (decision) {
    case 'BLOCK':
      return 'error';
    case 'ESCALATE':
      return 'warning';
    case 'PASS':
      return 'success';
  }
}

export const VerdictBanner: React.FC<{
  analysis: SafeSignoffAnalysis;
  policyName: string;
  validApprovals: number;
  requiredApprovals: number;
}> = ({ analysis, policyName, validApprovals, requiredApprovals }) => {
  const title =
    analysis.policyDecision === 'BLOCK'
      ? `POLICY VERDICT: BLOCK — Critical Security Risk (${analysis.riskFlags.length} flag(s))`
      : analysis.policyDecision === 'ESCALATE'
        ? `POLICY VERDICT: ESCALATE — Policy Exceptions Require Review (${analysis.riskFlags.length} flag(s))`
        : 'POLICY VERDICT: PASS — Within Configured Treasury Policy';

  return (
    <SectionMessage appearance={verdictAppearance(analysis.policyDecision)} title={title}>
      <Stack space="space.100">
        <Inline space="space.150" alignBlock="center">
          <Text>Overall Risk:</Text>
          <Lozenge appearance={severityAppearance(analysis.overallSeverity)}>
            {analysis.overallSeverity}
          </Lozenge>
          <Text>Risk Score:</Text>
          <Badge appearance={analysis.riskScore >= 50 ? 'danger' : analysis.riskScore > 0 ? 'warning' : 'success'}>
            {analysis.riskScore}
          </Badge>
          <Text>Reviewer attestations:</Text>
          <Lozenge appearance={validApprovals >= requiredApprovals ? 'success' : 'information'}>
            {`${validApprovals} / ${requiredApprovals} recorded`}
          </Lozenge>
        </Inline>
        <Text>{`Evaluated offline against "${policyName}" • Total Native Outflow: ${analysis.aggregates.totalNativeValueEth} • Operations: ${analysis.aggregates.totalCallCount}`}</Text>
      </Stack>
    </SectionMessage>
  );
};

export const HardwareHashCard: React.FC<{ analysis: SafeSignoffAnalysis }> = ({ analysis }) => {
  const tx = analysis.transaction;
  const hashBlock = [
    `Safe Address   : ${tx.safeAddress}`,
    `Network        : ${tx.chainName} (chainId: ${tx.chainId} | Safe v${tx.safeVersion})`,
    `Nonce          : ${tx.nonce}   |   Operation: ${tx.operation} (${tx.operationName})`,
    `safeTxHash     : ${analysis.hashes.safeTxHash}`,
    `Domain Hash    : ${analysis.hashes.domainSeparator}`,
    `Message Hash   : ${analysis.hashes.messageHash}`,
  ].join('\n');

  return (
    <Box>
      <Stack space="space.100">
        <Heading size="small">EIP-712 Hardware Wallet Verification (Deterministic Offline Calculation)</Heading>
        <Text>
          Compare these hashes byte-for-byte with what your Ledger, Trezor, Keystone, or Lattice1 hardware screen
          displays BEFORE signing. Never rely solely on a web wallet preview.
        </Text>
        <CodeBlock language="text" showLineNumbers={false} text={hashBlock} />
      </Stack>
    </Box>
  );
};

export const DecodedCallsTable: React.FC<{ calls: DecodedCall[] }> = ({ calls }) => {
  const head = {
    cells: [
      { key: 'idx', content: '#' },
      { key: 'op', content: 'Op' },
      { key: 'target', content: 'Target Contract' },
      { key: 'method', content: 'Decoded Method' },
      { key: 'summary', content: 'Plain-English Effect' },
    ],
  };

  const rows = calls.map((call) => ({
    key: `call-${call.callIndex}`,
    cells: [
      { key: 'idx', content: <Code>{call.callIndex}</Code> },
      {
        key: 'op',
        content: (
          <Lozenge appearance={call.operation === 1 ? 'danger' : 'neutral'}>
            {call.operationName}
          </Lozenge>
        ),
      },
      {
        key: 'target',
        content: (
          <Stack space="space.050">
            {call.toLabel ? <Text weight="bold">{call.toLabel}</Text> : null}
            <Code>{`${call.to.slice(0, 10)}...${call.to.slice(-6)}`}</Code>
          </Stack>
        ),
      },
      {
        key: 'method',
        content: (
          <Stack space="space.050">
            <Text weight="bold">{call.method}</Text>
            <Text>{call.standard}</Text>
          </Stack>
        ),
      },
      {
        key: 'summary',
        content: <Text>{call.summary}</Text>,
      },
    ],
  }));

  return (
    <Box>
      <Stack space="space.100">
        <Heading size="small">{`Deterministic Call Breakdown (${calls.length} decoded step(s))`}</Heading>
        <DynamicTable head={head} rows={rows} emptyView={<Text>No calls decoded.</Text>} />
      </Stack>
    </Box>
  );
};

export const RiskFlagsList: React.FC<{ flags: RiskFlag[] }> = ({ flags }) => {
  if (flags.length === 0) {
    return (
      <SectionMessage appearance="success" title="No Risk Flags Triggered">
        <Text>
          Target contract, counterparty, value limits, CALL operation type, and Safe nonce all pass policy validation.
        </Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.150">
      <Heading size="small">{`Risk Flags & Policy Violations (${flags.length})`}</Heading>
      {flags.map((flag) => (
        <SectionMessage
          key={flag.id}
          appearance={
            flag.severity === 'CRITICAL'
              ? 'error'
              : flag.severity === 'HIGH'
                ? 'warning'
                : 'information'
          }
          title={`[${flag.severity}] ${flag.title}${flag.callIndex ? ` (Call #${flag.callIndex})` : ''}`}
        >
          <Stack space="space.050">
            <Text>{flag.detail}</Text>
            <Text weight="bold">{`Recommended Action: ${flag.remediation}`}</Text>
          </Stack>
        </SectionMessage>
      ))}
    </Stack>
  );
};
