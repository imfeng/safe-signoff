import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  Code,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  useProductContext,
} from '@forge/react';
import { events, rovo, showFlag } from '@forge/bridge';
import type { SafeTransactionPreset } from '../core/presets';
import type { IssueSignoffState, PolicyDecision, TreasuryPolicy } from '../core/types';
import {
  AI_REVIEWERS, aiApprovalStatus, aiTransactionSummary, reviewConsensus, reviewerVerdict, sameReviewBinding,
  type AiReviewBinding, type AiReviewerKey, type AiReviewResponse,
} from '../core/aiCrossCheck';
import CrossCheckView, { type Card } from './crossCheckView';
import { callResolver, DecodedCallsTable, HardwareHashCard, RiskFlagsList, VerdictBanner } from './shared';

interface IssuePanelResponse {
  issueKey: string;
  state: IssueSignoffState;
  policy: TreasuryPolicy;
  auditIntegrity: {
    chainIntact: boolean;
    validCountForActiveHash: number;
    staleHashCount: number;
    rejectionsForActiveHash: number;
  };
  currentAccountId?: string;
  aiConfigured?: boolean;
  aiBinding?: AiReviewBinding;
}

interface CrossCheckRun {
  id: number;
  issueKey: string;
  binding: AiReviewBinding;
  responses: Partial<Record<AiReviewerKey, AiReviewResponse>>;
}

const CHAIN_OPTIONS = [
  { label: 'Ethereum Mainnet (1)', value: '1' },
  { label: 'Base (8453)', value: '8453' },
  { label: 'Arbitrum One (42161)', value: '42161' },
  { label: 'OP Mainnet (10)', value: '10' },
  { label: 'Polygon PoS (137)', value: '137' },
  { label: 'Sepolia Testnet (11155111)', value: '11155111' },
];

const OPERATION_OPTIONS = [
  { label: '0 — CALL (Standard Call)', value: '0' },
  { label: '1 — DELEGATECALL (Executes in Safe Storage)', value: '1' },
];

const VERSION_OPTIONS = [
  { label: 'Safe v1.4.1 (EIP-712 with chainId)', value: '1.4.1' },
  { label: 'Safe v1.3.0 (EIP-712 with chainId)', value: '1.3.0' },
  { label: 'Safe v1.1.1 (Legacy EIP-712 without chainId)', value: '1.1.1' },
];

const PROPOSAL_ATTACHED_FLAG = {
  title: 'Proposal attached',
  description: 'Open 1. Sign-off Checklist and select Review request to see the proposal and earlier decisions.',
};

function showSaveFlag(message: { title: string; description: string }) {
  try {
    showFlag({
      ...message,
      id: `safe-signoff-${globalThis.crypto.randomUUID()}`,
      type: 'success',
      isAutoDismiss: true,
    });
  } catch {
    // The in-panel success banner still confirms the save if Jira cannot show a flag.
  }
}

