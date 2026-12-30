import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { batchesApi } from '@/api/inventory';
import { Badge, CanAccess, Card, DateField, IconButton, Input, NumberInput, Row, Select, Txt, confirm, toNumber, type Tone } from '@/components/ui';
import { useItems } from '@/hooks/useMasters';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate, todayLocalDate } from '@/lib/utils';
import type { Batch } from '@/types';
import { FormSheet } from './FormSheet';
import { removeLocally, useRefreshMasters } from './masters';
import { useT } from '@/hooks/useT';
import { msg, tr } from '@/i18n';

export type ExpiryStatus = 'expired' | 'soon' | 'ok' | 'none';
export const EXPIRY: Record<ExpiryStatus, { label: string; tone: Tone }> = {
  expired: { label: msg('Expired'), tone: 'danger' }, soon: { label: msg('Expiring soon'), tone: 'warning' },
  ok: { label: msg('OK'), tone: 'success' }, none: { label: msg('No expiry'), tone: 'neutral' },
};

/** Batch dates are plain calendar dates, saved by the web app without a time zone. */
const day = (iso: string | null) => iso?.slice(0, 10) ?? '';

export function expiryStatus(expiry: string | null, today = todayLocalDate()): ExpiryStatus {
  if (!expiry) return 'none';
  const days = (Date.parse(day(expiry)) - Date.parse(today)) / 86_400_000;
  return days < 0 ? 'expired' : days <= 30 ? 'soon' : 'ok';
}

const showDay = (iso: string | null) => (iso ? formatDate(`${day(iso)}T00:00:00`) : '—');
const showPrice = (price: number | null) => (price == null ? '—' : formatCurrency(Number(price)));

export function ExpiryWarning({ batches }: { batches: Batch[] }) {
  const tr = useT();
  const colors = useColors();
  const count = (s: ExpiryStatus) => batches.filter((b) => expiryStatus(b.expiry_date) === s).length;
  const [expired, soon] = [count('expired'), count('soon')];
  if (!expired && !soon) return null;
  return (
    <Card style={{ backgroundColor: expired ? colors.dangerLight : colors.warningLight }}>
      {expired ? <Txt bold color={colors.danger}>{tr('{expired} expired', { expired })}</Txt> : null}
      {soon ? <Txt bold color={colors.warning}>{tr('{soon} expiring within 30 days', { soon })}</Txt> : null}
    </Card>
  );
}

export function BatchCard({ batch, unit, title, onEdit }: { batch: Batch; unit?: string; title?: string; onEdit: () => void }) {
  const tr = useT();
  const colors = useColors();
  const refresh = useRefreshMasters();
  const remove = useMutation({
    mutationFn: () => batchesApi.delete(batch.id),
    onSuccess: async () => {
      toast.success(tr('Batch deleted'));
      // Sync does not report deleted batches
      await removeLocally('batches', batch.id);
      refresh();
    },
  });
  const status = EXPIRY[expiryStatus(batch.expiry_date)];
  return (
    <Card>
      <Row><Txt bold style={{ flex: 1 }}>{title ?? batch.batch_number}</Txt><Badge {...status} /></Row>
      {title ? <Txt>{tr('Batch {batch_number}', { batch_number: batch.batch_number })}</Txt> : null}
      <Txt muted size={13}>{tr('Made {manufacturing_date} · Expires {expiry_date}', { manufacturing_date: showDay(batch.manufacturing_date), expiry_date: showDay(batch.expiry_date) })}</Txt>
      <Txt muted size={13}>{tr('Buy {purchase_price} · Sell {selling_price}', { purchase_price: showPrice(batch.purchase_price), selling_price: showPrice(batch.selling_price) })}</Txt>
      <Row>
        <Txt bold style={{ flex: 1 }}>{tr('Stock: {current_stock} {unit}', { current_stock: Number(batch.current_stock ?? 0), unit: unit ?? '' })}</Txt>
        <CanAccess permission="inventory.edit"><IconButton icon="edit-2" label={tr('Edit batch {batch_number}', { batch_number: batch.batch_number })} onPress={onEdit} /></CanAccess>
        <CanAccess permission="inventory.delete">
          <IconButton icon="trash-2" label={tr('Delete batch {batch_number}', { batch_number: batch.batch_number })} color={colors.danger} disabled={remove.isPending}
            onPress={() => confirm(tr('Delete batch {batch_number}?', { batch_number: batch.batch_number }), tr('This cannot be undone. A batch with stock cannot be deleted.'), tr('Delete'), () => remove.mutate())} />
        </CanAccess>
      </Row>
    </Card>
  );
}

/** Without itemId the form also asks for the item. */
export function BatchFormSheet({ itemId, batch, onClose }: { itemId?: string; batch?: Batch; onClose: () => void }) {
  const tr = useT();
  const { data: items = [] } = useItems();
  const [item, setItem] = useState(itemId ?? batch?.item_id ?? '');
  const [number, setNumber] = useState(batch?.batch_number ?? '');
  const [made, setMade] = useState(day(batch?.manufacturing_date ?? null));
  const [expiry, setExpiry] = useState(day(batch?.expiry_date ?? null));
  const [buy, setBuy] = useState(batch?.purchase_price == null ? '' : String(Number(batch.purchase_price)));
  const [sell, setSell] = useState(batch?.selling_price == null ? '' : String(Number(batch.selling_price)));
  const badDates = !!made && !!expiry && expiry < made;
  const price = (text: string) => (text.trim() ? toNumber(text) : null);
  const save = () => {
    const body = { batch_number: number.trim(), manufacturing_date: made || null, expiry_date: expiry || null, purchase_price: price(buy), selling_price: price(sell) };
    return batch ? batchesApi.update(batch.id, body) : batchesApi.create(item, body);
  };
  return (
    // The API asks for the edit permission to add a batch: it counts as a change to the item
    <FormSheet title={batch ? tr('Edit batch') : tr('New batch')} permission="inventory.edit" invalid={!item || !number.trim() || badDates}
      save={save} success={batch ? tr('Batch updated') : tr('Batch added')} onClose={onClose}>
      {itemId || batch ? null : (
        <Select label={tr('Item')} required value={item} onChange={setItem} options={items.filter((i) => i.is_batch_tracked).map((i) => ({ value: i.id, label: i.name, subtitle: i.sku ?? '' }))} />
      )}
      <Input label={tr('Batch number')} required value={number} onChangeText={setNumber} autoCapitalize="characters" autoCorrect={false} maxLength={100} />
      <DateField label={tr('Manufacturing date')} value={made} onChange={setMade} allowClear />
      <DateField label={tr('Expiry date')} value={expiry} onChange={setExpiry} allowClear error={badDates ? tr('Expiry must be on or after the manufacturing date') : undefined} />
      <NumberInput label={tr('Purchase price (₹)')} value={buy} onChangeText={setBuy} />
      <NumberInput label={tr('Selling price (₹)')} value={sell} onChangeText={setSell} />
    </FormSheet>
  );
}
