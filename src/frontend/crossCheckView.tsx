import React, { useEffect, useState } from 'react';
import {
  Box, type BoxProps, Button, Code, Heading, Inline, Lozenge, Modal, ModalBody, ModalFooter,
  ModalHeader, ModalTitle, ModalTransition, Spinner, Stack, Text, xcss,
} from '@forge/react';
import { AI_DISAGREEMENT_TEXT, AI_LIMITS_TEXT } from '../core/aiCrossCheck';

export interface Card {
  key: string;
  name: string;
  modelId: string;
  status: 'idle' | 'running' | 'done' | 'error';
  verdict?: 'PASS' | 'ESCALATE' | 'BLOCK';
  agrees?: boolean;
  sentence?: string;
  risk?: string;
  checks?: { label: string; result: 'ok' | 'problem' | 'unclear'; note: string }[];
  answeredAt?: string;
}

export interface CrossCheckViewProps {
  configured: boolean;
  stale: boolean;
  running: boolean;
  runIsPrimary: boolean;
  onRun: () => void;
  cards: Card[];
  consensus: { tone: 'agree' | 'disagree' | 'incomplete' | 'none'; text: string };
  report: { summary: string; safeTxHash: string; policyVerdict: string; approvals: string };
  onPostReport: () => Promise<void>;
  posting: boolean;
}

const disclosure = 'Sends decoded transaction data to three AI providers through OpenRouter. No names or comments are sent.';
const rule = 'Agreement requires three valid answers matching the treasury policy verdict.';
const panel = xcss({ borderRadius: 'radius.large' });
const cardStyle = xcss({
  flexGrow: 1, width: '0', minWidth: '150px', borderRadius: 'radius.medium',
  borderStyle: 'solid', borderWidth: 'border.width', borderColor: 'color.border',
});
const modelNames: Record<string, string> = {
  'deepseek/deepseek-v4-pro': 'DeepSeek V4 Pro',
  'anthropic/claude-fable-5.2': 'Claude Fable 5.2',
  'openai/gpt-6.3-astra': 'GPT Astra 6.3',
};
const verdictColor = { PASS: 'success', ESCALATE: 'warning', BLOCK: 'danger' } as const;
const checkColor = { ok: 'success', problem: 'warning', unclear: 'warning' } as const;

function answer({ configured, stale, running, cards, report, consensus }: CrossCheckViewProps): {
  title: string; detail?: string; color: BoxProps['backgroundColor'];
} {
  const replies = cards.filter(card => card.status === 'done' && card.verdict);
  const count = `${replies.length} / 3 answered`;
  const blocked = report.policyVerdict === 'BLOCK';
  const color = blocked ? 'color.background.danger' : 'color.background.warning';
  const disagreement = consensus.tone === 'disagree' ? AI_DISAGREEMENT_TEXT : undefined;
  if (!configured) {
    return { title: '3-AI cross-check is not configured on this installation', color };
  }
  if (stale) {
    return { title: 'Cross-check out of date', detail: 'The proposal or policy changed. Run the cross-check again.', color };
  }
  if (running) {
    return {
      title: count,
      detail: disagreement,
      color: disagreement || blocked ? color : 'color.background.information',
    };
  }
  if (cards.every(card => card.status === 'idle')) {
    return { title: 'Compare three AI reviews', color: 'color.background.discovery' };
  }
  if (replies.length !== 3) {
    return { title: count, detail: disagreement ?? 'Review is incomplete.', color };
  }
  if (disagreement) {
    return { title: disagreement, color };
  }
  if (consensus.tone === 'agree') {
    const appearance = report.policyVerdict === 'PASS' ? 'color.background.success' : color;
    return { title: consensus.text, color: appearance };
  }
  return { title: count, detail: 'Review is incomplete.', color };
}

function guidance({ stale, running, report, consensus }: CrossCheckViewProps): string {
  if (!stale && !running && consensus.tone === 'agree') {
    if (report.policyVerdict === 'PASS') return 'PASS means it matches the policy. A person decides.';
    if (report.policyVerdict === 'BLOCK') return 'Stop and review the risks before signing. A person decides.';
  }
  return 'A person decides.';
}

function Verdict({ card }: { card: Card }) {
  if (card.status === 'running') return (
    <Inline alignBlock="center" space="space.075"><Spinner size="small" /><Text>Checking…</Text></Inline>
  );
  if (card.status === 'idle') return <Lozenge>Not run</Lozenge>;
  if (card.status === 'error' || !card.verdict) return <Lozenge appearance="warning">No answer</Lozenge>;
  return <Lozenge appearance={card.agrees === false && card.verdict === 'PASS' ? 'warning' : verdictColor[card.verdict]} isBold>{card.verdict}</Lozenge>;
}

