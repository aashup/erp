import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { salesOrdersApi } from '@/api/sales';
import { LineItemsEditor } from '@/components/LineItemsEditor';
import { Button, DateField, Input, Screen, Txt } from '@/components/ui';
import { useFYBounds } from '@/hooks/useFinancialYear';
import { useItems } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { isInterState, linesError, linesPayload, type DraftLine } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { apiDateToLocalDate, dateToUtcIso, formatDate, toNumber, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import type { Party, SalesOrder } from '@/types';
import { CustomerPicker, SavedLines, StockOnHand, plainDay } from './shared';
import { useT } from '@/hooks/useT';

/** New order, or a draft when `order` is given. The API changes only a draft's customer, delivery date and notes. */
export function OrderForm({ order }: { order?: SalesOrder }) {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const company = useAuthStore((s) => s.user?.company);
  const fy = useFYBounds();
  const { data: items = [] } = useItems();
  const [party, setParty] = useState<Party | null>(order?.party ?? null);
  const [date, setDate] = useState(order ? apiDateToLocalDate(order.so_date) : todayLocalDate());
  const [delivery, setDelivery] = useState(order ? plainDay(order.expected_delivery_date) : todayLocalDate());
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [errors, setErrors] = useState<{ party?: string; date?: string; delivery?: string; lines?: string | null }>({});

  // Order lines have no unit on the server: quantity × rate is the amount, so quantity must be in the base unit
  const setBaseLines = (next: DraftLine[]) => setLines(next.map((l) => (l.conversion_factor === 1 ? l : {
    ...l, quantity: String(Number((toNumber(l.quantity) * l.conversion_factor).toFixed(3))),
    unit: items.find((i) => i.id === l.item_id)?.unit ?? l.unit, conversion_factor: 1,
  })));

  const save = useMutation({
    mutationFn: async () => {
      const header = { party_id: party!.id, expected_delivery_date: delivery || null, notes: notes.trim() || null };
      if (order) return (await salesOrdersApi.update(order.id, header)).data.data.id;
      return (await salesOrdersApi.create({
        ...header, so_date: dateToUtcIso(date),
        lines: linesPayload(lines).map(({ item_id, quantity, rate, discount_percent, gst_rate }) => ({ item_id, quantity, rate, discount_percent, gst_rate })),
      })).data.data.id;
    },
    onSuccess: (id) => {
      toast.success(order ? tr('Order updated') : tr('Order created'));
      queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
      if (order) router.dismissTo(`/sales/orders/${id}`);
      else router.replace(`/sales/orders/${id}`);
    },
  });

  const submit = () => {
    const found = {
      party: party ? undefined : tr('Customer is required'),
      date: !order && fy && (date < fy.start || date > fy.end) ? tr('Date must be within FY {year}', { year: fy.label }) : undefined,
      delivery: delivery && delivery < date ? tr('Delivery cannot be before the order date') : undefined,
      // Orders have no godown, which linesError asks for
      lines: order ? null : linesError(lines.map((l) => ({ ...l, godown_id: 'none' })), items),
    };
    setErrors(found);
    if (!Object.values(found).some(Boolean)) save.mutate();
  };

  return (
    <Screen title={order ? tr('Edit {so_number}', { so_number: order.so_number }) : tr('New order')}
      footer={<>
        {save.error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title={order ? tr('Update order') : tr('Save order')} loading={save.isPending} onPress={submit} />
      </>}>
      <CustomerPicker party={party} error={errors.party} onChange={setParty} />
      {order ? <Txt muted style={{ marginBottom: 12 }}>{tr('Order date: {so_date}', { so_date: formatDate(order.so_date) })}</Txt>
        : <DateField label={tr('Order date')} required value={date} onChange={setDate} error={errors.date} />}
      <DateField label={tr('Expected delivery')} value={delivery} onChange={setDelivery} error={errors.delivery} allowClear />
      {order ? (
        <>
          <SavedLines lines={order.lines} />
          <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('Items cannot be changed after an order is saved. To change them, cancel this order and make a new one.')}</Txt>
        </>
      ) : (
        <>
          <LineItemsEditor lines={lines} onChange={setBaseLines} side="sale" interState={isInterState(company, party)} batches={false} godown={false} error={errors.lines} />
          {lines.length ? <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('Quantities are kept in each item\'s base unit.')}</Txt> : null}
          <StockOnHand lines={lines} byGodown={false} />
        </>
      )}
      <Input label={tr('Notes')} value={notes} onChangeText={setNotes} multiline />
    </Screen>
  );
}
