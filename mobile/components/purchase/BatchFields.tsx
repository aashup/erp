import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { batchesApi } from '@/api/inventory';
import { useRefreshMasters } from '@/components/inventory/masters';
import { Button, CanAccess, Card, DateField, Input, NumberInput, Select, Sheet, Txt } from '@/components/ui';
import { useBatches, useItems } from '@/hooks/useMasters';
import type { DraftLine, NewBatch } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatDate, toNumber } from '@/lib/utils';
import type { Batch, Item } from '@/types';
import { onceError } from './shared';
import { useT } from '@/hooks/useT';

/** One batch choice per batch-tracked line, with a way to add a batch that just arrived. */
export function BatchFields({ lines, onChange }: { lines: DraftLine[]; onChange: (lines: DraftLine[]) => void }) {
  const tr = useT();
  const { data: items = [] } = useItems();
  const { data: saved = [] } = useBatches();
  const [added, setAdded] = useState<Batch[]>([]);
  const [adding, setAdding] = useState<{ item: Item; line: DraftLine } | null>(null);
  const batches = [...saved, ...added.filter((a) => !saved.some((b) => b.id === a.id))];
  const tracked = lines.flatMap((line) => {
    const item = items.find((i) => i.id === line.item_id);
    return item?.is_batch_tracked ? [{ line, item }] : [];
  });
  if (!tracked.length) return null;

  const pick = (key: string, batch_id: string) => onChange(lines.map((l) => (l.key === key ? { ...l, batch_id } : l)));
  // Other scanned packs of the batch just created can use it too
  const created = (batch: Batch, line: DraftLine) => onChange(lines.map((l) => (l.key === line.key
    || (!l.batch_id && l.item_id === batch.item_id && l.new_batch?.batch_number === batch.batch_number) ? { ...l, batch_id: batch.id } : l)));
  return (
    <Card title={tr('Batches')} style={{ marginTop: 2 }}>
      {tracked.map(({ line, item }) => {
        const own = batches.filter((b) => b.item_id === item.id);
        return (
          <Card key={line.key} style={{ paddingBottom: 0 }}>
            <Select label={tr('Batch for {name}', { name: item.name })} required value={line.batch_id} onChange={(id) => pick(line.key, id)}
              placeholder={line.new_batch ? tr('Add batch {batch_number}', { batch_number: line.new_batch.batch_number }) : own.length ? tr('Select batch') : tr('No batches yet')}
              options={own.map((b) => ({ value: b.id, label: b.batch_number, subtitle: b.expiry_date ? tr('Expires {expiry_date}', { expiry_date: formatDate(b.expiry_date) }) : tr('No expiry') }))} />
            <CanAccess permission="inventory.edit">
              <Button small variant="secondary" icon="plus" title={tr('New batch for {name}', { name: item.name })} onPress={() => setAdding({ item, line })} style={{ marginBottom: 12 }} />
            </CanAccess>
          </Card>
        );
      })}
      {adding ? <BatchSheet item={adding.item} scanned={adding.line.new_batch} onClose={() => setAdding(null)}
        onCreated={(batch) => { setAdded((a) => [...a, batch]); created(batch, adding.line); setAdding(null); }} /> : null}
    </Card>
  );
}

function BatchSheet({ item, scanned, onClose, onCreated }: { item: Item; scanned?: NewBatch; onClose: () => void; onCreated: (batch: Batch) => void }) {
  const tr = useT();
  const colors = useColors();
  const refreshMasters = useRefreshMasters();
  const [f, setF] = useState({ batch_number: '', manufacturing_date: '', expiry_date: '', ...scanned, purchase_price: '', selling_price: '' });
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const price = (text: string) => (text.trim() ? toNumber(text) : null);
  const save = useMutation({
    mutationFn: () => batchesApi.create(item.id, {
      batch_number: f.batch_number.trim(), manufacturing_date: f.manufacturing_date || null, expiry_date: f.expiry_date || null,
      purchase_price: price(f.purchase_price), selling_price: price(f.selling_price),
    }),
    onSuccess: (res) => { toast.success(tr('Batch created')); onCreated(res.data.data); refreshMasters(); },
    onError: (e) => setError(onceError(e)),
  });
  const submit = () => {
    const problem = !f.batch_number.trim() ? tr('Enter the batch number')
      : f.manufacturing_date && f.expiry_date && f.expiry_date < f.manufacturing_date ? tr('Expiry date must be on or after the manufacturing date') : '';
    setError(problem);
    if (!problem) save.mutate();
  };
  return (
    <Sheet visible title={tr('New batch: {name}', { name: item.name })} onClose={onClose} footer={<Button title={tr('Create batch')} loading={save.isPending} onPress={submit} />}>
      <Input label={tr('Batch number')} required value={f.batch_number} onChangeText={(batch_number) => set({ batch_number })} autoCapitalize="characters" autoCorrect={false} />
      <DateField label={tr('Manufacturing date')} allowClear value={f.manufacturing_date} onChange={(manufacturing_date) => set({ manufacturing_date })} />
      <DateField label={tr('Expiry date')} allowClear value={f.expiry_date} onChange={(expiry_date) => set({ expiry_date })} />
      <NumberInput label={tr('Purchase price (₹)')} value={f.purchase_price} onChangeText={(purchase_price) => set({ purchase_price })} />
      <NumberInput label={tr('Selling price (₹)')} value={f.selling_price} onChangeText={(selling_price) => set({ selling_price })} />
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Sheet>
  );
}