function Review({ card, details, compact = false }: { card: Card; details: boolean; compact?: boolean }) {
  const [showChecks, setShowChecks] = useState(false);
  const answered = card.answeredAt && new Date(card.answeredAt);
  const expanded = details && (!compact || showChecks);
  return (
    <Stack space="space.075">
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size={details ? 'small' : 'xsmall'}>{modelNames[card.modelId] ?? card.name}</Heading>
          <Verdict card={card} />
        </Inline>
        {compact && card.status === 'done' && (
          <Button appearance="subtle" spacing="compact" iconBefore={showChecks ? 'chevron-down' : 'chevron-right'}
            onClick={() => setShowChecks(open => !open)}>
            {showChecks ? 'Hide checks' : 'Show checks'}
          </Button>
        )}
      </Inline>
      {details && card.status === 'done' && card.agrees === false && <Text weight="bold" color="color.text.warning">Differs from policy</Text>}
      {details && card.status === 'done' && card.risk && <Text weight="bold">{card.risk}</Text>}
      {details && card.sentence && <Text>{card.sentence}</Text>}
      {expanded && <Text size="small" color="color.text.subtle">{card.modelId}</Text>}
      {expanded && card.checks?.slice(0, 4).map((check, i) => (
        <Inline key={i} space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={checkColor[check.result]}>{check.result}</Lozenge>
          <Text weight="bold">{check.label}</Text>
          <Text>{check.note}</Text>
        </Inline>
      ))}
      {expanded && answered && (
        <Text size="small" color="color.text.subtle">
          Answered {Number.isFinite(answered.getTime()) ? answered.toUTCString() : card.answeredAt}
        </Text>
      )}
    </Stack>
  );
}

export default function CrossCheckView(props: CrossCheckViewProps) {
  const { configured, stale, running, onRun, cards, consensus, report, posting, onPostReport } = props;
  const [view, setView] = useState<'report' | Card | null>(null);
  const [postError, setPostError] = useState(false);
  useEffect(() => {
    if (stale) {
      setView(null);
      setPostError(false);
    }
  }, [stale]);
  const banner = answer(props);
  const hasReport = !stale && !running && cards.some(c => c.status === 'done' || c.status === 'error');
  const canPost = hasReport && !posting && Boolean(report.safeTxHash) && cards.some(c => c.status === 'done');
  const close = () => { setView(null); setPostError(false); };
  const post = async () => {
    if (!canPost) return;
    setPostError(false);
    try {
      await onPostReport();
      close();
    } catch {
      setPostError(true);
    }
  };

  return (
    <Stack space="space.150" grow="fill">
      <Inline alignBlock="center" spread="space-between" space="space.100" shouldWrap>
        <Heading size="medium">Step 2 of 3 · Check</Heading>
        <Button appearance={props.runIsPrimary ? 'primary' : 'default'} isDisabled={!configured || running || posting} onClick={onRun}>Run 3-AI cross-check</Button>
      </Inline>
      <Box padding="space.200" backgroundColor={banner.color} xcss={panel} role="status">
        <Inline alignBlock="center" spread="space-between" space="space.150" shouldWrap>
          <Stack space="space.050">
            <Heading size="xlarge">{banner.title}</Heading>
            {banner.detail && <Text weight="medium">{banner.detail}</Text>}
            <Text size="small">{guidance(props)}</Text>
          </Stack>
          <Button isDisabled={!hasReport} onClick={() => setView('report')}>View audit report</Button>
        </Inline>
      </Box>
      <Inline space="space.100" alignBlock="stretch" shouldWrap>
        {cards.map(card => (
          <Box key={card.key} padding="space.150" xcss={cardStyle}>
            <Stack space="space.150">
              <Review card={stale ? { key: card.key, name: card.name, modelId: card.modelId, status: 'idle' } : card} details={false} />
              <Button isDisabled={stale || card.status !== 'done'} onClick={() => setView(card)}>View details</Button>
            </Stack>
          </Box>
        ))}
      </Inline>
      <Text size="small" color="color.text.subtle">{disclosure}</Text>
      <ModalTransition>
        {view && !stale && (
          <Modal width={view === 'report' ? 'large' : 'medium'} onClose={close}>
            <ModalHeader><ModalTitle>{view === 'report' ? '3-AI audit report' : 'Review details'}</ModalTitle></ModalHeader>
            <ModalBody>
              {view === 'report' ? (
                <Stack space="space.200">
                  <Stack space="space.075">
                    <Heading size="small">{report.summary}</Heading>
                    <Text>safeTxHash</Text>
                    <Box xcss={xcss({ overflowX: 'auto' })}><Code>{report.safeTxHash}</Code></Box>
                    <Text weight="bold">Treasury policy · {report.policyVerdict}</Text>
                  </Stack>
                  {cards.map(card => (
                    <Box key={card.key} padding="space.150" backgroundColor="color.background.neutral" xcss={panel}>
                      <Review card={card} details compact />
                    </Box>
                  ))}
                  <Stack space="space.075">
                    <Heading size="small">{consensus.text || banner.title}</Heading>
                    <Text>{consensus.tone === 'agree' ? '3 of 3 AI reviewers agree with the policy check.' : rule}</Text>
                    <Text weight="bold">Human decision · {report.approvals}</Text>
                    <Text size="small">{disclosure}</Text>
                    <Text size="small">{AI_LIMITS_TEXT}</Text>
                  </Stack>
                  {postError && <Text color="color.text.warning">Could not confirm the comment. Check the ticket before trying again.</Text>}
                </Stack>
              ) : (
                <Stack space="space.200">
                  <Review card={cards.find(c => c.key === view.key) ?? view} details />
                  <Text size="small">{disclosure}</Text>
                  <Text size="small">{AI_LIMITS_TEXT}</Text>
                </Stack>
              )}
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={close}>Close</Button>
              {view === 'report' && (
                <Button appearance="primary" isDisabled={!canPost} onClick={post}>
                  {posting ? 'Adding report…' : 'Add report to ticket'}
                </Button>
              )}
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
}
