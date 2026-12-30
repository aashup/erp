import { router } from 'expo-router';
import { salesOrdersApi } from '@/api/sales';
import { StatusBadge, useSalesFilters } from '@/components/sales/shared';
import { CanAccess, Card, IconButton, ListScreen, Row, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { SalesOrder } from '@/types';

const SORTS = [
  { value: 'so_number:desc', label: 'Number, latest first' }, { value: 'so_date:desc', label: 'Date, newest first' },
  { value: 'so_date:asc', label: 'Date, oldest first' }, { value: 'grand_total:desc', label: 'Highest total' },
];

export default function OrdersPage() {
  const colors = useColors();
  const filters = useSalesFilters(['draft', 'confirmed', 'partially_delivered', 'delivered', 'cancelled'], SORTS);
  return (
    <ListScreen<SalesOrder> title="Sales orders" queryKey="sales-orders" fetch={salesOrdersApi.list} params={filters.params} searchPlaceholder="Search order number"
      emptyText="No sales orders in this financial year"
      headerRight={() => <CanAccess permission="sales.create"><IconButton icon="plus" label="New order" color={colors.primary} onPress={() => router.push('/sales/orders/new')} /></CanAccess>}
      header={<><Row style={{ marginBottom: 12 }}>{filters.button}</Row>{filters.sheet}</>}
      renderItem={(so) => (
        <Card onPress={() => router.push(`/sales/orders/${so.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{so.so_number}</Txt><StatusBadge status={so.status} /></Row>
          <Row><Txt numberOfLines={1} style={{ flex: 1 }}>{so.party?.name ?? 'No customer'}</Txt><Txt bold>{formatCurrency(Number(so.grand_total))}</Txt></Row>
          <Txt muted size={13}>{formatDate(so.so_date)}</Txt>
        </Card>
      )} />
  );
}
