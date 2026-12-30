import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { partiesApi } from '@/api/parties';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { stateName } from '@/components/parties/states';
import { Button, CanAccess, Card, KeyValue, Row, Screen, Txt, confirm } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency } from '@/lib/utils';

const TYPE = { customer: 'Customer', vendor: 'Vendor', both: 'Customer and vendor' };

export default function PartyDetail() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { data: party, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['parties', id], queryFn: async () => (await partiesApi.get(id)).data.data });
  const balance = useQuery({ queryKey: ['parties', id, 'balance'], queryFn: async () => (await partiesApi.balance(id)).data.data });
  const remove = useMutation({
    mutationFn: () => partiesApi.delete(id),
    onSuccess: () => { toast.success('Party deleted'); leave(router, '/parties'); refresh(); },
  });
  const opening = Number(party?.opening_balance ?? 0);

  return (
    <Screen title={party?.name ?? 'Party'} loading={isPending} error={party ? null : error} refreshing={isRefetching} onRefresh={() => { refetch(); balance.refetch(); }}>
      {party ? (
        <>
          <Card>
            <Txt muted size={13}>Balance</Txt>
            {balance.data ? (
              <>
                <Txt bold size={24}>{formatCurrency(Number(balance.data.balance_abs))} {Number(balance.data.balance_abs) ? (balance.data.type === 'dr' ? 'Dr' : 'Cr') : ''}</Txt>
                <Txt muted>{!Number(balance.data.balance_abs) ? 'Settled' : balance.data.type === 'dr' ? 'They owe us' : 'We owe them'}</Txt>
              </>
            ) : <Txt color={balance.error ? colors.danger : colors.muted}>{balance.error ? errorMessage(balance.error) : 'Loading…'}</Txt>}
          </Card>
          <Card>
            <KeyValue label="Type" value={TYPE[party.type]} />
            <KeyValue label="Status" value={party.is_active ? 'Active' : 'Inactive'} />
            <KeyValue label="Phone" value={party.phone} />
            <KeyValue label="Email" value={party.email} />
            <KeyValue label="Contact person" value={party.contact_person} />
            <KeyValue label="GSTIN" value={party.gstin} />
            <KeyValue label="PAN" value={party.pan} />
            <KeyValue label="Address" value={[party.address, party.city, stateName(party.state_code) ?? party.state, party.pincode].filter(Boolean).join(', ') || null} />
            <KeyValue label="Credit limit" value={Number(party.credit_limit) ? formatCurrency(Number(party.credit_limit)) : null} />
            <KeyValue label="Opening balance" value={opening ? `${formatCurrency(opening)} ${party.balance_type === 'cr' ? 'Cr' : 'Dr'}` : null} />
          </Card>
          <Row>
            <CanAccess permission="party.edit"><Button style={{ flex: 1 }} icon="edit-2" title="Edit" onPress={() => router.push(`/parties/${id}/edit`)} /></CanAccess>
            <CanAccess permission="party.delete">
              <Button style={{ flex: 1 }} icon="trash-2" variant="danger" title="Delete" loading={remove.isPending}
                onPress={() => confirm(`Delete ${party.name}?`, 'This party will no longer be available for new documents.', 'Delete', () => remove.mutate())} />
            </CanAccess>
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
