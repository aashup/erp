import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ledgersApi } from '@/api/accounting';
import { LedgerForm } from '@/components/accounting/LedgerForm';
import { Screen } from '@/components/ui';

export default function EditLedger() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ queryKey: ['ledgers', id], queryFn: async () => (await ledgersApi.get(id)).data.data });
  return query.data ? <LedgerForm ledger={query.data} />
    : <Screen title="Edit ledger" loading={query.isPending} error={query.error} onRefresh={() => query.refetch()} />;
}
