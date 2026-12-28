import { useState } from 'react';
import { router } from 'expo-router';
import { purchaseOrdersApi } from '@/api/purchase';
import { filterParams, ListFilters, noFilters } from '@/components/purchase/ListFilters';
import { ORDER_STATUS } from '@/components/purchase/shared';
import { Badge, CanAccess, Card, IconButton, ListScreen, Row, Txt } from '@/components/ui';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { PurchaseOrder } from '@/types';

const SORTS = [
  { value: 'po_date:asc', label: 'Oldest first' },
  { value: 'po_number:desc', label: 'Order number' },
  { value: 'grand_total:desc', label: 'Highest amount' },
  { value: 'grand_total:asc', label: 'Lowest amount' },
];

export default function PurchaseOrders() {
  const [filters, setFilters] = useState(noFilters);
  return (
    <ListScreen<PurchaseOrder> title="Purchase orders" queryKey="purchase-orders" fetch={purchaseOrdersApi.list} params={filterParams(filters)}
      searchPlaceholder="Search by order number" emptyText="No purchase orders found"
      headerRight={() => <CanAccess permission="purchase.create"><IconButton icon="plus" label="New purchase order" onPress={() => router.push('/purchase/orders/new')} /></CanAccess>}
      header={<ListFilters filters={filters} onChange={setFilters} statuses={ORDER_STATUS} sorts={SORTS} />}
      renderItem={(o) => (
        <Card onPress={() => router.push(`/purchase/orders/${o.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{o.party?.name ?? 'Vendor'}</Txt><Txt bold>{formatCurrency(Number(o.grand_total))}</Txt></Row>
          <Row style={{ marginTop: 6 }}><Txt muted size={13} style={{ flex: 1 }}>{o.po_number}, {formatDate(o.po_date)}</Txt><Badge {...ORDER_STATUS[o.status]} /></Row>
        </Card>
      )} />
  );
}
