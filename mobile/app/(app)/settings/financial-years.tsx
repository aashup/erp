import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { documentCountersApi, financialYearsApi } from '@/api/financialYears';
import { ErrorText, useSave } from '@/components/settings/form';
import { Badge, Button, Card, DateField, Input, ListScreen, Loading, NumberInput, Row, Select, Sheet, Toggle, Txt, confirm, toNumber } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import type { DocumentCounter, FinancialYear } from '@/types';

const COUNTERS: Record<string, string> = {
  sales_invoice: 'Sales invoice', purchase_invoice: 'Purchase invoice', sales_order: 'Sales order', purchase_order: 'Purchase order', receipt: 'Receipt', payment: 'Payment',
  journal: 'Journal', contra: 'Contra', purchase: 'Purchase voucher', sales: 'Sales voucher', payroll: 'Payroll',
};
const labelFor = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
const LABEL = /^\d{4}-\d{2}$/; // the server reads the years out of the label

export default function FinancialYears() {
  // The API lets only admins change financial years
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<FinancialYear | null>(null);
  const [counters, setCounters] = useState<FinancialYear | null>(null);
  const keys = ['financial-years'];
  const setCurrent = useSave((fy: FinancialYear) => financialYearsApi.setCurrent(fy.id), { keys, message: 'Current year changed', sync: true });
  const lock = useSave((fy: FinancialYear) => financialYearsApi.update(fy.id, { is_locked: !fy.is_locked }), { keys, message: ({ data }) => (data.data.is_locked ? 'Year locked' : 'Year unlocked'), sync: true });
  const remove = useSave((fy: FinancialYear) => financialYearsApi.delete(fy.id), { keys, message: 'Financial year deleted', sync: true });
  const busy = setCurrent.isPending || lock.isPending || remove.isPending;

  return (
    <>
      <ListScreen<FinancialYear> title="Financial years" queryKey="financial-years" fetch={financialYearsApi.list} searchable={false} emptyText="No financial years yet"
        header={isAdmin ? <Button title="Add financial year" icon="plus" style={{ marginBottom: 12 }} onPress={() => setCreating(true)} />
          : <Txt muted style={{ marginBottom: 12 }}>Only an administrator can change financial years.</Txt>}
        renderItem={(fy) => (
          <Card>
            <Row><Txt bold style={{ flex: 1 }}>{fy.label}</Txt>{fy.is_current ? <Badge label="Current" tone="success" /> : null}{fy.is_locked ? <Badge label="Locked" tone="warning" /> : null}</Row>
            <Txt muted size={13}>{formatDate(fy.start_date.slice(0, 10))} to {formatDate(fy.end_date.slice(0, 10))}</Txt>
            <Row style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <Button small variant="secondary" title="Numbers" style={{ flexGrow: 1 }} onPress={() => setCounters(fy)} />
              {isAdmin ? <>
                <Button small variant="secondary" title="Edit" style={{ flexGrow: 1 }} onPress={() => setEditing(fy)} />
                <Button small variant="secondary" title={fy.is_locked ? 'Unlock' : 'Lock'} style={{ flexGrow: 1 }} disabled={busy}
                  onPress={() => confirm(`${fy.is_locked ? 'Unlock' : 'Lock'} ${fy.label}?`, 'This only marks the year. The server does not stop changes in a locked year yet.', fy.is_locked ? 'Unlock' : 'Lock', () => lock.mutate(fy))} />
                {fy.is_current ? null : <>
                  <Button small variant="secondary" title="Set as current" style={{ flexGrow: 1 }} disabled={busy} onPress={() => setCurrent.mutate(fy)} />
                  <Button small variant="danger" title="Delete" style={{ flexGrow: 1 }} disabled={busy} onPress={() => confirm(`Delete ${fy.label}?`, 'A year with entries cannot be deleted.', 'Delete', () => remove.mutate(fy))} />
                </>}
              </> : null}
            </Row>
          </Card>
        )} />
      {creating ? <NewYear onClose={() => setCreating(false)} /> : null}
      {editing ? <EditYear fy={editing} onClose={() => setEditing(null)} /> : null}
      {counters ? <Counters fy={counters} canEdit={isAdmin} onClose={() => setCounters(null)} /> : null}
    </>
  );
}