const IssuePanelApp: React.FC = () => {
  const productContext = useProductContext();
  const issueKey = (productContext?.extension as { issue?: { key?: string } } | undefined)?.issue?.key;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [bundle, setBundle] = useState<IssuePanelResponse | null>(null);
  const [presets, setPresets] = useState<SafeTransactionPreset[]>([]);

  const runId = useRef(0);
  const startingCrossCheck = useRef(false);
  const [crossCheck, setCrossCheck] = useState<CrossCheckRun | null>(null);
  const [postingAiReport, setPostingAiReport] = useState(false);
  const [showRequestReview, setShowRequestReview] = useState(false);

  // Signer attestation state
  const [hwVerified, setHwVerified] = useState(false);
  const [approvalNote, setApprovalNote] = useState('');

  // Transaction input form state
  const [rawOrUrlInput, setRawOrUrlInput] = useState('');
  const [safeAddress, setSafeAddress] = useState('0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1');
  const [chainId, setChainId] = useState('1');
  const [toAddress, setToAddress] = useState('');
  const [txValue, setTxValue] = useState('0');
  const [txData, setTxData] = useState('0x');
  const [txOperation, setTxOperation] = useState('0');
  const [txNonce, setTxNonce] = useState('42');
  const [expectedNonce, setExpectedNonce] = useState('42');
  const [safeVersion, setSafeVersion] = useState('1.4.1');

  const loadPanelData = useCallback(async () => {
    if (!issueKey) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [stateRes, presetList] = await Promise.all([
        callResolver<IssuePanelResponse>('getIssueState', { issueKey }),
        callResolver<SafeTransactionPreset[]>('getPresets'),
      ]);
      setHwVerified(false);
      setBundle(stateRes);
      setPresets(presetList ?? []);
      if (stateRes.state.analysis) {
        const tx = stateRes.state.analysis.transaction;
        setSafeAddress(tx.safeAddress);
        setChainId(String(tx.chainId));
        setToAddress(tx.to);
        setTxValue(tx.value);
        setTxData(tx.data);
        setTxOperation(String(tx.operation));
        setTxNonce(String(tx.nonce));
        setSafeVersion(tx.safeVersion);
        if (tx.expectedCurrentNonce !== undefined) {
          setExpectedNonce(String(tx.expectedCurrentNonce));
        }
      }
      return stateRes;
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [issueKey]);

  useEffect(() => {
    void loadPanelData();
  }, [loadPanelData]);

  const handleLoadPreset = async (preset: SafeTransactionPreset) => {
    if (!issueKey) return;
    setSubmitting(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await callResolver<IssuePanelResponse>('analyzeAndAttachTransaction', {
        issueKey,
        ...preset.input,
      });
      setBundle(res);
      setHwVerified(false);
      setStatusBanner(`Loaded and decoded preset: "${preset.title}"`);
      showSaveFlag(PROPOSAL_ATTACHED_FLAG);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachRawOrUrl = async () => {
    if (!issueKey || !rawOrUrlInput.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await callResolver<IssuePanelResponse>('analyzeAndAttachTransaction', {
        issueKey,
        transactionInput: rawOrUrlInput.trim(),
        chainId: Number(chainId),
        safeVersion,
        expectedCurrentNonce: expectedNonce !== '' ? Number(expectedNonce) : undefined,
      });
      setBundle(res);
      setHwVerified(false);
      setStatusBanner('Decoded Safe transaction and updated ticket risk assessment.');
      showSaveFlag(PROPOSAL_ATTACHED_FLAG);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachStructured = async () => {
    if (!issueKey) return;
    setSubmitting(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await callResolver<IssuePanelResponse>('analyzeAndAttachTransaction', {
        issueKey,
        safeAddress,
        chainId: Number(chainId),
        to: toAddress,
        value: txValue,
        data: txData,
        operation: Number(txOperation),
        nonce: Number(txNonce),
        safeVersion,
        expectedCurrentNonce: expectedNonce !== '' ? Number(expectedNonce) : undefined,
      });
      setBundle(res);
      setHwVerified(false);
      setStatusBanner('Decoded structured Safe parameters and updated ticket risk assessment.');
      showSaveFlag(PROPOSAL_ATTACHED_FLAG);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignoffDecision = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!issueKey || !bundle?.state.analysis) return;
    setSubmitting(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await callResolver<IssuePanelResponse>('recordApprovalDecision', {
        issueKey,
        decision,
        attestedSafeTxHash: bundle.state.analysis.hashes.safeTxHash,
        hardwareWalletVerified: decision === 'APPROVED' ? hwVerified : false,
        note: approvalNote,
      });
      setBundle(res);
      setApprovalNote('');
      setStatusBanner(
        decision === 'APPROVED'
          ? `Recorded cryptographic sign-off for ${res.state.analysis?.hashes.safeTxHash.slice(0, 14)}...`
          : 'Recorded rejection in audit trail.',
      );
      showSaveFlag(
        decision === 'APPROVED'
          ? { title: 'Approval recorded', description: 'Select Review request, then open 2. Audit Trail to see which proposal you approved.' }
          : { title: 'Rejection recorded', description: 'Select Review request, then open 2. Audit Trail to see which proposal you rejected.' },
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostStructuredComment = async () => {
    if (!issueKey) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await callResolver('postReviewToJira', { issueKey });
      setStatusBanner('Posted structured EIP-712 & policy review comment to Jira activity stream.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenRovoAgent = async () => {
    if (!issueKey) return;
    try {
      const enabled = await rovo.isEnabled();
      if (!enabled) {
        setErrorMsg(
          'Rovo Chat is not enabled on this site. You can still post the deterministic structured review directly using "Post Review Comment".',
        );
        return;
      }
      await rovo.open({
        type: 'forge',
        agentKey: 'safe-signoff-reviewer',
        agentName: 'Safe Sign-off Reviewer',
        prompt: `Evaluate treasury approval ticket ${issueKey}, explain all decoded Safe operations and risk flags in plain English, check policy compliance, and post a structured review comment to ${issueKey}.`,
      });
    } catch (err) {
      setErrorMsg(`Unable to open Rovo chat: ${(err as Error).message}`);
    }
  };

  const analysis = bundle?.state.analysis ?? null;
  const policy = bundle?.policy;
  const auditIntegrity = bundle?.auditIntegrity;
  const aiBinding = bundle?.aiBinding;
  const serverSaysOutdated = Object.values(crossCheck?.responses ?? {}).some(({ status }) => status === 'outdated');
  const crossCheckStale = Boolean(crossCheck && (
    crossCheck.issueKey !== issueKey || !aiBinding || !sameReviewBinding(crossCheck.binding, aiBinding) || serverSaysOutdated
  ));
  const crossCheckRunning = Boolean(crossCheck && !crossCheckStale &&
    Object.keys(crossCheck.responses).length < AI_REVIEWERS.length);
  const reviewedBinding = crossCheck?.binding;
  useEffect(() => {
    if (!issueKey || !reviewedBinding) return;
    let active = true;
    const subscription = events.on('JIRA_ISSUE_CHANGED', async (event?: { changes?: { changeType: string }[] }) => {
      if (!active || !event?.changes?.some(({ changeType }) => changeType === 'updated')) return;
      try {
        const latest = await callResolver<IssuePanelResponse>('getIssueState', { issueKey });
        if (!active) return;
        if (!latest.aiBinding || !sameReviewBinding(latest.aiBinding, reviewedBinding)) {
          setHwVerified(false);
          setBundle((current) => current?.issueKey === issueKey ? latest : current);
        }
      } catch {
        // The explicit refresh control remains available.
      }
    });
    return () => {
      active = false;
      void subscription.then((listener) => listener.unsubscribe()).catch(() => {});
    };
  }, [issueKey, reviewedBinding]);
  const answers: Partial<Record<AiReviewerKey, PolicyDecision>> = {};
  const cards: Card[] = AI_REVIEWERS.map((reviewer) => {
    const result = crossCheckStale ? undefined : crossCheck?.responses[reviewer.key];
    if (!result) return { ...reviewer, status: crossCheckRunning ? 'running' : 'idle' };
    if (result.status !== 'done' || !aiBinding || !sameReviewBinding(result.binding, aiBinding) || !analysis) {
      return { ...reviewer, status: 'error' };
    }
    const { review, answeredAt } = result;
    answers[reviewer.key] = review.verdict;
    return {
      ...reviewer,
      ...review,
      answeredAt,
      status: 'done',
      agrees: reviewerVerdict(review.verdict, analysis.policyDecision) === 'AGREE',
    };
  });
  const consensus = crossCheck && !crossCheckStale && analysis
    ? reviewConsensus(analysis.policyDecision, answers)
    : { tone: 'none' as const, text: '', dissent: undefined, participation: undefined };
  const aiConfigured = Boolean(bundle?.aiConfigured);

  const runCrossCheck = async () => {
    if (!issueKey || !aiBinding || !aiConfigured || crossCheckRunning || startingCrossCheck.current) return;
    startingCrossCheck.current = true;
    const id = ++runId.current;
    try {
      const binding = serverSaysOutdated ? (await loadPanelData())?.aiBinding : aiBinding;
      if (!binding) return;
      setCrossCheck({ id, issueKey, binding, responses: {} });
      await Promise.all(AI_REVIEWERS.map(async ({ key }) => {
        let result: AiReviewResponse;
        try {
          result = await callResolver<AiReviewResponse>('runAiCrossCheck', { model: key, binding });
        } catch {
          result = { status: 'unavailable' };
        }
        if (result.status === 'not_configured') {
          setBundle((current) => current?.issueKey === issueKey ? { ...current, aiConfigured: false } : current);
        }
        setCrossCheck((current) => current?.id === id
          ? { ...current, responses: { ...current.responses, [key]: result } }
          : current);
      }));
    } finally {
      startingCrossCheck.current = false;
    }
  };

  const postCrossCheckReport = async () => {
    const completed = AI_REVIEWERS.filter(({ key }) => answers[key]).map(({ key }) => key);
    if (!aiBinding || crossCheckStale || crossCheckRunning || completed.length === 0 || postingAiReport) {
      throw new Error('Run the cross-check for the current proposal before posting.');
    }
    setPostingAiReport(true);
    try {
      await callResolver('postAiCrossCheckReport', { binding: aiBinding, completed });
      showSaveFlag({ title: 'AI audit report added', description: 'Open the issue’s comments to read the report.' });
    } finally {
      setPostingAiReport(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.150" alignBlock="center">
        <Spinner size="medium" />
        <Text>Loading AI Web3 Safe Sign-off decoder and policy state...</Text>
      </Inline>
    );
  }

  const approvals = bundle?.state.approvals ?? [];
  const approvalCountLabel = `${auditIntegrity?.validCountForActiveHash ?? 0} / ${policy?.requiredJiraApprovals ?? 2} approvals recorded`;
  const hasUntrustedDelegateCall = analysis?.riskFlags.some(({ code }) => code === 'UNTRUSTED_DELEGATECALL');
  const hasZeroTransfer = analysis?.flattenedCalls.some(({ operation, tokenDetail }) => operation === 0 &&
    tokenDetail?.isKnownToken && tokenDetail.rawAmount === '0' &&
    (tokenDetail.action === 'transfer' || tokenDetail.action === 'transferFrom'));

  const auditHead = {
    cells: [
      { key: 'signer', content: 'Approver' },
      { key: 'decision', content: 'Decision' },
      { key: 'hash', content: 'Attested safeTxHash' },
      { key: 'hw', content: 'HW Screen Checked' },
      { key: 'time', content: 'Timestamp & Digest' },
    ],
  };

  const auditRows = approvals.map((rec) => {
    const matchesActive =
      analysis && rec.attestedSafeTxHash.toLowerCase() === analysis.hashes.safeTxHash.toLowerCase();
    return {
      key: rec.id,
      cells: [
        {
          key: 'signer',
          content: (
            <Stack space="space.050">
              <Text weight="bold">{rec.displayName}</Text>
              {rec.note ? <Text>{`"${rec.note}"`}</Text> : null}
            </Stack>
          ),
        },
        {
          key: 'decision',
          content: (
            <Lozenge appearance={rec.decision === 'APPROVED' ? 'success' : 'danger'}>
              {rec.decision}
            </Lozenge>
          ),
        },
        {
          key: 'hash',
          content: (
            <Stack space="space.050">
              <Code>{`${rec.attestedSafeTxHash.slice(0, 14)}...${rec.attestedSafeTxHash.slice(-8)}`}</Code>
              <Lozenge appearance={matchesActive ? 'success' : 'warning'}>
                {matchesActive ? 'MATCHES ACTIVE TX' : 'STALE TX HASH'}
              </Lozenge>
            </Stack>
          ),
        },
        {
          key: 'hw',
          content: (
            <Lozenge appearance={rec.hardwareWalletVerified ? 'information' : 'neutral'}>
              {rec.hardwareWalletVerified ? 'REVIEWER CONFIRMED' : 'NO'}
            </Lozenge>
          ),
        },
        {
          key: 'time',
          content: (
            <Stack space="space.050">
              <Text>{rec.timestamp.replace('T', ' ').slice(0, 19)} UTC</Text>
              <Code>{`chain:${rec.recordDigest.slice(0, 10)}...`}</Code>
            </Stack>
          ),
        },
      ],
    };
  });

  return (
    <Stack space="space.200">
      {errorMsg ? (
        <SectionMessage appearance="error" title="Safe Sign-off Action Failed">
          <Text>{errorMsg}</Text>
        </SectionMessage>
      ) : null}

      {statusBanner ? (
        <SectionMessage appearance="information" title="Updated">
          <Text>{statusBanner}</Text>
        </SectionMessage>
      ) : null}

      <Tabs id="safe-signoff-tabs">
        <TabList>
          <Tab>1. Sign-off Checklist</Tab>
          <Tab>2. Attach / Load Transaction</Tab>
        </TabList>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            {!analysis ? (
              <EmptyState
                header="No Safe Multisig Transaction Attached Yet"
                description="Switch to the '2. Attach / Load Transaction' tab to paste a Safe transaction, Safe Transaction Service URL, or load a verifiable real-world preset (including the Feb 2025 Bybit delegatecall exploit vector)."
              />
            ) : (
              <Stack space="space.200">
                <SectionMessage
                  appearance={analysis.policyDecision === 'BLOCK' ? 'error' : analysis.policyDecision === 'PASS' ? 'success' : 'warning'}
                  title={analysis.policyDecision === 'BLOCK'
                    ? 'Approval blocked'
                    : analysis.policyDecision === 'PASS' ? 'Policy check passed' : 'Approval needs a closer look'}
                >
                  <Stack space="space.050">
                    {analysis.policyDecision === 'BLOCK' && hasZeroTransfer && <Text>Zero units</Text>}
                    {analysis.policyDecision === 'BLOCK' && hasUntrustedDelegateCall && <Text>Untrusted delegate call</Text>}
                    <Text>{approvalCountLabel}</Text>
                  </Stack>
                </SectionMessage>
                <Inline>
                  <Button appearance={showRequestReview ? 'subtle' : 'primary'} onClick={() => setShowRequestReview((open) => !open)}>
                    {showRequestReview ? 'Hide request review' : 'Review request'}
                  </Button>
                </Inline>

                <CrossCheckView
                  configured={aiConfigured}
                  stale={crossCheckStale}
                  running={crossCheckRunning}
                  onRun={runCrossCheck}
                  cards={cards}
                  consensus={consensus}
                  report={{
                    summary: aiTransactionSummary(analysis),
                    safeTxHash: analysis.hashes.safeTxHash,
                    policyVerdict: analysis.policyDecision,
                    approvals: aiApprovalStatus(auditIntegrity?.validCountForActiveHash ?? 0,
                      policy?.requiredJiraApprovals ?? 2, auditIntegrity?.rejectionsForActiveHash ?? 0),
                  }}
                  onPostReport={postCrossCheckReport}
                  posting={postingAiReport}
                />

                {showRequestReview && (
                  <Tabs id="safe-signoff-request-review">
                    <TabList>
                      <Tab>Proposal & decision</Tab>
                      <Tab>{`2. Audit Trail (${approvals.length})`}</Tab>
                    </TabList>
                    <TabPanel>
                      <Box paddingBlockStart="space.150">
                        <Stack space="space.200">
                          <VerdictBanner
                            analysis={analysis}
                            policyName={policy?.policyName ?? 'Treasury Policy'}
                            validApprovals={auditIntegrity?.validCountForActiveHash ?? 0}
                            requiredApprovals={policy?.requiredJiraApprovals ?? 2}
                          />

                          <Inline space="space.100">
                            <Button appearance="primary" onClick={handleOpenRovoAgent} isDisabled={submitting}>
                              Ask Safe Sign-off Reviewer (Rovo AI)
                            </Button>
                            <Button appearance="default" onClick={handlePostStructuredComment} isDisabled={submitting}>
                              Post Structured Review Comment
                            </Button>
                            <Button appearance="subtle" onClick={loadPanelData} isDisabled={submitting}>
                              Refresh Policy & State
                            </Button>
                          </Inline>

                          <HardwareHashCard analysis={analysis} />

                          <DecodedCallsTable calls={analysis.flattenedCalls} />

                          <RiskFlagsList flags={analysis.riskFlags} />

                          <Box>
                            <Stack space="space.150">
                              <Heading size="small">Approver Hardware-Wallet Sign-off Attestation</Heading>
                              <Checkbox
                                name="hw-verified-checkbox"
                                isChecked={hwVerified}
                                onChange={(e) => setHwVerified(Boolean(e.target.checked))}
                                label={`I physically compared safeTxHash (${analysis.hashes.safeTxHash.slice(0, 12)}...${analysis.hashes.safeTxHash.slice(-8)}) and Domain/Message hashes on my hardware wallet screen.`}
                              />
                              <Box>
                                <Label labelFor="signoff-note-input">Optional Signer Verification Note</Label>
                                <Textfield
                                  id="signoff-note-input"
                                  placeholder="e.g., Verified on Ledger Flex — matches invoice #INV-2026-884"
                                  value={approvalNote}
                                  onChange={(e) => setApprovalNote(e.target.value)}
                                />
                              </Box>
                              {consensus.dissent && (
                                <SectionMessage appearance="warning" title="AI reviewers disagree. A person must look closer.">
                                  <Text>{consensus.dissent} differed from the policy check.</Text>
                                  {consensus.participation && <Text>{consensus.participation}</Text>}
                                </SectionMessage>
                              )}
                              <ButtonGroup>
                                <Button
                                  appearance="primary"
                                  isDisabled={submitting || !hwVerified || analysis.policyDecision === 'BLOCK' || !auditIntegrity?.chainIntact}
                                  onClick={() => handleSignoffDecision('APPROVED')}
                                >
                                  Approve & Bind to Hash
                                </Button>
                                <Button
                                  appearance="danger"
                                  isDisabled={submitting}
                                  onClick={() => handleSignoffDecision('REJECTED')}
                                >
                                  Reject Transaction
                                </Button>
                              </ButtonGroup>
                            </Stack>
                          </Box>
                        </Stack>
                      </Box>
                    </TabPanel>
                    <TabPanel>
                      <Box paddingBlockStart="space.150">
                        <Stack space="space.150">
                          <SectionMessage
                            appearance={auditIntegrity?.chainIntact !== false ? 'success' : 'error'}
                            title={
                              auditIntegrity?.chainIntact !== false
                                ? 'Tamper-Evident Keccak-256 Approval Chain Verified'
                                : 'ALERT: Audit Chain Digest Verification Failed'
                            }
                          >
                            <Text>
                              Every sign-off record commits to the signer Jira accountId, exact EIP-712 safeTxHash, Domain Hash,
                              Message Hash, timestamp, and previous record digest. If the transaction on this ticket is edited,
                              prior approvals automatically become STALE TX HASH and do not count toward quorum.
                            </Text>
                          </SectionMessage>
                          <DynamicTable
                            head={auditHead}
                            rows={auditRows}
                            emptyView={<Text>No signer approvals or rejections recorded for this ticket yet.</Text>}
                          />
                        </Stack>
                      </Box>
                    </TabPanel>
                  </Tabs>
                )}
              </Stack>
            )}
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            <Stack space="space.250">
              <Box>
                <Stack space="space.100">
                  <Heading size="small">Quick-Load Verifiable Test & Demo Vectors (100% Offline)</Heading>
                  <Text>
                    Select any scenario below to populate and deterministically decode real-world treasury & exploit
                    transactions immediately:
                  </Text>
                  <Stack space="space.100">
                    {presets.map((preset) => (
                      <Box key={preset.id}>
                        <Inline space="space.150" alignBlock="center">
                          <Button
                            appearance="default"
                            isDisabled={submitting}
                            onClick={() => handleLoadPreset(preset)}
                          >
                            Load Scenario
                          </Button>
                          <Stack space="space.050">
                            <Text weight="bold">{preset.title}</Text>
                            <Text>{preset.description}</Text>
                          </Stack>
                        </Inline>
                      </Box>
                    ))}
                  </Stack>
                </Stack>
              </Box>

              <Box>
                <Stack space="space.100">
                  <Heading size="small">Option A: Paste Safe JSON or Safe Transaction Service URL</Heading>
                  <Label labelFor="raw-or-url-textarea">
                    Safe Transaction JSON (Safe CLI / EIP-712 / API) or Allowlisted URL (app.safe.global / api.safe.global)
                  </Label>
                  <TextArea
                    id="raw-or-url-textarea"
                    placeholder='Paste {"safe":"0x...","to":"0x...","value":"0","data":"0x...","operation":0,"nonce":42} or https://app.safe.global/transactions/tx?safe=eth:0x...&id=multisig_0x..._0x...'
                    value={rawOrUrlInput}
                    onChange={(e) => setRawOrUrlInput(e.target.value)}
                  />
                  <Button
                    appearance="primary"
                    isDisabled={submitting || !rawOrUrlInput.trim()}
                    onClick={handleAttachRawOrUrl}
                  >
                    Decode & Attach JSON / URL
                  </Button>
                </Stack>
              </Box>

              <Box>
                <Stack space="space.100">
                  <Heading size="small">Option B: Enter Structured Safe Transaction Parameters</Heading>
                  <Label labelFor="safe-addr-field">Safe Multisig Address</Label>
                  <Textfield
                    id="safe-addr-field"
                    value={safeAddress}
                    onChange={(e) => setSafeAddress(e.target.value)}
                  />

                  <Label labelFor="chain-select">Chain</Label>
                  <Select
                    inputId="chain-select"
                    options={CHAIN_OPTIONS}
                    value={CHAIN_OPTIONS.find((o) => o.value === chainId)}
                    onChange={(opt) => {
                      if (opt && 'value' in opt) setChainId(String(opt.value));
                    }}
                  />

                  <Label labelFor="safe-ver-select">Safe Contract Version (EIP-712 Domain)</Label>
                  <Select
                    inputId="safe-ver-select"
                    options={VERSION_OPTIONS}
                    value={VERSION_OPTIONS.find((o) => o.value === safeVersion)}
                    onChange={(opt) => {
                      if (opt && 'value' in opt) setSafeVersion(String(opt.value));
                    }}
                  />

                  <Label labelFor="to-addr-field">Target Contract / Recipient Address (to)</Label>
                  <Textfield
                    id="to-addr-field"
                    placeholder="0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
                    value={toAddress}
                    onChange={(e) => setToAddress(e.target.value)}
                  />

                  <Label labelFor="value-wei-field">Native Value (in wei)</Label>
                  <Textfield
                    id="value-wei-field"
                    value={txValue}
                    onChange={(e) => setTxValue(e.target.value)}
                  />

                  <Label labelFor="operation-select">Operation Type</Label>
                  <Select
                    inputId="operation-select"
                    options={OPERATION_OPTIONS}
                    value={OPERATION_OPTIONS.find((o) => o.value === txOperation)}
                    onChange={(opt) => {
                      if (opt && 'value' in opt) setTxOperation(String(opt.value));
                    }}
                  />

                  <Inline space="space.200">
                    <Box>
                      <Label labelFor="nonce-field">Transaction Nonce</Label>
                      <Textfield
                        id="nonce-field"
                        value={txNonce}
                        onChange={(e) => setTxNonce(e.target.value)}
                      />
                    </Box>
                    <Box>
                      <Label labelFor="expected-nonce-field">Current On-Chain Safe Nonce (Optional)</Label>
                      <Textfield
                        id="expected-nonce-field"
                        value={expectedNonce}
                        onChange={(e) => setExpectedNonce(e.target.value)}
                      />
                    </Box>
                  </Inline>

                  <Label labelFor="calldata-textarea">Hex Calldata (data)</Label>
                  <TextArea
                    id="calldata-textarea"
                    value={txData}
                    onChange={(e) => setTxData(e.target.value)}
                  />

                  <Button
                    appearance="primary"
                    isDisabled={submitting || !safeAddress.trim() || !toAddress.trim()}
                    onClick={handleAttachStructured}
                  >
                    Decode & Attach Structured Transaction
                  </Button>
                </Stack>
              </Box>
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>,
);
