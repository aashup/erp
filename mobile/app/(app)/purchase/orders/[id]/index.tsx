import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { purchaseOrdersApi } from '@/api/purchase';
import { ReceiveSheet } from '@/components/purchase/ReceiveSheet';
import { ORDER_STATUS, qty, useRefresh } from '@/components/purchase/shared';
import { Badge, Button, CanAccess, Card, confirm, KeyValue, Row, Screen, Txt } from '@/components/ui';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { PurchaseInvoice, PurchaseOrder } from '@/types';
import { useT } from '@/hooks/useT';

export default function PurchaseOrderPage() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const refresh = useRefresh();
  const [receiving, setReceiving] = useState(false);
  const [received, setReceived] = useState<PurchaseInvoice | null>(null);
  const query = useQuery({ queryKey: ['purchase-orders', id], queryFn: async () => (await purchaseOrdersApi.get(id)).data.data });
  const order = query.data;

  const status = useMutation({
    mutationFn: (next: PurchaseOrder['status']) => purchaseOrdersApi.updateStatus(id, next),
    onSuccess: (_, next) => { refresh(); toast.success(tr('Purchase order {status}', { status: tr(ORDER_STATUS[next].label).toLowerCase() })); },
  });
  const remove = useMutation({
    mutationFn: () => purchaseOrdersApi.delete(id),
    onSuccess: () => { toast.success(tr('Purchase order deleted')); router.dismissTo('/purchase/orders'); refresh(); },
  });
  const busy = status.isPending || remove.isPending;

  return (
    <Screen title={order?.po_number ?? tr('Purchase order')} loading={query.isPending} error={!order ? query.error : undefined} onRefresh={query.refetch} refreshing={query.isRefetching}>
      {order ? <>
        <Card>
          <Row><Txt bold size={17} style={{ flex: 1 }}>{order.party?.name ?? tr('Vendor')}</Txt><Badge {...ORDER_STATUS[order.status]} /></Row>
          <KeyValue label={tr('Order date')} value={formatDate(order.po_date)} />
          <KeyValue label={tr('Expected delivery')} value={order.expected_delivery_date ? formatDate(order.expected_delivery_date) : null} />
          {order.notes ? <KeyValue label={tr('Notes')} value={order.notes} /> : null}
        </Card>

        {received ? (
          <Card>
            <Txt style={{ marginBottom: 10 }}>{tr('Purchase invoice {invoice_number} was made for the items received.', { invoice_number: received.invoice_number })}</Txt>
            <Button small variant="secondary" title={tr('Open invoice')} onPress={() => router.push(`/purchase/invoices/${received.id}`)} />
          </Card>
        ) : null}

        {(order.lines ?? []).map((l) => (
          <Card key={l.id}>
            <Row><Txt bold style={{ flex: 1 }}>{l.item?.name ?? tr('Item')}</Txt><Txt bold>{formatCurrency(Number(l.taxable_amount))}</Txt></Row>
            <Txt muted size={13}>{tr('{quantity} {unit} @ ₹{rate}{discount_percent}, GST {gst_rate}%', { quantity: qty(l.quantity), unit: l.item?.unit, rate: qty(l.rate), discount_percent: Number(l.discount_percent) ? tr(', {discount_percent}% off', { discount_percent: qty(l.discount_percent) }) : '', gst_rate: qty(l.gst_rate) })}</Txt>
            {order.status !== 'draft' ? <Txt muted size={13}>{tr('Received {received_quantity} of {quantity}', { received_quantity: qty(l.received_quantity), quantity: qty(l.quantity) })}</Txt> : null}
          </Card>
        ))}
        <Card>
          <KeyValue label={tr('Taxable')} value={formatCurrency(Number(order.total_amount))} />
          <KeyValue label={tr('GST')} value={formatCurrency(Number(order.gst_amount))} />
          <KeyValue bold label={tr('Total')} value={formatCurrency(Number(order.grand_total))} />
        </Card>

        <CanAccess permission="purchase.edit">
          {order.status === 'draft' ? (
            <Row style={{ marginBottom: 10 }}>
              <Button title={tr('Edit')} variant="secondary" icon="edit-2" style={{ flex: 1 }} disabled={busy} onPress={() => router.push(`/purchase/orders/${id}/edit`)} />
              <Button title={tr('Confirm order')} style={{ flex: 1 }} loading={status.isPending} disabled={busy}
                onPress={() => confirm(tr('Confirm {po_number}?', { po_number: order.po_number }), tr('It will be ready for receiving goods and can no longer be edited.'), tr('Confirm'), () => status.mutate('confirmed'))} />
            </Row>
          ) : null}
          {order.status === 'confirmed' || order.status === 'partially_received'
            ? <Button title={tr('Receive items')} icon="package" disabled={busy} onPress={() => setReceiving(true)} style={{ marginBottom: 10 }} /> : null}
          {order.status !== 'received' && order.status !== 'cancelled' ? (
            <Button title={tr('Cancel order')} variant="secondary" disabled={busy} style={{ marginBottom: 10 }}
              onPress={() => confirm(tr('Cancel {po_number}?', { po_number: order.po_number }), tr('This cannot be undone. Items already received stay in stock.'), tr('Cancel order'), () => status.mutate('cancelled'))} />
          ) : null}
        </CanAccess>
        {order.status === 'draft' ? (
          <CanAccess permission="purchase.delete">
            <Button title={tr('Delete order')} variant="danger" loading={remove.isPending} disabled={busy}
              onPress={() => confirm(tr('Delete {po_number}?', { po_number: order.po_number }), tr('This cannot be undone.'), tr('Delete'), () => remove.mutate())} />
          </CanAccess>
        ) : null}
        {receiving ? <ReceiveSheet order={order} onClose={() => setReceiving(false)} onReceived={(invoice) => { setReceiving(false); setReceived(invoice); }} /> : null}
      </> : null}
    </Screen>
  );
}
