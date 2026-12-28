import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { vouchersApi } from '@/api/accounting';
import { VOUCHER_LABEL } from '@/components/accounting/logic';
import { VoucherLines } from '@/components/accounting/VoucherLines';
import { Badge, Card, KeyValue, Screen } from '@/components/ui';
import { formatDate } from '@/lib/utils';

/** Vouchers are append-only: a mistake is corrected with a new entry, so there is no edit or delete. */
export default function VoucherDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ queryKey: ['vouchers', id], queryFn: async () => (await vouchersApi.get(id)).data.data });
  const v = query.data;
  return (
    <Screen title={v?.voucher_number ?? 'Voucher'} loading={query.isPending} error={v ? null : query.error} refreshing={query.isRefetching} onRefresh={() => query.refetch()}>
      {v ? (
        <>
          <Card>
            <KeyValue label="Date" value={formatDate(v.voucher_date)} />
            <KeyValue label="Type" value={VOUCHER_LABEL[v.voucher_type] ?? v.voucher_type} />
            <KeyValue label="Entered" value={v.source === 'manual' ? 'By hand' : 'Automatically'} />
            <KeyValue label="Status" value={<Badge label={v.is_posted ? 'Posted' : 'Draft'} tone={v.is_posted ? 'success' : 'warning'} />} />
            {v.narration ? <KeyValue label="Narration" value={v.narration} /> : null}
          </Card>
          <VoucherLines title="Ledger entries" lines={v.lines ?? []} />
        </>
      ) : null}
    </Screen>
  );
}
