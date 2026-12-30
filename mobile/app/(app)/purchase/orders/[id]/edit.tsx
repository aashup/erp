import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { purchaseOrdersApi } from '@/api/purchase';
import { qty, useRefresh } from '@/components/purchase/shared';
import { VendorSelect } from '@/components/purchase/VendorSelect';
import { Button, Card, DateField, Input, KeyValue, Message, Screen, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { apiDateToLocalDate, formatCurrency, formatDate } from '@/lib/utils';
import type { PurchaseOrder } from '@/types';
import { useT } from '@/hooks/useT';

export default function EditPurchaseOrder() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ queryKey: ['purchase-orders', id], queryFn: async () => (await purchaseOrdersApi.get(id)).data.data });
  if (query.data?.status === 'draft') return <Form order={query.data} />;
  return (
    <Screen title={tr('Edit purchase order')} loading={query.isPending} error={!query.data ? query.error : undefined} onRefresh={query.refetch}>
      <Message title={tr('Only draft orders can be edited')} action={tr('Go back')} onAction={() => router.dismissTo(`/purchase/orders/${id}`)} />
    </Screen>
  );
}

/** The API changes only the vendor, delivery date and notes of a saved order, so only those are offered. */
function Form({ order }: { order: PurchaseOrder }) {
  const tr = useT();
  const colors = useColors();
  const refresh = useRefresh();
  const [f, setF] = useState({
    party_id: order.party_id, notes: order.notes ?? '',
    expected_delivery_date: order.expected_delivery_date ? apiDateToLocalDate(order.expected_delivery_date) : '',
  });
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const save = useMutation({
    mutationFn: () => purchaseOrdersApi.update(order.id, {
      party_id: f.party_id, expected_delivery_date: f.expected_delivery_date || null, notes: f.notes.trim() || null,
    }),
    onSuccess: () => { refresh(); toast.success(tr('Purchase order updated')); router.dismissTo(`/purchase/orders/${order.id}`); },
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = () => {
    const problem = f.expected_delivery_date && f.expected_delivery_date < apiDateToLocalDate(order.po_date) ? tr('Expected delivery cannot be before the order date') : '';
    setError(problem);
    if (!problem) save.mutate();
  };
  return (
    <Screen title={tr('Edit {po_number}', { po_number: order.po_number })} footer={<>
      {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
      <Button title={tr('Save changes')} loading={save.isPending} onPress={submit} />
    </>}>
      <Card>
        <VendorSelect value={f.party_id} onChange={(party_id) => set({ party_id })} />
        <DateField label={tr('Expected delivery')} allowClear value={f.expected_delivery_date} onChange={(expected_delivery_date) => set({ expected_delivery_date })} />
        <Input label={tr('Notes')} multiline value={f.notes} onChangeText={(notes) => set({ notes })} />
      </Card>
      <Card title={tr('Items')}>
        <Txt muted size={13} style={{ marginBottom: 8 }}>{tr('The order date and items cannot be changed after saving. To change them, cancel this order and make a new one.')}</Txt>
        <KeyValue label={tr('Order date')} value={formatDate(order.po_date)} />
        {(order.lines ?? []).map((l) => <KeyValue key={l.id} label={l.item?.name ?? tr('Item')} value={`${qty(l.quantity)} ${l.item?.unit ?? ''} @ ₹${qty(l.rate)}`} />)}
        <KeyValue bold label={tr('Total')} value={formatCurrency(Number(order.grand_total))} />
      </Card>
    </Screen>
  );
}
