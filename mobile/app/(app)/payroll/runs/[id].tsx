import { useState } from 'react';
import { Pressable } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { payrollApi } from '@/api/payroll';
import { PayFrom, usePayFrom } from '@/components/payroll/PayFrom';
import { FIXED_EARNINGS, RUN_TONE, periodName } from '@/components/payroll/shared';
import { ErrorText, useSave, useLeave } from '@/components/settings/form';
import { Badge, Button, CanAccess, Card, KeyValue, NumberInput, Row, Screen, Sheet, Txt, confirm, toNumber } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { errorMessage } from '@/lib/axios';
import { sharePdf } from '@/lib/print';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency } from '@/lib/utils';
import type { PayrollEntry, PayrollRun } from '@/types';
import { useT } from '@/hooks/useT';

const money = (v: unknown) => formatCurrency(toNumber(v as string));
const ACCOUNTS = ['payroll-runs', 'vouchers', 'ledgers', 'dashboard'];

export default function PayrollRunDetail() {
  const tr = useT();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const leave = useLeave('/payroll/runs');
  const canEdit = usePermissions().hasPermission('payroll.edit');
  const { data: run, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['payroll-runs', id], queryFn: async () => (await payrollApi.get(id)).data.data });
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [days, setDays] = useState<PayrollEntry | null>(null);
  const [paying, setPaying] = useState(false);
  const [sharing, setSharing] = useState<string | null>(null);

  const approve = useSave(async () => (await payrollApi.approve(id)).data.data, {
    keys: ACCOUNTS,
    onDone: (r) => (r.voucher_id ? toast.success(tr('Payroll approved and posted'))
      : toast.error(tr('Approved, but the server posted no voucher. Check that this month has a financial year and the salary ledgers exist.'))),
  });
  const remove = useSave(() => payrollApi.delete(id), { keys: ['payroll-runs'], message: tr('Payroll deleted'), onDone: leave });

  const entries = run?.entries ?? [];
  const unpaid = entries.filter((e) => !e.is_paid);
  const chosen = unpaid.filter((e) => selected.includes(e.id));
  const canPay = canEdit && run?.status === 'approved';
  const toggle = (entryId: string) => setSelected((s) => (s.includes(entryId) ? s.filter((x) => x !== entryId) : [...s, entryId]));
  const payslip = async (e: PayrollEntry) => {
    setSharing(e.id);
    try { await sharePdf(payrollApi.payslipUrl(id, e.employee_id), `Payslip-${e.employee?.name ?? e.employee_id}-${run!.year}-${run!.month}`); }
    catch (err) { toast.error(errorMessage(err)); }
    finally { setSharing(null); }
  };

  const footer = run?.status === 'draft' ? (
    <Row>
      <CanAccess permission="payroll.delete"><Button title={tr('Delete')} variant="danger" style={{ flex: 1 }} loading={remove.isPending} disabled={approve.isPending}
        onPress={() => confirm(tr('Delete this payroll?'), tr('{run} cannot be generated again after you delete it.', { run: periodName(run) }), tr('Delete'), () => remove.mutate())} /></CanAccess>
      <CanAccess permission="payroll.edit"><Button title={tr('Approve')} style={{ flex: 1 }} loading={approve.isPending} disabled={!entries.length || remove.isPending || isRefetching}
        onPress={() => confirm(tr('Approve this payroll?'), tr('{total_net} net to {count} employee{s} for {run} (gross {total_gross}). This posts the salary entry, and the days can no longer be changed.', { total_net: money(run.total_net), count: entries.length, s: entries.length === 1 ? '' : 's', run: periodName(run), total_gross: money(run.total_gross) }), tr('Approve'), () => approve.mutate())} /></CanAccess>
    </Row>
  ) : canPay ? (
    <Row>
      <Button variant="secondary" title={chosen.length === unpaid.length ? tr('Clear all') : tr('Select all')} style={{ flex: 1 }} onPress={() => setSelected(chosen.length === unpaid.length ? [] : unpaid.map((e) => e.id))} />
      <Button title={tr('Pay {count}', { count: chosen.length || '' }).trim()} style={{ flex: 1 }} disabled={!chosen.length} onPress={() => setPaying(true)} />
    </Row>
  ) : undefined;

  return (
    <Screen title={run ? periodName(run) : tr('Payroll')} loading={isPending} error={error} onRefresh={refetch} refreshing={isRefetching} footer={footer}>
      {run ? <>
        <ErrorText error={approve.error ?? remove.error} />
        <Card>
          <Row><Txt bold size={26}>{money(run.total_net)}</Txt><Badge label={run.status} tone={RUN_TONE[run.status]} /></Row>
          <Txt muted size={13}>{tr('Net payable · {working_days} working days', { working_days: run.working_days })}</Txt>
          <KeyValue label={tr('Gross')} value={money(run.total_gross)} />
          <KeyValue label={tr('Deductions')} value={money(run.total_deductions)} />
          <KeyValue label={tr('Employer PF and ESI')} value={money(toNumber(run.total_pf_employer) + toNumber(run.total_esi_employer))} />
          {run.notes ? <Txt muted size={13} style={{ marginTop: 6 }}>{run.notes}</Txt> : null}
        </Card>
        <Vouchers run={run} />
        {!entries.length ? <Txt muted>{tr('No active employee had a salary when this was generated.')}</Txt> : null}
        {entries.map((e) => {
          const name = e.employee?.name ?? tr('Employee');
          const picked = selected.includes(e.id);
          return (
            <Card key={e.id}>
              <Row>
                {canPay && !e.is_paid ? (
                  <Pressable accessibilityRole="checkbox" accessibilityLabel={tr('Pay {name}', { name })} accessibilityState={{ checked: picked }} onPress={() => toggle(e.id)} style={{ width: 44, height: 44, justifyContent: 'center' }}>
                    <Feather name={picked ? 'check-square' : 'square'} size={24} color={colors.primary} />
                  </Pressable>
                ) : null}
                <Txt bold style={{ flex: 1 }}>{name}</Txt><Txt bold>{money(e.net_salary)}</Txt>
              </Row>
              <Row>
                <Txt muted size={13} style={{ flex: 1 }}>{[e.employee?.designation?.name, tr('{present_days} of {working_days} days', { present_days: e.present_days, working_days: run.working_days })].filter(Boolean).join(' · ')}</Txt>
                {e.is_paid ? <Badge label={tr('Paid')} tone="success" /> : null}
              </Row>
              {open === e.id ? <Breakdown entry={e} /> : null}
              <Row style={{ marginTop: 10 }}>
                <Button small variant="secondary" title={open === e.id ? tr('Less') : tr('Details')} style={{ flex: 1 }} onPress={() => setOpen(open === e.id ? null : e.id)} />
                {run.status === 'draft' && canEdit ? <Button small variant="secondary" title={tr('Days')} style={{ flex: 1 }} onPress={() => setDays(e)} /> : null}
                <Button small variant="secondary" title={tr('Payslip')} style={{ flex: 1 }} loading={sharing === e.id} disabled={!!sharing} onPress={() => payslip(e)} />
              </Row>
            </Card>
          );
        })}
        {days ? <DaysSheet run={run} entry={days} onClose={() => setDays(null)} /> : null}
        {paying ? <PaySheet run={run} entries={chosen} onClose={() => setPaying(false)} onPaid={() => { setPaying(false); setSelected([]); }} /> : null}
      </> : null}
    </Screen>
  );
}

