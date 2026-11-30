import React from 'react';
import ForgeReconciler, { Lozenge, Text, useProductContext } from '@forge/react';

const RiskFieldViewApp: React.FC = () => {
  const context = useProductContext();
  const fieldValue = (context?.extension as { fieldValue?: unknown } | undefined)?.fieldValue;

  if (!fieldValue || typeof fieldValue !== 'string') {
    return <Text>Unassessed</Text>;
  }

  const upper = fieldValue.toUpperCase();
  const appearance = upper.includes('BLOCK')
    ? 'danger'
    : upper.includes('ESCALATE')
      ? 'warning'
      : 'success';

  return <Lozenge appearance={appearance}>{fieldValue}</Lozenge>;
};

ForgeReconciler.render(
  <React.StrictMode>
    <RiskFieldViewApp />
  </React.StrictMode>,
);
