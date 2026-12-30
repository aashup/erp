import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { salesInvoicesApi } from '@/api/sales';
import { InvoiceForm } from '@/components/sales/InvoiceForm';
import { Message, Screen } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function EditInvoicePage() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: invoice, isPending, error, refetch } = useQuery({
    queryKey: ['sales-invoices', 'detail', id], queryFn: async () => (await salesInvoicesApi.get(id)).data.data,
  });
  if (!invoice) return <Screen title={tr('Edit invoice')} loading={isPending} error={error} onRefresh={refetch} />;
  if (invoice.status !== 'draft') return <Screen title={tr('Edit invoice')}><Message title={tr('Only draft invoices can be edited')} /></Screen>;
  return <InvoiceForm invoice={invoice} />;
}
