import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ledgersApi } from '@/api/accounting';
import { drCr } from '@/components/accounting/logic';
import { useLedgerBalance } from '@/components/accounting/queries';
import { Badge, Button, CanAccess, Card, confirm, KeyValue, Screen } from '@/components/ui';
import { toast } from '@/lib/toast';
import { formatDate } from '@/lib/utils';
import { useT } from '@/hooks/useT';

export default function LedgerDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['ledgers', id], queryFn: async () => (await ledgersApi.get(id)).data.data });
  const balance = useLedgerBalance(id);
  const remove = useMutation({
    mutationFn: () => ledgersApi.delete(id),
    onSuccess: () => {
      router.dismissTo('/accounting/ledgers');
      queryClient.invalidateQueries({ predicate: (q) => q.queryKey[1] !== id && q.queryKey[2] !== id }); // this ledger is gone
      toast.success(tr('Ledger deleted'));
    },
  });
  const l = query.data;
  const opening = Number(l?.opening_balance ?? 0) * (l?.opening_type === 'cr' ? -1 : 1);

  return (
    <Screen title={l?.name ?? tr('Ledger')} loading={query.isPending} error={query.data ? null : query.error} refreshing={query.isRefetching}
      onRefresh={() => { query.refetch(); balance.refetch(); }}>
      {l ? (
        <>
          <Card>
            <KeyValue bold label={tr('Current balance')} value={balance.data === undefined ? (balance.isError ? tr('Not available') : tr('Loading…')) : drCr(balance.data)} />
            <KeyValue label={tr('Group')} value={l.group?.name} />
            {l.alias ? <KeyValue label={tr('Alias')} value={l.alias} /> : null}
            <KeyValue label={tr('Opening balance')} value={drCr(opening)} />
            {l.opening_date ? <KeyValue label={tr('Opening date')} value={formatDate(`${l.opening_date.slice(0, 10)}T00:00:00`)} /> : null}
            <KeyValue label={tr('Bill-wise')} value={l.is_bill_wise ? tr('Yes') : tr('No')} />
            <KeyValue label={tr('Cost centre')} value={l.is_cost_center_applicable ? tr('Yes') : tr('No')} />
            <KeyValue label={tr('Manual entry')} value={l.allow_manual_entry ? tr('Allowed') : tr('Not allowed')} />
            {l.is_system ? <Badge label={tr('System')} /> : null}
          </Card>
          <Button title={tr('View transactions')} icon="list" onPress={() => router.push({ pathname: '/reports/account-books/ledger', params: { ledgerId: id } })} />
          <CanAccess permission="accounting.edit">
            <Button title={tr('Edit')} icon="edit-2" variant="secondary" style={{ marginTop: 10 }} onPress={() => router.push(`/accounting/ledgers/${id}/edit`)} />
          </CanAccess>
          {l.is_system ? null : (
            <CanAccess permission="accounting.delete">
              <Button title={tr('Delete')} icon="trash-2" variant="danger" style={{ marginTop: 10 }} loading={remove.isPending}
                onPress={() => confirm(tr('Delete {name}?', { name: l.name }), tr('Reports leave out deleted ledgers, so any entries posted to it will put them out of balance.'), tr('Delete'), () => remove.mutate())} />
            </CanAccess>
          )}
        </>
      ) : null}
    </Screen>
  );
}
