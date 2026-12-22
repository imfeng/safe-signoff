import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  Code,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import type { AllowlistEntry, TreasuryPolicy } from '../core/types';
import { callResolver } from './shared';

interface PolicyConfigResponse {
  policy: TreasuryPolicy;
  hasSafeServiceApiKey: boolean;
}

const AdminPolicyPageApp: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [policyName, setPolicyName] = useState('');
  const [maxNativeEth, setMaxNativeEth] = useState('25');
  const [requiredApprovals, setRequiredApprovals] = useState('2');
  const [allowedChainsCsv, setAllowedChainsCsv] = useState('1, 10, 137, 8453, 42161, 11155111');
  const [requireTargetAllowlist, setRequireTargetAllowlist] = useState(true);
  const [requireRecipientAllowlist, setRequireRecipientAllowlist] = useState(true);
  const [allowlist, setAllowlist] = useState<AllowlistEntry[]>([]);
  const [tokenLimitsJson, setTokenLimitsJson] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [newApiKey, setNewApiKey] = useState('');

  // New allowlist entry inputs
  const [newAddr, setNewAddr] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newAllowDelegate, setNewAllowDelegate] = useState(false);

  const hydrateFromPolicy = (res: PolicyConfigResponse) => {
    const p = res.policy;
    setPolicyName(p.policyName);
    setMaxNativeEth(p.maxNativeValueEth);
    setRequiredApprovals(String(p.requiredJiraApprovals));
    setAllowedChainsCsv(p.allowedChainIds.join(', '));
    setRequireTargetAllowlist(p.requireAllowlistForTargets);
    setRequireRecipientAllowlist(p.requireAllowlistForRecipients);
    setAllowlist(p.allowlist);
    setTokenLimitsJson(JSON.stringify(p.tokenLimits, null, 2));
    setHasApiKey(res.hasSafeServiceApiKey);
  };

  useEffect(() => {
    callResolver<PolicyConfigResponse>('getPolicyConfig')
      .then((res) => hydrateFromPolicy(res))
      .catch((err) => setErrorMsg((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const handleAddAllowlistEntry = () => {
    if (!newAddr.trim()) return;
    setAllowlist((prev) => [
      ...prev,
      {
        address: newAddr.trim(),
        label: newLabel.trim() || 'Allowlisted Counterparty',
        allowDelegateCall: newAllowDelegate,
      },
    ]);
    setNewAddr('');
    setNewLabel('');
    setNewAllowDelegate(false);
  };

  const handleRemoveAllowlistEntry = (addrToRemove: string) => {
    setAllowlist((prev) => prev.filter((item) => item.address.toLowerCase() !== addrToRemove.toLowerCase()));
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsedChains = allowedChainsCsv
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);

      const parsedTokenLimits = JSON.parse(tokenLimitsJson);
      const res = await callResolver<PolicyConfigResponse>('savePolicyConfig', {
        policy: {
          policyName,
          maxNativeValueEth: maxNativeEth,
          requiredJiraApprovals: Number(requiredApprovals),
          allowedChainIds: parsedChains,
          requireAllowlistForTargets: requireTargetAllowlist,
          requireAllowlistForRecipients: requireRecipientAllowlist,
          allowlist,
          tokenLimits: parsedTokenLimits,
        },
        safeServiceApiKey: newApiKey !== '' ? newApiKey : undefined,
      });
      hydrateFromPolicy(res);
      setNewApiKey('');
      setStatusMsg('Saved Treasury Policy to Forge KVS storage.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await callResolver<PolicyConfigResponse>('resetPolicyDefaults');
      hydrateFromPolicy(res);
      setStatusMsg('Restored default Institutional Treasury Standard Policy.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.150" alignBlock="center">
        <Spinner size="medium" />
        <Text>Loading Safe Sign-off Treasury Policy from Forge KVS...</Text>
      </Inline>
    );
  }

  const allowlistHead = {
    cells: [
      { key: 'label', content: 'Label' },
      { key: 'address', content: 'Checksummed Address' },
      { key: 'delegate', content: 'DelegateCall Allowed' },
      { key: 'actions', content: 'Action' },
    ],
  };

  const allowlistRows = allowlist.map((entry) => ({
    key: entry.address,
    cells: [
      { key: 'label', content: <Text weight="bold">{entry.label}</Text> },
      { key: 'address', content: <Code>{entry.address}</Code> },
      {
        key: 'delegate',
        content: (
          <Lozenge appearance={entry.allowDelegateCall ? 'warning' : 'neutral'}>
            {entry.allowDelegateCall ? 'ALLOWED' : 'CALL ONLY'}
          </Lozenge>
        ),
      },
      {
        key: 'actions',
        content: (
          <Button appearance="subtle" onClick={() => handleRemoveAllowlistEntry(entry.address)}>
            Remove
          </Button>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.250">
      <Heading size="medium">AI Web3 Safe Sign-off — Treasury Policy & Allowlist Administration</Heading>
      <Text>
        Configure deterministic change-control rules enforced by both the JSM Sign-off Checklist Panel and the Safe
        Sign-off Reviewer Rovo Agent. Policies are persisted in Atlassian Forge hosted storage (@forge/kvs).
      </Text>

      {errorMsg ? (
        <SectionMessage appearance="error" title="Policy Update Failed">
          <Text>{errorMsg}</Text>
        </SectionMessage>
      ) : null}

      {statusMsg ? (
        <SectionMessage appearance="success" title="Policy Saved">
          <Text>{statusMsg}</Text>
        </SectionMessage>
      ) : null}

      <Box>
        <Stack space="space.150">
          <Heading size="small">1. Global Limits & Sign-off Quorum</Heading>
          <Label labelFor="policy-name-field">Policy Name</Label>
          <Textfield
            id="policy-name-field"
            value={policyName}
            onChange={(e) => setPolicyName(e.target.value)}
          />

          <Inline space="space.200">
            <Box>
              <Label labelFor="max-eth-field">Max Native Outflow per Tx (ETH)</Label>
              <Textfield
                id="max-eth-field"
                value={maxNativeEth}
                onChange={(e) => setMaxNativeEth(e.target.value)}
              />
            </Box>
            <Box>
              <Label labelFor="quorum-field">Required Hardware-Verified JSM Sign-offs</Label>
              <Textfield
                id="quorum-field"
                value={requiredApprovals}
                onChange={(e) => setRequiredApprovals(e.target.value)}
              />
            </Box>
          </Inline>

          <Label labelFor="chains-csv-field">Allowed Chain IDs (comma-separated)</Label>
          <Textfield
            id="chains-csv-field"
            value={allowedChainsCsv}
            onChange={(e) => setAllowedChainsCsv(e.target.value)}
          />

          <Checkbox
            name="req-target-allowlist"
            isChecked={requireTargetAllowlist}
            onChange={(e) => setRequireTargetAllowlist(Boolean(e.target.checked))}
            label="Require all target smart contracts / recipients (tx.to) to be in Treasury Allowlist"
          />
          <Checkbox
            name="req-recipient-allowlist"
            isChecked={requireRecipientAllowlist}
            onChange={(e) => setRequireRecipientAllowlist(Boolean(e.target.checked))}
            label="Require decoded ERC-20 / Permit2 recipient & spender addresses to be in Treasury Allowlist"
          />
        </Stack>
      </Box>

      <Box>
        <Stack space="space.150">
          <Heading size="small">{`2. Allowlisted Contracts & Counterparties (${allowlist.length})`}</Heading>
          <DynamicTable head={allowlistHead} rows={allowlistRows} emptyView={<Text>Allowlist is empty.</Text>} />

          <Inline space="space.150" alignBlock="end">
            <Box>
              <Label labelFor="new-allowlist-addr">Address (0x...)</Label>
              <Textfield
                id="new-allowlist-addr"
                placeholder="0x..."
                value={newAddr}
                onChange={(e) => setNewAddr(e.target.value)}
              />
            </Box>
            <Box>
              <Label labelFor="new-allowlist-label">Counterparty / Protocol Label</Label>
              <Textfield
                id="new-allowlist-label"
                placeholder="e.g., Institutional Custody Vault"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
              />
            </Box>
            <Checkbox
              name="new-allow-delegate"
              isChecked={newAllowDelegate}
              onChange={(e) => setNewAllowDelegate(Boolean(e.target.checked))}
              label="Allow DELEGATECALL"
            />
            <Button appearance="default" onClick={handleAddAllowlistEntry}>
              Add Address
            </Button>
          </Inline>
        </Stack>
      </Box>

      <Box>
        <Stack space="space.100">
          <Heading size="small">3. Optional Safe Transaction Service API Key (Forge Encrypted Secret Store)</Heading>
          <Inline space="space.100" alignBlock="center">
            <Text>Current Secret Status:</Text>
            <Lozenge appearance={hasApiKey ? 'success' : 'neutral'}>
              {hasApiKey ? 'API KEY CONFIGURED' : 'NOT SET (UNAUTHENTICATED PUBLIC TIER)'}
            </Lozenge>
          </Inline>
          <Label labelFor="safe-api-key-field">Update api.safe.global Bearer API Key (Optional)</Label>
          <Textfield
            id="safe-api-key-field"
            type="password"
            placeholder="Leave blank to keep existing setting"
            value={newApiKey}
            onChange={(e) => setNewApiKey(e.target.value)}
          />
        </Stack>
      </Box>

      <ButtonGroup>
        <Button appearance="primary" isDisabled={saving} onClick={handleSave}>
          Save Treasury Policy
        </Button>
        <Button appearance="subtle" isDisabled={saving} onClick={handleReset}>
          Reset to Defaults
        </Button>
      </ButtonGroup>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <AdminPolicyPageApp />
  </React.StrictMode>,
);
