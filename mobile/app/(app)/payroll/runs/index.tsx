import { useState } from 'react';
import { useRouter } from 'expo-router';
import { payrollApi } from '@/api/payroll';
import { RUN_TONE, periodName } from '@/components/payroll/shared';
import { Badge, Button, CanAccess, Card, KeyValue, ListScreen, Row, Segmented, Txt, toNumber } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { PayrollRun } from '@/types';

export default function PayrollRuns() {
  const router = useRouter();
  const [status, setStatus] = useState('');
  return (
    <ListScreen<PayrollRun> title="Payroll" queryKey="payroll-runs" fetch={payrollApi.list} searchable={false} emptyText="No payroll yet" params={status ? { status } : {}}
      header={<>
        <Segmented value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'draft', label: 'Draft' }, { value: 'approved', label: 'Approved' }, { value: 'paid', label: 'Paid' }]} />
        <CanAccess permission="payroll.create"><Button title="Generate payroll" icon="plus" style={{ marginBottom: 12 }} onPress={() => router.push('/payroll/runs/new')} /></CanAccess>
      </>}
      renderItem={(r) => (
        <Card onPress={() => router.push(`/payroll/runs/${r.id}`)}>
          <Row><Txt bold>{periodName(r)}</Txt><Badge label={r.status} tone={RUN_TONE[r.status]} /></Row>
          <KeyValue label="Gross" value={formatCurrency(toNumber(r.total_gross))} />
          <KeyValue label="Deductions" value={formatCurrency(toNumber(r.total_deductions))} />
          <KeyValue bold label="Net" value={formatCurrency(toNumber(r.total_net))} />
        </Card>
      )} />
  );
}
