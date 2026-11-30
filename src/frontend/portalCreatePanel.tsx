import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Code,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import { view } from '@forge/bridge';
import type { SafeTransactionPreset } from '../core/presets';
import type { SafeSignoffAnalysis } from '../core/types';
import { callResolver, severityAppearance, verdictAppearance } from './shared';

const PortalCreatePanelApp: React.FC = () => {
  const [presets, setPresets] = useState<SafeTransactionPreset[]>([]);
  const [inputMode, setInputMode] = useState<'structured' | 'raw'>('structured');
  const [rawInput, setRawInput] = useState('');
  const [safeAddress, setSafeAddress] = useState('0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1');
  const [chainId, setChainId] = useState('1');
  const [toAddress, setToAddress] = useState('');
  const [valueWei, setValueWei] = useState('0');
  const [calldata, setCalldata] = useState('0x');
  const [operation, setOperation] = useState('0');
  const [nonce, setNonce] = useState('42');
  const [preview, setPreview] = useState<SafeSignoffAnalysis | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    callResolver<SafeTransactionPreset[]>('getPresets')
      .then((list) => setPresets(list ?? []))
      .catch(() => setPresets([]));
  }, []);

  const syncPortalProperty = async (payloadObj: Record<string, unknown>, valid: boolean) => {
    try {
      await view.submit({
        fields: [{ key: 'safe-signoff-payload', value: payloadObj }],
        isValid: valid,
      });
    } catch {
      // No-op outside customer portal create context
    }
  };

  const handlePreviewAndBind = async (overridePayload?: Record<string, unknown>) => {
    setPreviewError(null);
    try {
      const reqPayload =
        overridePayload ??
        (inputMode === 'raw'
          ? {
              transactionInput: rawInput.trim(),
              chainId: Number(chainId),
            }
          : {
              safeAddress,
              chainId: Number(chainId),
              to: toAddress,
              value: valueWei,
              data: calldata,
              operation: Number(operation),
              nonce: Number(nonce),
            });

      const res = await callResolver<{ analysis: SafeSignoffAnalysis }>('previewTransaction', reqPayload);
      setPreview(res.analysis);

      const tx = res.analysis.transaction;
      await syncPortalProperty(
        {
          safeAddress: tx.safeAddress,
          chainId: tx.chainId,
          to: tx.to,
          value: tx.value,
          data: tx.data,
          operation: tx.operation,
          safeTxGas: tx.safeTxGas,
          baseGas: tx.baseGas,
          gasPrice: tx.gasPrice,
          gasToken: tx.gasToken,
          refundReceiver: tx.refundReceiver,
          nonce: tx.nonce,
          safeVersion: tx.safeVersion,
          expectedCurrentNonce: tx.expectedCurrentNonce,
        },
        true,
      );
    } catch (err) {
      setPreview(null);
      setPreviewError((err as Error).message);
      await syncPortalProperty({}, false);
    }
  };

  const applyPreset = async (preset: SafeTransactionPreset) => {
    setInputMode('structured');
    setSafeAddress(preset.input.safeAddress);
    setChainId(String(preset.input.chainId));
    setToAddress(preset.input.to);
    setValueWei(preset.input.value);
    setCalldata(preset.input.data);
    setOperation(String(preset.input.operation));
    setNonce(String(preset.input.nonce));
    await handlePreviewAndBind({ ...preset.input });
  };

  return (
    <Stack space="space.150">
      <Heading size="small">Treasury Safe Multisig Transaction Payload</Heading>
      <Text>
        Paste a Safe transaction or Safe Transaction Service URL below. Safe Sign-off deterministically decodes the
        calldata and computes the EIP-712 safeTxHash before submission so approvers can verify it on their hardware
        wallets.
      </Text>

      {presets.length > 0 ? (
        <Box>
          <Label labelFor="portal-preset-select">Optional: Load Example Treasury Request</Label>
          <Select
            inputId="portal-preset-select"
            placeholder="Choose a sample Safe transaction..."
            options={presets.map((p) => ({ label: p.title, value: p.id }))}
            onChange={(opt) => {
              if (opt && 'value' in opt) {
                const match = presets.find((p) => p.id === opt.value);
                if (match) void applyPreset(match);
              }
            }}
          />
        </Box>
      ) : null}

      <Inline space="space.100">
        <Button
          appearance={inputMode === 'structured' ? 'primary' : 'default'}
          onClick={() => setInputMode('structured')}
        >
          Structured Safe Fields
        </Button>
        <Button appearance={inputMode === 'raw' ? 'primary' : 'default'} onClick={() => setInputMode('raw')}>
          Paste Safe JSON or URL
        </Button>
      </Inline>

      {inputMode === 'raw' ? (
        <Box>
          <Label labelFor="portal-raw-input">Safe Transaction JSON or Safe URL</Label>
          <TextArea
            id="portal-raw-input"
            placeholder="https://app.safe.global/transactions/tx?safe=eth:0x...&id=multisig_0x..._0x... or raw Safe JSON"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
          />
        </Box>
      ) : (
        <Stack space="space.100">
          <Label labelFor="portal-safe-addr">Safe Address</Label>
          <Textfield
            id="portal-safe-addr"
            value={safeAddress}
            onChange={(e) => setSafeAddress(e.target.value)}
          />
          <Inline space="space.150">
            <Box>
              <Label labelFor="portal-chain-id">Chain ID (1=Mainnet, 8453=Base, 42161=Arb)</Label>
              <Textfield id="portal-chain-id" value={chainId} onChange={(e) => setChainId(e.target.value)} />
            </Box>
            <Box>
              <Label labelFor="portal-op">Operation (0=CALL, 1=DELEGATECALL)</Label>
              <Textfield id="portal-op" value={operation} onChange={(e) => setOperation(e.target.value)} />
            </Box>
            <Box>
              <Label labelFor="portal-nonce">Safe Nonce</Label>
              <Textfield id="portal-nonce" value={nonce} onChange={(e) => setNonce(e.target.value)} />
            </Box>
          </Inline>
          <Label labelFor="portal-to">Target Address (to)</Label>
          <Textfield
            id="portal-to"
            placeholder="0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
            value={toAddress}
            onChange={(e) => setToAddress(e.target.value)}
          />
          <Label labelFor="portal-val">Value (wei)</Label>
          <Textfield id="portal-val" value={valueWei} onChange={(e) => setValueWei(e.target.value)} />
          <Label labelFor="portal-data">Calldata (0x hex)</Label>
          <TextArea id="portal-data" value={calldata} onChange={(e) => setCalldata(e.target.value)} />
        </Stack>
      )}

      <Button appearance="primary" onClick={() => handlePreviewAndBind()}>
        Verify & Attach EIP-712 Hash to Request
      </Button>

      {previewError ? (
        <SectionMessage appearance="error" title="Could Not Decode Transaction">
          <Text>{previewError}</Text>
        </SectionMessage>
      ) : null}

      {preview ? (
        <SectionMessage
          appearance={verdictAppearance(preview.policyDecision)}
          title={`Verified Offline — Policy Pre-Check: ${preview.policyDecision}`}
        >
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Text>Risk Level:</Text>
              <Lozenge appearance={severityAppearance(preview.overallSeverity)}>
                {preview.overallSeverity}
              </Lozenge>
            </Inline>
            <Text>{preview.decodedCall.summary}</Text>
            <Code>{`safeTxHash: ${preview.hashes.safeTxHash}`}</Code>
          </Stack>
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <PortalCreatePanelApp />
  </React.StrictMode>,
);
