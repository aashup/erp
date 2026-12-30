import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { salesOrdersApi } from '@/api/sales';
import { OrderForm } from '@/components/sales/OrderForm';
import { Message, Screen } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function EditOrderPage() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: order, isPending, error, refetch } = useQuery({
    queryKey: ['sales-orders', 'detail', id], queryFn: async () => (await salesOrdersApi.get(id)).data.data,
  });
  if (!order) return <Screen title={tr('Edit order')} loading={isPending} error={error} onRefresh={refetch} />;
  if (order.status !== 'draft') return <Screen title={tr('Edit order')}><Message title={tr('Only draft orders can be edited')} /></Screen>;
  return <OrderForm order={order} />;
}