function NewYear({ onClose }: { onClose: () => void }) {
  const taken = useFYStore((s) => s.allFYs).map((fy) => fy.label);
  const now = new Date();
  const thisYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const free = Array.from({ length: thisYear + 3 - 2018 }, (_, i) => 2018 + i).filter((y) => !taken.includes(labelFor(y)));
  const [year, setYear] = useState(String(free.find((y) => y >= thisYear) ?? free[free.length - 1] ?? ''));
  const [current, setCurrent] = useState(false);
  const start = Number(year);
  const save = useSave(() => financialYearsApi.create({ label: labelFor(start), start_date: `${start}-04-01`, end_date: `${start + 1}-03-31`, is_current: current }),
    { keys: ['financial-years'], message: 'Financial year added', sync: true, onDone: onClose });
  return (
    <Sheet visible title="Add financial year" onClose={onClose} footer={<Button title="Save" loading={save.isPending} disabled={!year} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <Select label="Year" required options={[...free].reverse().map((y) => ({ value: String(y), label: labelFor(y), subtitle: `1 Apr ${y} to 31 Mar ${y + 1}` }))} value={year} onChange={setYear} />
      <Toggle label="Make it the current year" value={current} onChange={setCurrent} />
    </Sheet>
  );
}

function EditYear({ fy, onClose }: { fy: FinancialYear; onClose: () => void }) {
  const [label, setLabel] = useState(fy.label);
  const [start, setStart] = useState(fy.start_date.slice(0, 10));
  const [end, setEnd] = useState(fy.end_date.slice(0, 10));
  const save = useSave(() => financialYearsApi.update(fy.id, { label: label.trim(), start_date: start, end_date: end }), { keys: ['financial-years'], message: 'Financial year saved', sync: true, onDone: onClose });
  const badLabel = !LABEL.test(label.trim());
  return (
    <Sheet visible title={`Edit ${fy.label}`} onClose={onClose} footer={<Button title="Save" loading={save.isPending} disabled={badLabel || !start || end <= start} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <Input label="Label" required value={label} onChangeText={setLabel} error={badLabel ? 'Write it like 2026-27' : undefined} />
      <DateField label="Starts on" required value={start} onChange={setStart} />
      <DateField label="Ends on" required value={end} onChange={setEnd} error={end <= start ? 'It must end after it starts' : undefined} />
    </Sheet>
  );
}

function Counters({ fy, canEdit, onClose }: { fy: FinancialYear; canEdit: boolean; onClose: () => void }) {
  const query = useQuery({ queryKey: ['document-counters', fy.id], queryFn: async () => (await documentCountersApi.list(fy.id)).data });
  const [typed, setTyped] = useState<Record<string, { prefix?: string; next?: string }>>({});
  const editable = canEdit && !!query.data && !query.data.is_locked;
  const order = Object.keys(COUNTERS);
  const rows = [...(query.data?.data ?? [])].sort((a, b) => order.indexOf(a.document_type) - order.indexOf(b.document_type));
  const value = (c: DocumentCounter) => ({ prefix: typed[c.id]?.prefix ?? c.prefix ?? '', next: typed[c.id]?.next ?? String(c.next_number) });
  const changed = rows.filter((c) => value(c).prefix !== (c.prefix ?? '') || toNumber(value(c).next) !== c.next_number);
  const valid = rows.every((c) => /^[1-9]\d*$/.test(value(c).next.trim()));
  const save = useSave(async () => {
    for (const c of changed) await documentCountersApi.update(c.id, { prefix: value(c).prefix.trim() || null, next_number: toNumber(value(c).next) });
  }, { keys: ['document-counters'], message: 'Numbers saved', onDone: onClose });
  const type = (id: string, part: { prefix?: string; next?: string }) => setTyped((t) => ({ ...t, [id]: { ...t[id], ...part } }));

  return (
    <Sheet visible title={`Document numbers ${fy.label}`} onClose={onClose} footer={editable ? <Button title="Save" loading={save.isPending} disabled={!changed.length || !valid} onPress={() => save.mutate()} /> : undefined}>
      <ErrorText error={save.error ?? query.error} />
      {query.isPending ? <Loading /> : null}
      {query.data?.is_locked ? <Txt muted style={{ marginBottom: 12 }}>This year already has entries, so its numbers can no longer be changed.</Txt> : null}
      {rows.map((c) => {
        const name = COUNTERS[c.document_type] ?? c.document_type;
        return (
          <Card key={c.id} title={name}>
            <Row style={{ alignItems: 'flex-start' }}>
              <Input label="Prefix" accessibilityLabel={`${name} prefix`} containerStyle={{ flex: 1 }} value={value(c).prefix} editable={editable} maxLength={50} autoCapitalize="characters" autoCorrect={false} onChangeText={(prefix) => type(c.id, { prefix })} />
              <NumberInput label="Next number" accessibilityLabel={`${name} next number`} containerStyle={{ flex: 1 }} value={value(c).next} editable={editable} keyboardType="number-pad" onChangeText={(next) => type(c.id, { next })} />
            </Row>
          </Card>
        );
      })}
    </Sheet>
  );
}
