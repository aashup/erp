import { router } from 'expo-router';
import { salesOrdersApi } from '@/api/sales';
import { StatusBadge, useSalesFilters } from '@/components/sales/shared';
import { CanAccess, Card, IconButton, ListScreen, Row, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { SalesOrder } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const SORTS = [
  { value: 'so_number:desc', label: msg('Number, latest first') }, { value: 'so_date:desc', label: msg('Date, newest first') },
  { value: 'so_date:asc', label: msg('Date, oldest first') }, { value: 'grand_total:desc', label: msg('Highest total') },
];

export default function OrdersPage() {
  const tr = useT();
  const colors = useColors();
  const filters = useSalesFilters(['draft', 'confirmed', 'partially_delivered', 'delivered', 'cancelled'], SORTS);
  return (
    <ListScreen<SalesOrder> title={tr('Sales orders')} queryKey="sales-orders" fetch={salesOrdersApi.list} params={filters.params} searchPlaceholder={tr('Search order number')}
      emptyText={tr('No sales orders in this financial year')}
      headerRight={() => <CanAccess permission="sales.create"><IconButton icon="plus" label={tr('New order')} color={colors.primary} onPress={() => router.push('/sales/orders/new')} /></CanAccess>}
      header={<><Row style={{ marginBottom: 12 }}>{filters.button}</Row>{filters.sheet}</>}
      renderItem={(so) => (
        <Card onPress={() => router.push(`/sales/orders/${so.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{so.so_number}</Txt><StatusBadge status={so.status} /></Row>
          <Row><Txt numberOfLines={1} style={{ flex: 1 }}>{so.party?.name ?? tr('No customer')}</Txt><Txt bold>{formatCurrency(Number(so.grand_total))}</Txt></Row>
          <Txt muted size={13}>{formatDate(so.so_date)}</Txt>
        </Card>
      )} />
  );
}
