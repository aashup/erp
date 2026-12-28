import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { salesInvoicesApi } from '@/api/sales';
import { InvoiceForm } from '@/components/sales/InvoiceForm';
import { Message, Screen } from '@/components/ui';

export default function EditInvoicePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: invoice, isPending, error, refetch } = useQuery({
    queryKey: ['sales-invoices', 'detail', id], queryFn: async () => (await salesInvoicesApi.get(id)).data.data,
  });
  if (!invoice) return <Screen title="Edit invoice" loading={isPending} error={error} onRefresh={refetch} />;
  if (invoice.status !== 'draft') return <Screen title="Edit invoice"><Message title="Only draft invoices can be edited" /></Screen>;
  return <InvoiceForm invoice={invoice} />;
}
