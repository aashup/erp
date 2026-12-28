import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { salesOrdersApi } from '@/api/sales';
import { Amounts, SavedLines, StatusBadge, plainDay } from '@/components/sales/shared';
import { Button, CanAccess, Card, KeyValue, Row, Screen, Txt, confirm } from '@/components/ui';
import { toast } from '@/lib/toast';
import { formatDate } from '@/lib/utils';
import type { SalesInvoice, SalesOrder } from '@/types';

const NEXT: Record<string, { status: string; title: string; ask: string }[]> = {
  draft: [
    { status: 'confirmed', title: 'Confirm and create invoice', ask: 'This makes a sales invoice for the whole order and takes the items out of stock.' },
    { status: 'cancelled', title: 'Cancel order', ask: 'This cannot be undone.' },
  ],
  confirmed: [
    { status: 'delivered', title: 'Mark delivered', ask: 'The whole order has been delivered.' },
    { status: 'partially_delivered', title: 'Mark partially delivered', ask: 'Part of the order has been delivered.' },
    { status: 'cancelled', title: 'Cancel order', ask: 'Its invoice stays. Cancel the invoice separately to return the stock. This cannot be undone.' },
  ],
  partially_delivered: [
    { status: 'delivered', title: 'Mark delivered', ask: 'The whole order has been delivered.' },
    { status: 'cancelled', title: 'Cancel order', ask: 'Its invoice stays. Cancel the invoice separately to return the stock. This cannot be undone.' },
  ],
};

export default function OrderPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { data: so, isPending, error, refetch, isRefetching } = useQuery({
    queryKey: ['sales-orders', 'detail', id], queryFn: async () => (await salesOrdersApi.get(id)).data.data,
  });

  const change = useMutation({
    mutationFn: (status: string) => salesOrdersApi.updateStatus(id, status),
    onSuccess: (res, status) => {
      toast.success(status === 'confirmed' ? 'Order confirmed and invoice created' : res.data.message ?? 'Status updated');
      queryClient.invalidateQueries();
      const invoice = (res.data.data as SalesOrder & { sales_invoices?: SalesInvoice[] }).sales_invoices?.[0];
      if (status === 'confirmed' && invoice) router.push(`/sales/invoices/${invoice.id}`);
    },
  });
  const remove = useMutation({
    mutationFn: () => salesOrdersApi.delete(id),
    onSuccess: () => {
      toast.success('Order deleted');
      router.dismissTo('/sales/orders');
      queryClient.invalidateQueries({ queryKey: ['sales-orders', 'list'] });
    },
  });

  if (!so) return <Screen title="Order" loading={isPending} error={error} onRefresh={refetch} />;
  const busy = change.isPending || remove.isPending;

  return (
    <Screen title={so.so_number} onRefresh={refetch} refreshing={isRefetching}>
      <Card>
        <Row><Txt bold size={17} style={{ flex: 1 }}>{so.party?.name ?? 'No customer'}</Txt><StatusBadge status={so.status} /></Row>
        <KeyValue label="Order date" value={formatDate(so.so_date)} />
        {so.expected_delivery_date ? <KeyValue label="Expected delivery" value={formatDate(`${plainDay(so.expected_delivery_date)}T00:00:00`)} /> : null}
        {so.branch ? <KeyValue label="Branch" value={so.branch.name} /> : null}
        {so.notes ? <Txt style={{ marginTop: 6 }}>{so.notes}</Txt> : null}
      </Card>
      <SavedLines lines={so.lines} />
      <Amounts total={so.grand_total} rows={[['Taxable', so.total_amount], ['GST', so.gst_amount]]} />

      <CanAccess permission="sales.edit">
        {(NEXT[so.status] ?? []).map((n) => (
          <Button key={n.status} title={n.title} disabled={busy} loading={change.isPending && change.variables === n.status} style={{ marginBottom: 10 }}
            variant={n.status === 'cancelled' ? 'danger' : n.status === 'partially_delivered' ? 'secondary' : 'primary'}
            onPress={() => confirm(`${n.title}?`, n.ask, n.title, () => change.mutate(n.status))} />
        ))}
        {so.status === 'draft' ? <Button variant="secondary" icon="edit-2" title="Edit" disabled={busy} onPress={() => router.push(`/sales/orders/${id}/edit`)} style={{ marginBottom: 10 }} /> : null}
      </CanAccess>
      {so.status === 'draft' ? (
        <CanAccess permission="sales.delete">
          <Button variant="danger" icon="trash-2" title="Delete" disabled={busy} loading={remove.isPending}
            onPress={() => confirm('Delete this order?', `${so.so_number} will be deleted.`, 'Delete', () => remove.mutate())} />
        </CanAccess>
      ) : null}
    </Screen>
  );
}
