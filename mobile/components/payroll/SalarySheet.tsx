import { useState } from 'react';
import { employeesApi } from '@/api/payroll';
import { ErrorText, useSave } from '@/components/settings/form';
import { Button, Card, DateField, KeyValue, NumberInput, Sheet, Txt, toNumber } from '@/components/ui';
import { formatCurrency, todayLocalDate } from '@/lib/utils';
import type { Employee, SalaryComponentDefinition, SalaryStructure } from '@/types';
import { FIXED_EARNINGS, salaryTotals, splitSalary } from './shared';
import { useT } from '@/hooks/useT';

const OTHER = ['professional_tax', 'tds_amount'] as const;

export function SalarySheet({ employee, structure, heads, distribution, onClose }: {
  employee: Employee; structure: SalaryStructure | null; heads: SalaryComponentDefinition[]; distribution: Record<string, number>; onClose: () => void;
}) {
  const tr = useT();
  const active = heads.filter((h) => h.is_active);
  const [from, setFrom] = useState(structure?.effective_from?.slice(0, 10) ?? todayLocalDate());
  const [total, setTotal] = useState('');
  // One text box for each fixed part (by field name) and each custom head (by id)
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const start: Record<string, string> = {};
    for (const key of [...FIXED_EARNINGS.map((f) => f.key), ...OTHER]) start[key] = structure ? String(toNumber(structure[key])) : '';
    for (const c of structure?.custom_components ?? []) start[c.definition_id] = String(toNumber(c.amount));
    return start;
  });
  const set = (key: string) => (text: string) => setAmounts((a) => ({ ...a, [key]: text }));
  const canSplit = Object.keys(distribution).length > 0;
  const changeTotal = (text: string) => {
    setTotal(text);
    if (!canSplit || toNumber(text) <= 0) return;
    const keys = [...FIXED_EARNINGS.map((f) => f.key), ...active.filter((h) => h.type === 'earning').map((h) => h.id)];
    const split = splitSalary(toNumber(text), keys, distribution);
    setAmounts((a) => ({ ...a, ...Object.fromEntries(Object.entries(split).map(([k, v]) => [k, String(v)])) }));
  };

  const custom = active.filter((h) => toNumber(amounts[h.id]) > 0).map((h) => ({ definition_id: h.id, name: h.name, type: h.type, amount: toNumber(amounts[h.id]) }));
  const data = {
    ...(Object.fromEntries([...FIXED_EARNINGS.map((f) => f.key), ...OTHER].map((k) => [k, toNumber(amounts[k])])) as Record<(typeof FIXED_EARNINGS)[number]['key'] | (typeof OTHER)[number], number>),
    effective_from: from, custom_components: custom.length ? custom : null,
  };
  const totals = salaryTotals(data);
  const save = useSave(() => employeesApi.createSalaryStructure(employee.id, data), { keys: ['employees'], message: tr('Salary saved'), onDone: onClose });
  const box = (key: string, label: string) => <NumberInput key={key} label={label} value={amounts[key] ?? ''} onChangeText={set(key)} />;

  return (
    <Sheet visible title={tr('Salary of {name}', { name: employee.name })} onClose={onClose}
      footer={<Button title={tr('Save salary')} loading={save.isPending} disabled={!from || !data.basic} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <DateField label={tr('Applies from')} required value={from} onChange={setFrom} />
      {canSplit ? <><NumberInput label={tr('Total monthly salary')} value={total} onChangeText={changeTotal} />
        <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('Fills in the earnings below, by the percentages in payroll settings.')}</Txt></> : null}
      <Card title={tr('Earnings')}>
        {FIXED_EARNINGS.map((f) => box(f.key, tr(f.label)))}
        {active.filter((h) => h.type === 'earning').map((h) => box(h.id, h.name))}
      </Card>
      <Card title={tr('Deductions')}>
        {box('professional_tax', tr('Professional tax'))}{box('tds_amount', tr('TDS'))}
        {active.filter((h) => h.type === 'deduction').map((h) => box(h.id, h.name))}
      </Card>
      <Card>
        <KeyValue label={tr('Gross')} value={formatCurrency(totals.gross)} />
        <KeyValue label={tr('Deductions')} value={formatCurrency(totals.deductions)} />
        <KeyValue bold label={tr('Net')} value={formatCurrency(totals.net)} />
        <Txt muted size={13}>{tr('PF and ESI are worked out in each payroll run.')}</Txt>
      </Card>
    </Sheet>
  );
}
