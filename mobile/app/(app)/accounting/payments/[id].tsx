import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentReceiptsApi } from '@/api/accounting';
import { MODES } from '@/components/accounting/logic';
import { VoucherLines } from '@/components/accounting/VoucherLines';
import { Button, CanAccess, Card, confirm, KeyValue, Loading, Message, Screen } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';

export default function PaymentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['payment-receipts', id], queryFn: async () => (await paymentReceiptsApi.get(id)).data.data });
  const journal = useQuery({ queryKey: ['payment-receipts', id, 'journal'], queryFn: async () => (await paymentReceiptsApi.journal(id)).data.data });
  const remove = useMutation({
    mutationFn: () => paymentReceiptsApi.delete(id),
    onSuccess: () => {
      router.dismissTo('/accounting/payments');
      queryClient.invalidateQueries({ predicate: (q) => q.queryKey[1] !== id }); // this one is gone
      toast.success('Deleted');
    },
  });
  const p = query.data;
  return (
    <Screen title={p?.receipt_number ?? 'Payment'} loading={query.isPending} error={p ? null : query.error} refreshing={query.isRefetching}
      onRefresh={() => { query.refetch(); journal.refetch(); }}>
      {p ? (
        <>
          <Card title={p.type === 'payment' ? 'Payment' : 'Receipt'}>
            <KeyValue bold label="Amount" value={formatCurrency(Number(p.amount))} />
            <KeyValue label="Party" value={p.party?.name} />
            <KeyValue label="Date" value={formatDate(p.receipt_date)} />
            <KeyValue label="Mode" value={MODES.find((m) => m.value === p.payment_mode)?.label ?? p.payment_mode} />
            {p.reference_number ? <KeyValue label="Reference" value={p.reference_number} /> : null}
            {p.bank_name ? <KeyValue label="Bank" value={p.bank_name} /> : null}
            {p.notes ? <KeyValue label="Notes" value={p.notes} /> : null}
          </Card>
          {journal.data ? <VoucherLines title={`Journal entry ${journal.data.voucher_number}`} lines={journal.data.lines ?? []} />
            : journal.isPending ? <Loading />
              : journal.isError ? <Message title="Could not load the journal entry" detail={errorMessage(journal.error)} action="Try again" onAction={() => journal.refetch()} />
                : <Message title="No journal entry was posted" detail="The accounts do not include this amount." />}
          <CanAccess permission="accounting.delete">
            <Button title="Delete" icon="trash-2" variant="danger" loading={remove.isPending}
              onPress={() => confirm(`Delete ${p.receipt_number}?`, 'This removes only the record. Its journal entry and any invoice payment it made stay as they are.', 'Delete', () => remove.mutate())} />
          </CanAccess>
        </>
      ) : null}
    </Screen>
  );
}
