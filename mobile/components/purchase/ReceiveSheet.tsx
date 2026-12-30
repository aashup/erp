import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { purchaseOrdersApi } from '@/api/purchase';
import { Button, Card, DateField, Input, NumberInput, Sheet, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, toNumber } from '@/lib/utils';
import type { PoLine, PurchaseInvoice, PurchaseOrder } from '@/types';
import { onceError, qty, round, useRefresh } from './shared';
import { useT } from '@/hooks/useT';

const pendingOf = (l: PoLine) => Math.max(0, round(Number(l.quantity) - Number(l.received_quantity), 3));

/** Records goods that arrived. The server makes a purchase invoice for them. */
export function ReceiveSheet({ order, onClose, onReceived }: {
  order: PurchaseOrder; onClose: () => void; onReceived: (invoice: PurchaseInvoice) => void;
}) {
  const tr = useT();
  const colors = useColors();
  const pending = (order.lines ?? []).filter((l) => pendingOf(l) > 0);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(pending.map((l) => [l.id, String(pendingOf(l))])));
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const refresh = useRefresh();
  const tracked = pending.filter((l) => l.item?.is_batch_tracked).map((l) => l.item!.name);

  const save = useMutation({
    mutationFn: (lines: { po_line_id: string; quantity: number }[]) => purchaseOrdersApi.receiveItems(order.id, {
      ...(date ? { receipt_date: dateToUtcIso(date) } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}), lines,
    }),
    onSuccess: (res) => {
      refresh();
      toast.success(res.data.message ?? tr('Items received'));
      onReceived((res.data as unknown as { invoice: PurchaseInvoice }).invoice);
    },
    // Reload, so a receipt that was saved before the connection dropped shows as received
    onError: (e) => { setError(onceError(e)); refresh(); },
  });
  const submit = () => {
    const over = pending.find((l) => toNumber(amounts[l.id]) > pendingOf(l));
    const negative = pending.find((l) => toNumber(amounts[l.id]) < 0);
    const lines = pending.map((l) => ({ po_line_id: l.id, quantity: toNumber(amounts[l.id]) })).filter((l) => l.quantity >= 0.001);
    const problem = over ? tr('{name}: only {pending} pending', { name: over.item?.name ?? tr('Item'), pending: pendingOf(over) })
      : negative ? tr('{name}: the quantity cannot be negative', { name: negative.item?.name ?? tr('Item') })
      : lines.length ? '' : tr('Enter at least one quantity');
    setError(problem);
    if (!problem) save.mutate(lines);
  };

  return (
    <Sheet visible title={tr('Receive {po_number}', { po_number: order.po_number })} onClose={onClose} footer={<>
      {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
      <Button title={tr('Receive items')} disabled={!pending.length} loading={save.isPending} onPress={submit} />
    </>}>
      <Txt muted style={{ marginBottom: 12 }}>{tr('A purchase invoice is made for what you receive. Stock goes to the default godown.')}</Txt>
      {tracked.length ? (
        <Txt color={colors.warning} style={{ marginBottom: 12 }}>{tr('{items}: batch numbers cannot be recorded when receiving against an order. If you need the batch, enter a purchase invoice instead.', { items: tracked.join(', ') })}</Txt>
      ) : null}
      {pending.map((l) => (
        <Card key={l.id}>
          <Txt bold>{l.item?.name ?? tr('Item')}</Txt>
          <Txt muted size={13} style={{ marginBottom: 8 }}>{tr('Ordered {quantity}, received {received_quantity}, pending {pending} {unit}', { quantity: qty(l.quantity), received_quantity: qty(l.received_quantity), pending: pendingOf(l), unit: l.item?.unit })}</Txt>
          <NumberInput label={tr('Receive now')} accessibilityLabel={tr('Receive now: {name}', { name: l.item?.name })} value={amounts[l.id] ?? ''} onChangeText={(v) => setAmounts((a) => ({ ...a, [l.id]: v }))} containerStyle={{ marginBottom: 0 }} />
        </Card>
      ))}
      <DateField label={tr('Receipt date (order date if empty)')} allowClear value={date} onChange={setDate} />
      <Input label={tr('Notes')} value={notes} onChangeText={setNotes} maxLength={1000} placeholder={tr('For example, partial delivery')} />
    </Sheet>
  );
}
