import { useState } from 'react';
import { departmentsApi, designationsApi, salaryComponentDefinitionsApi } from '@/api/payroll';
import { companySettingsApi } from '@/api/settings';
import { MasterCard } from '@/components/payroll/MasterCard';
import { FIXED_EARNINGS, evenPercentages, percentTotal, useDepartments, useDesignations, useDistribution, useSalaryHeads } from '@/components/payroll/shared';
import { ErrorText, useSave } from '@/components/settings/form';
import { Button, Card, KeyValue, Loading, NumberInput, Row, Screen, Txt, toNumber } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useColors } from '@/hooks/useColors';
import { useT } from '@/hooks/useT';

export default function PayrollSettings() {
  const tr = useT();
  const departments = useDepartments();
  const designations = useDesignations();
  const heads = useSalaryHeads();
  return (
    <Screen title={tr('Payroll settings')}>
      <MasterCard title={tr('Departments')} noun={tr('department')} query={departments} api={departmentsApi} queryKey="departments" />
      <MasterCard title={tr('Designations')} noun={tr('designation')} query={designations} api={designationsApi} queryKey="designations"
        choice={{ field: 'department_id', label: tr('Department'), options: (departments.data ?? []).map((d) => ({ value: d.id, label: d.name })) }} />
      <MasterCard title={tr('Salary heads')} noun={tr('salary head')} query={heads} api={salaryComponentDefinitionsApi} queryKey="salary-component-definitions"
        choice={{ field: 'type', label: tr('Type'), required: true, options: [{ value: 'earning', label: tr('Earning') }, { value: 'deduction', label: tr('Deduction') }] }} />
      <Split />
    </Screen>
  );
}

/** How a total salary is divided into earnings when setting an employee's salary. */
function Split() {
  const tr = useT();
  const colors = useColors();
  const { hasPermission } = usePermissions();
  const canEdit = hasPermission('payroll.edit') || hasPermission('branch.edit');
  const heads = useSalaryHeads();
  const saved = useDistribution();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const rows = [...FIXED_EARNINGS.map((f) => ({ key: f.key as string, label: tr(f.label) })),
    ...(heads.data ?? []).filter((h) => h.type === 'earning' && h.is_active).map((h) => ({ key: h.id, label: h.name }))];
  const text = (key: string) => typed[key] ?? (saved.data?.[key] ? String(saved.data[key]) : '');
  const total = percentTotal(rows.map((r) => text(r.key)));
  const save = useSave(() => companySettingsApi.update({ salary_distribution_percentages: JSON.stringify(Object.fromEntries(rows.map((r) => [r.key, toNumber(text(r.key))]))) }),
    { keys: ['company-settings'], message: tr('Salary split saved') });

  return (
    <Card title={tr('Salary split')}>
      <Txt muted size={13} style={{ marginBottom: 10 }}>{tr('When you type a total salary for an employee, it is divided by these percentages.')}</Txt>
      {saved.isPending || heads.isPending ? <Loading /> : saved.isError || heads.isError ? <ErrorText error={saved.error ?? heads.error} />
        : !canEdit ? rows.map((r) => <KeyValue key={r.key} label={r.label} value={`${toNumber(text(r.key))}%`} />) : <>
          {rows.map((r) => <NumberInput key={r.key} label={`${r.label} %`} value={text(r.key)} onChangeText={(v) => setTyped((t) => ({ ...t, [r.key]: v }))} />)}
          <Row style={{ marginBottom: 10 }}><Txt bold>{tr('Total')}</Txt><Txt bold color={total === 100 ? colors.success : colors.danger}>{total}%{total === 100 ? '' : (' ' + tr('(must be 100%)'))}</Txt></Row>
          <ErrorText error={save.error} />
          <Row>
            <Button small variant="secondary" title={tr('Split evenly')} style={{ flex: 1 }}
              onPress={() => setTyped(Object.fromEntries(Object.entries(evenPercentages(rows.map((r) => r.key))).map(([k, v]) => [k, String(v)])))} />
            <Button small title={tr('Save split')} style={{ flex: 1 }} loading={save.isPending} disabled={total !== 100} onPress={() => save.mutate()} />
          </Row>
        </>}
    </Card>
  );
}
