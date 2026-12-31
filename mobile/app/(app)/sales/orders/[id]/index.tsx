import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { salesOrdersApi } from '@/api/sales';
import { useRefreshMasters } from '@/components/inventory/masters';
import { Amounts, SavedLines, StatusBadge, plainDay } from '@/components/sales/shared';
import { Button, CanAccess, Card, KeyValue, Row, Screen, Txt, confirm } from '@/components/ui';
import { toast } from '@/lib/toast';
import { formatDate } from '@/lib/utils';
import type { SalesInvoice, SalesOrder } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const NEXT: Record<string, { status: string; title: string; ask: string }[]> = {
  draft: [
    { status: 'confirmed', title: msg('Confirm and create invoice'), ask: msg('This makes a sales invoice for the whole order and takes the items out of stock.') },
    { status: 'cancelled', title: msg('Cancel order'), ask: msg('This cannot be undone.') },
  ],
  confirmed: [
    { status: 'delivered', title: msg('Mark delivered'), ask: msg('The whole order has been delivered.') },
    { status: 'partially_delivered', title: msg('Mark partially delivered'), ask: msg('Part of the order has been delivered.') },
    { status: 'cancelled', title: msg('Cancel order'), ask: msg('Its invoice stays. Cancel the invoice separately to return the stock. This cannot be undone.') },
  ],
  partially_delivered: [
    { status: 'delivered', title: msg('Mark delivered'), ask: msg('The whole order has been delivered.') },
    { status: 'cancelled', title: msg('Cancel order'), ask: msg('Its invoice stays. Cancel the invoice separately to return the stock. This cannot be undone.') },
  ],
};

export default function OrderPage() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const refreshMasters = useRefreshMasters();
  const { data: so, isPending, error, refetch, isRefetching } = useQuery({
    queryKey: ['sales-orders', 'detail', id], queryFn: async () => (await salesOrdersApi.get(id)).data.data,
  });

  const change = useMutation({
    mutationFn: (status: string) => salesOrdersApi.updateStatus(id, status),
    onSuccess: (res, status) => {
      toast.success(status === 'confirmed' ? tr('Order confirmed and invoice created') : res.data.message ?? tr('Status updated'));
      queryClient.invalidateQueries(); refreshMasters();
      const invoice = (res.data.data as SalesOrder & { sales_invoices?: SalesInvoice[] }).sales_invoices?.[0];
      if (status === 'confirmed' && invoice) router.push(`/sales/invoices/${invoice.id}`);
    },
  });
  const remove = useMutation({
    mutationFn: () => salesOrdersApi.delete(id),
    onSuccess: () => {
      toast.success(tr('Order deleted'));
      router.dismissTo('/sales/orders');
      queryClient.invalidateQueries({ queryKey: ['sales-orders', 'list'] });
    },
  });

  if (!so) return <Screen title={tr('Order')} loading={isPending} error={error} onRefresh={refetch} />;
  const busy = change.isPending || remove.isPending;

  return (
    <Screen title={so.so_number} onRefresh={refetch} refreshing={isRefetching}>
      <Card>
        <Row><Txt bold size={17} style={{ flex: 1 }}>{so.party?.name ?? tr('No customer')}</Txt><StatusBadge status={so.status} /></Row>
        <KeyValue label={tr('Order date')} value={formatDate(so.so_date)} />
        {so.expected_delivery_date ? <KeyValue label={tr('Expected delivery')} value={formatDate(`${plainDay(so.expected_delivery_date)}T00:00:00`)} /> : null}
        {so.branch ? <KeyValue label={tr('Branch')} value={so.branch.name} /> : null}
        {so.notes ? <Txt style={{ marginTop: 6 }}>{so.notes}</Txt> : null}
      </Card>
      <SavedLines lines={so.lines} />
      <Amounts total={so.grand_total} rows={[[tr('Taxable'), so.total_amount], [tr('GST'), so.gst_amount]]} />

      <CanAccess permission="sales.edit">
        {(NEXT[so.status] ?? []).map((n) => (
          <Button key={n.status} title={tr(n.title)} disabled={busy} loading={change.isPending && change.variables === n.status} style={{ marginBottom: 10 }}
            variant={n.status === 'cancelled' ? 'danger' : n.status === 'partially_delivered' ? 'secondary' : 'primary'}
            onPress={() => confirm(`${tr(n.title)}?`, tr(n.ask), tr(n.title), () => change.mutate(n.status))} />
        ))}
        {so.status === 'draft' ? <Button variant="secondary" icon="edit-2" title={tr('Edit')} disabled={busy} onPress={() => router.push(`/sales/orders/${id}/edit`)} style={{ marginBottom: 10 }} /> : null}
      </CanAccess>
      {so.status === 'draft' ? (
        <CanAccess permission="sales.delete">
          <Button variant="danger" icon="trash-2" title={tr('Delete')} disabled={busy} loading={remove.isPending}
            onPress={() => confirm(tr('Delete this order?'), tr('{so_number} will be deleted.', { so_number: so.so_number }), tr('Delete'), () => remove.mutate())} />
        </CanAccess>
      ) : null}
    </Screen>
  );
}
