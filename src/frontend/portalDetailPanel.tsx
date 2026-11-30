import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  EmptyState,
  Inline,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import type { IssueSignoffState, TreasuryPolicy } from '../core/types';
import { callResolver, DecodedCallsTable, HardwareHashCard, RiskFlagsList, VerdictBanner } from './shared';

interface PortalDetailResponse {
  issueKey: string;
  state: IssueSignoffState;
  policy: TreasuryPolicy;
  auditIntegrity: {
    chainIntact: boolean;
    validCountForActiveHash: number;
  };
}

const PortalDetailPanelApp: React.FC = () => {
  const productContext = useProductContext();
  const requestKey = (productContext?.extension as { request?: { key?: string } } | undefined)?.request?.key;
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PortalDetailResponse | null>(null);

  useEffect(() => {
    if (!requestKey) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setUnavailable(false);
    setData(null);
    callResolver<PortalDetailResponse>('getPortalSummary', { issueKey: requestKey })
      .then((res) => { if (active) setData(res); })
      .catch(() => { if (active) setUnavailable(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [requestKey]);

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading Treasury Transaction Verification Status...</Text>
      </Inline>
    );
  }

  if (unavailable) {
    return <EmptyState header="Review unavailable" description="Ask a service agent to check access and the transaction attached to this request." />;
  }

  const analysis = data?.state.analysis;
  if (!analysis) {
    return (
      <EmptyState
        header="Pending Safe Transaction Decoding"
        description="A treasury agent or Safe Sign-off Reviewer will decode and verify the Safe multisig transaction attached to this request."
      />
    );
  }

  return (
    <Stack space="space.200">
      <VerdictBanner
        analysis={analysis}
        policyName={data?.policy.policyName ?? 'Treasury Policy'}
        validApprovals={data?.auditIntegrity.validCountForActiveHash ?? 0}
        requiredApprovals={data?.policy.requiredJiraApprovals ?? 2}
      />
      <HardwareHashCard analysis={analysis} />
      <DecodedCallsTable calls={analysis.flattenedCalls} />
      <RiskFlagsList flags={analysis.riskFlags} />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <PortalDetailPanelApp />
  </React.StrictMode>,
);
