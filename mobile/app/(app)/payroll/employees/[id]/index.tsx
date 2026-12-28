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

const day = (d?: string | null) => (d ? formatDate(d.slice(0, 10)) : null);

export default function EmployeeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave('/payroll/employees');
  const [editingSalary, setEditingSalary] = useState(false);
  const { data: e, isPending, error, refetch } = useQuery({ queryKey: ['employees', id], queryFn: async () => (await employeesApi.get(id)).data.data });
  const salary = useQuery({ queryKey: ['employees', id, 'salary'], queryFn: async () => (await employeesApi.getSalaryStructure(id)).data.data ?? null });
  const heads = useSalaryHeads();
  const distribution = useDistribution();
  const remove = useSave(() => employeesApi.delete(id), { keys: ['employees'], message: 'Employee deleted', onDone: leave });
  const s = salary.data;
  const totals = s ? salaryTotals(s) : null;
  const amount = (label: string, value: unknown) => (toNumber(value as string) ? <KeyValue key={label} label={label} value={formatCurrency(toNumber(value as string))} /> : null);

  return (
    <Screen title={e?.name ?? 'Employee'} loading={isPending} error={error} onRefresh={() => { refetch(); salary.refetch(); }} footer={
      <Row>
        <CanAccess permission="payroll.delete"><Button title="Delete" variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm('Delete this employee?', `${e?.name} will be removed.`, 'Delete', () => remove.mutate())} /></CanAccess>
        <CanAccess permission="payroll.edit"><Button title="Edit" icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/payroll/employees/${id}/edit`)} /></CanAccess>
      </Row>}>
      {e ? <>
        <Card title="Job">
          {e.is_active ? null : <Badge label="Inactive" tone="warning" />}
          <KeyValue label="Code" value={e.employee_code} />
          <KeyValue label="Department" value={e.department?.name} />
          <KeyValue label="Designation" value={e.designation?.name} />
          <KeyValue label="Employment" value={EMPLOYMENT.find((o) => o.value === e.employment_type)?.label} />
          <KeyValue label="Joined" value={day(e.joining_date)} />
        </Card>
        <Card title="Salary">
          {salary.isPending ? <Loading /> : salary.isError ? <ErrorText error={salary.error} /> : s && totals ? <>
            <KeyValue label="Applies from" value={day(s.effective_from)} />
            {FIXED_EARNINGS.map((f) => amount(f.label, s[f.key]))}
            {s.custom_components?.filter((c) => c.type === 'earning').map((c) => amount(c.name, c.amount))}
            <KeyValue bold label="Gross" value={formatCurrency(totals.gross)} />
            {amount('Professional tax', s.professional_tax)}{amount('TDS', s.tds_amount)}
            {s.custom_components?.filter((c) => c.type === 'deduction').map((c) => amount(c.name, c.amount))}
            <KeyValue bold label="Net" value={formatCurrency(totals.net)} />
            <Txt muted size={13}>PF and ESI are worked out in each payroll run.</Txt>
          </> : <Txt muted>No salary set. This employee is left out of payroll until it is.</Txt>}
          <CanAccess permission="payroll.edit">
            <Button small variant="secondary" title={s ? 'Change salary' : 'Set salary'} style={{ marginTop: 10 }} disabled={!salary.isSuccess || !heads.isSuccess || distribution.isPending} onPress={() => setEditingSalary(true)} />
          </CanAccess>
          <ErrorText error={heads.error} />
        </Card>
        <Advances employee={e} />
        <Card title="Personal">
          <KeyValue label="Phone" value={e.phone} />
          <KeyValue label="Email" value={e.email} />
          <KeyValue label="Gender" value={e.gender} />
          <KeyValue label="Date of birth" value={day(e.date_of_birth)} />
          <KeyValue label="Address" value={[e.address, e.city, e.state].filter(Boolean).join(', ') || null} />
        </Card>
        <Card title="Bank and tax">
          <KeyValue label="Account name" value={e.bank_account_name} />
          <KeyValue label="Account number" value={e.bank_account_no} />
          <KeyValue label="IFSC" value={e.bank_ifsc} />
          <KeyValue label="Bank" value={e.bank_name} />
          <KeyValue label="PAN" value={e.pan} />
          <KeyValue label="PF" value={e.is_pf_applicable ? e.pf_number || 'Applies' : 'Does not apply'} />
          <KeyValue label="ESI" value={e.is_esi_applicable ? e.esi_number || 'Applies' : 'Does not apply'} />
        </Card>
        {editingSalary ? <SalarySheet employee={e} structure={s ?? null} heads={heads.data ?? []} distribution={distribution.data ?? {}} onClose={() => setEditingSalary(false)} /> : null}
      </> : null}
    </Screen>
  );
}