function Breakdown({ entry: e }: { entry: PayrollEntry }) {
  const tr = useT();
  const line = (label: string, value: unknown) => (toNumber(value as string) ? <KeyValue key={label} label={label} value={money(value)} /> : null);
  const custom = (type: string) => e.custom_components?.filter((c) => c.type === type).map((c) => line(c.name, c.amount));
  return (
    <>
      {FIXED_EARNINGS.map((f) => line(tr(f.label), e[f.key]))}{custom('earning')}
      <KeyValue bold label={tr('Gross')} value={money(e.gross_salary)} />
      {line('PF', e.pf_employee)}{line('ESI', e.esi_employee)}{line(tr('Professional tax'), e.professional_tax)}{line('TDS', e.tds)}{custom('deduction')}
      <KeyValue bold label={tr('Deductions')} value={money(e.total_deductions)} />
      <KeyValue bold label={tr('Net')} value={money(e.net_salary)} />
      {e.payment_voucher ? <KeyValue label={tr('Paid by')} value={e.payment_voucher.voucher_number} /> : null}
    </>
  );
}

/** Salaries already paid, one row for each payment voucher. */
function Vouchers({ run }: { run: PayrollRun }) {
  const tr = useT();
  const groups: Record<string, { names: string[]; total: number }> = {};
  for (const e of run.entries ?? []) {
    if (!e.is_paid || !e.payment_voucher) continue;
    const g = (groups[e.payment_voucher.voucher_number] ??= { names: [], total: 0 });
    g.names.push(e.employee?.name ?? '—');
    g.total += toNumber(e.net_salary);
  }
  if (!Object.keys(groups).length) return null;
  return (
    <Card title={tr('Payment vouchers')}>
      {Object.entries(groups).map(([number, g]) => (
        <Row key={number} style={{ paddingVertical: 6 }}><Txt size={14} style={{ flex: 1 }}>{number} · {g.names.join(', ')}</Txt><Txt bold>{formatCurrency(g.total)}</Txt></Row>
      ))}
    </Card>
  );
}

