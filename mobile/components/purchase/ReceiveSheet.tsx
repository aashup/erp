import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { purchaseOrdersApi } from '@/api/purchase';
import { Button, Card, DateField, Input, NumberInput, Sheet, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, toNumber } from '@/lib/utils';
import type { PoLine, PurchaseInvoice, PurchaseOrder } from '@/types';
import { onceError, qty, round, useRefresh } from './shared';

const pendingOf = (l: PoLine) => Math.max(0, round(Number(l.quantity) - Number(l.received_quantity), 3));

/** Records goods that arrived. The server makes a purchase invoice for them. */
export function ReceiveSheet({ order, onClose, onReceived }: {
  order: PurchaseOrder; onClose: () => void; onReceived: (invoice: PurchaseInvoice) => void;
}) {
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
      toast.success(res.data.message ?? 'Items received');
      onReceived((res.data as unknown as { invoice: PurchaseInvoice }).invoice);
    },
    // Reload, so a receipt that was saved before the connection dropped shows as received
    onError: (e) => { setError(onceError(e)); refresh(); },
  });
  const submit = () => {
    const over = pending.find((l) => toNumber(amounts[l.id]) > pendingOf(l));
    const negative = pending.find((l) => toNumber(amounts[l.id]) < 0);
    const lines = pending.map((l) => ({ po_line_id: l.id, quantity: toNumber(amounts[l.id]) })).filter((l) => l.quantity >= 0.001);
    const problem = over ? `${over.item?.name ?? 'Item'}: only ${pendingOf(over)} pending`
      : negative ? `${negative.item?.name ?? 'Item'}: the quantity cannot be negative`
      : lines.length ? '' : 'Enter at least one quantity';
    setError(problem);
    if (!problem) save.mutate(lines);
  };

  return (
    <Sheet visible title={`Receive ${order.po_number}`} onClose={onClose} footer={<>
      {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
      <Button title="Receive items" disabled={!pending.length} loading={save.isPending} onPress={submit} />
    </>}>
      <Txt muted style={{ marginBottom: 12 }}>A purchase invoice is made for what you receive. Stock goes to the default godown.</Txt>
      {tracked.length ? (
        <Txt color={colors.warning} style={{ marginBottom: 12 }}>
          {tracked.join(', ')}: batch numbers cannot be recorded when receiving against an order. If you need the batch, enter a purchase invoice instead.
        </Txt>
      ) : null}
      {pending.map((l) => (
        <Card key={l.id}>
          <Txt bold>{l.item?.name ?? 'Item'}</Txt>
          <Txt muted size={13} style={{ marginBottom: 8 }}>Ordered {qty(l.quantity)}, received {qty(l.received_quantity)}, pending {pendingOf(l)} {l.item?.unit}</Txt>
          <NumberInput label="Receive now" accessibilityLabel={`Receive now: ${l.item?.name}`} value={amounts[l.id] ?? ''} onChangeText={(v) => setAmounts((a) => ({ ...a, [l.id]: v }))} containerStyle={{ marginBottom: 0 }} />
        </Card>
      ))}
      <DateField label="Receipt date (order date if empty)" allowClear value={date} onChange={setDate} />
      <Input label="Notes" value={notes} onChangeText={setNotes} maxLength={1000} placeholder="For example, partial delivery" />
    </Sheet>
  );
}
