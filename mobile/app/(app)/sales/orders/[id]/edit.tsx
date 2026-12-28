import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { salesOrdersApi } from '@/api/sales';
import { OrderForm } from '@/components/sales/OrderForm';
import { Message, Screen } from '@/components/ui';

export default function EditOrderPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: order, isPending, error, refetch } = useQuery({
    queryKey: ['sales-orders', 'detail', id], queryFn: async () => (await salesOrdersApi.get(id)).data.data,
  });
  if (!order) return <Screen title="Edit order" loading={isPending} error={error} onRefresh={refetch} />;
  if (order.status !== 'draft') return <Screen title="Edit order"><Message title="Only draft orders can be edited" /></Screen>;
  return <OrderForm order={order} />;
}