function DaysSheet({ run, entry, onClose }: { run: PayrollRun; entry: PayrollEntry; onClose: () => void }) {
  const tr = useT();
  const [text, setText] = useState(String(entry.present_days));
  const value = toNumber(text);
  const valid = text.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= run.working_days;
  const save = useSave(() => payrollApi.updateEntry(run.id, entry.id, value), { keys: ['payroll-runs'], message: tr('Days saved'), onDone: onClose });
  return (
    <Sheet visible title={entry.employee?.name ?? tr('Days present')} onClose={onClose} footer={<Button title={tr('Save')} loading={save.isPending} disabled={!valid} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <NumberInput label={tr('Days present')} required value={text} onChangeText={setText} keyboardType="number-pad" error={valid ? undefined : tr('Enter a whole number from 0 to {working_days}', { working_days: run.working_days })} />
    </Sheet>
  );
}

function PaySheet({ run, entries, onClose, onPaid }: { run: PayrollRun; entries: PayrollEntry[]; onClose: () => void; onPaid: () => void }) {
  const tr = useT();
  const [chosen, setChosen] = useState('');
  const ledger = usePayFrom(chosen);
  const total = entries.reduce((t, e) => t + toNumber(e.net_salary), 0);
  const pay = useSave(() => payrollApi.markPaid(run.id, { entry_ids: entries.map((e) => e.id), payment_ledger_id: ledger }), { keys: ACCOUNTS, message: tr('Salaries marked as paid'), onDone: onPaid });
  return (
    <Sheet visible title={tr('Pay salaries')} onClose={onClose} footer={
      <Button title={tr('Pay {amount}', { amount: formatCurrency(total) })} loading={pay.isPending} disabled={!ledger || !entries.length}
        onPress={() => confirm(tr('Mark as paid?'), tr('{amount} to {count} employee{s} for {run}. This posts a payment voucher and cannot be undone here.', { amount: formatCurrency(total), count: entries.length, s: entries.length === 1 ? '' : 's', run: periodName(run) }), tr('Mark as paid'), () => pay.mutate())} />}>
      <ErrorText error={pay.error} />
      <PayFrom value={ledger} onChange={setChosen} />
      <Card title={tr('Employees')}>{entries.map((e) => <KeyValue key={e.id} label={e.employee?.name ?? '—'} value={money(e.net_salary)} />)}<KeyValue bold label={tr('Total')} value={formatCurrency(total)} /></Card>
    </Sheet>
  );
}
