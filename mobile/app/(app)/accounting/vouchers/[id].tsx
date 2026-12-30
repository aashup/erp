import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { vouchersApi } from '@/api/accounting';
import { VOUCHER_LABEL } from '@/components/accounting/logic';
import { VoucherLines } from '@/components/accounting/VoucherLines';
import { Badge, Card, KeyValue, Screen } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { useT } from '@/hooks/useT';

/** Vouchers are append-only: a mistake is corrected with a new entry, so there is no edit or delete. */
export default function VoucherDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ queryKey: ['vouchers', id], queryFn: async () => (await vouchersApi.get(id)).data.data });
  const v = query.data;
  return (
    <Screen title={v?.voucher_number ?? tr('Voucher')} loading={query.isPending} error={v ? null : query.error} refreshing={query.isRefetching} onRefresh={() => query.refetch()}>
      {v ? (
        <>
          <Card>
            <KeyValue label={tr('Date')} value={formatDate(v.voucher_date)} />
            <KeyValue label={tr('Type')} value={tr(VOUCHER_LABEL[v.voucher_type] ?? v.voucher_type)} />
            <KeyValue label={tr('Entered')} value={v.source === 'manual' ? tr('By hand') : tr('Automatically')} />
            <KeyValue label={tr('Status')} value={<Badge label={v.is_posted ? tr('Posted') : tr('Draft')} tone={v.is_posted ? 'success' : 'warning'} />} />
            {v.narration ? <KeyValue label={tr('Narration')} value={v.narration} /> : null}
          </Card>
          <VoucherLines title={tr('Ledger entries')} lines={v.lines ?? []} />
        </>
      ) : null}
    </Screen>
  );
}
