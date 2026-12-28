import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { purchaseInvoicesApi } from '@/api/purchase';
import { InvoiceForm } from '@/components/purchase/InvoiceForm';
import { Message, Screen } from '@/components/ui';

export default function EditPurchaseInvoice() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ queryKey: ['purchase-invoices', id], queryFn: async () => (await purchaseInvoicesApi.get(id)).data.data });
  if (query.data?.status === 'draft') return <InvoiceForm invoice={query.data} />;
  return (
    <Screen title="Edit purchase invoice" loading={query.isPending} error={!query.data ? query.error : undefined} onRefresh={query.refetch}>
      <Message title="Only draft invoices can be edited" action="Go back" onAction={() => router.dismissTo(`/purchase/invoices/${id}`)} />
    </Screen>
  );
}
