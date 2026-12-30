import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { employeesApi } from '@/api/payroll';
import { Advances } from '@/components/payroll/Advances';
import { SalarySheet } from '@/components/payroll/SalarySheet';
import { EMPLOYMENT, FIXED_EARNINGS, salaryTotals, useDistribution, useSalaryHeads } from '@/components/payroll/shared';
import { ErrorText, useSave, useLeave } from '@/components/settings/form';
import { Badge, Button, CanAccess, Card, KeyValue, Loading, Row, Screen, Txt, confirm, toNumber } from '@/components/ui';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

const day = (d?: string | null) => (d ? formatDate(d.slice(0, 10)) : null);

export default function EmployeeDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave('/payroll/employees');
  const [editingSalary, setEditingSalary] = useState(false);
  const { data: e, isPending, error, refetch } = useQuery({ queryKey: ['employees', id], queryFn: async () => (await employeesApi.get(id)).data.data });
  const salary = useQuery({ queryKey: ['employees', id, 'salary'], queryFn: async () => (await employeesApi.getSalaryStructure(id)).data.data ?? null });
  const heads = useSalaryHeads();
  const distribution = useDistribution();
  const remove = useSave(() => employeesApi.delete(id), { keys: ['employees'], message: tr('Employee deleted'), onDone: leave });
  const s = salary.data;
  const totals = s ? salaryTotals(s) : null;
  const amount = (label: string, value: unknown) => (toNumber(value as string) ? <KeyValue key={label} label={label} value={formatCurrency(toNumber(value as string))} /> : null);

  return (
    <Screen title={e?.name ?? tr('Employee')} loading={isPending} error={error} onRefresh={() => { refetch(); salary.refetch(); }} footer={
      <Row>
        <CanAccess permission="payroll.delete"><Button title={tr('Delete')} variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm(tr('Delete this employee?'), tr('{name} will be removed.', { name: e?.name }), tr('Delete'), () => remove.mutate())} /></CanAccess>
        <CanAccess permission="payroll.edit"><Button title={tr('Edit')} icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/payroll/employees/${id}/edit`)} /></CanAccess>
      </Row>}>
      {e ? <>
        <Card title={tr('Job')}>
          {e.is_active ? null : <Badge label={tr('Inactive')} tone="warning" />}
          <KeyValue label={tr('Code')} value={e.employee_code} />
          <KeyValue label={tr('Department')} value={e.department?.name} />
          <KeyValue label={tr('Designation')} value={e.designation?.name} />
          <KeyValue label={tr('Employment')} value={tr(EMPLOYMENT.find((o) => o.value === e.employment_type)?.label ?? '')} />
          <KeyValue label={tr('Joined')} value={day(e.joining_date)} />
        </Card>
        <Card title={tr('Salary')}>
          {salary.isPending ? <Loading /> : salary.isError ? <ErrorText error={salary.error} /> : s && totals ? <>
            <KeyValue label={tr('Applies from')} value={day(s.effective_from)} />
            {FIXED_EARNINGS.map((f) => amount(tr(f.label), s[f.key]))}
            {s.custom_components?.filter((c) => c.type === 'earning').map((c) => amount(c.name, c.amount))}
            <KeyValue bold label={tr('Gross')} value={formatCurrency(totals.gross)} />
            {amount(tr('Professional tax'), s.professional_tax)}{amount('TDS', s.tds_amount)}
            {s.custom_components?.filter((c) => c.type === 'deduction').map((c) => amount(c.name, c.amount))}
            <KeyValue bold label={tr('Net')} value={formatCurrency(totals.net)} />
            <Txt muted size={13}>{tr('PF and ESI are worked out in each payroll run.')}</Txt>
          </> : <Txt muted>{tr('No salary set. This employee is left out of payroll until it is.')}</Txt>}
          <CanAccess permission="payroll.edit">
            <Button small variant="secondary" title={s ? tr('Change salary') : tr('Set salary')} style={{ marginTop: 10 }} disabled={!salary.isSuccess || !heads.isSuccess || distribution.isPending} onPress={() => setEditingSalary(true)} />
          </CanAccess>
          <ErrorText error={heads.error} />
        </Card>
        <Advances employee={e} />
        <Card title={tr('Personal')}>
          <KeyValue label={tr('Phone')} value={e.phone} />
          <KeyValue label={tr('Email')} value={e.email} />
          <KeyValue label={tr('Gender')} value={tr(e.gender ? e.gender[0].toUpperCase() + e.gender.slice(1) : '')} />
          <KeyValue label={tr('Date of birth')} value={day(e.date_of_birth)} />
          <KeyValue label={tr('Address')} value={[e.address, e.city, e.state].filter(Boolean).join(', ') || null} />
        </Card>
        <Card title={tr('Bank and tax')}>
          <KeyValue label={tr('Account name')} value={e.bank_account_name} />
          <KeyValue label={tr('Account number')} value={e.bank_account_no} />
          <KeyValue label={tr('IFSC')} value={e.bank_ifsc} />
          <KeyValue label={tr('Bank')} value={e.bank_name} />
          <KeyValue label={tr('PAN')} value={e.pan} />
          <KeyValue label={tr('PF')} value={e.is_pf_applicable ? e.pf_number || tr('Applies') : tr('Does not apply')} />
          <KeyValue label={tr('ESI')} value={e.is_esi_applicable ? e.esi_number || tr('Applies') : tr('Does not apply')} />
        </Card>
        {editingSalary ? <SalarySheet employee={e} structure={s ?? null} heads={heads.data ?? []} distribution={distribution.data ?? {}} onClose={() => setEditingSalary(false)} /> : null}
      </> : null}
    </Screen>
  );
}
