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
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const TYPE = { customer: msg('Customer'), vendor: msg('Vendor'), both: msg('Customer and vendor') };

export default function PartyDetail() {
  const tr = useT();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { data: party, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['parties', id], queryFn: async () => (await partiesApi.get(id)).data.data });
  const balance = useQuery({ queryKey: ['parties', id, 'balance'], queryFn: async () => (await partiesApi.balance(id)).data.data });
  const remove = useMutation({
    mutationFn: () => partiesApi.delete(id),
    onSuccess: () => { toast.success(tr('Party deleted')); leave(router, '/parties'); refresh(); },
  });
  const opening = Number(party?.opening_balance ?? 0);

  return (
    <Screen title={party?.name ?? tr('Party')} loading={isPending} error={party ? null : error} refreshing={isRefetching} onRefresh={() => { refetch(); balance.refetch(); }}>
      {party ? (
        <>
          <Card>
            <Txt muted size={13}>{tr('Balance')}</Txt>
            {balance.data ? (
              <>
                <Txt bold size={24}>{formatCurrency(Number(balance.data.balance_abs))} {Number(balance.data.balance_abs) ? (balance.data.type === 'dr' ? tr('Dr') : tr('Cr')) : ''}</Txt>
                <Txt muted>{!Number(balance.data.balance_abs) ? tr('Settled') : balance.data.type === 'dr' ? tr('They owe us') : tr('We owe them')}</Txt>
              </>
            ) : <Txt color={balance.error ? colors.danger : colors.muted}>{balance.error ? errorMessage(balance.error) : tr('Loading…')}</Txt>}
          </Card>
          <Card>
            <KeyValue label={tr('Type')} value={tr(TYPE[party.type])} />
            <KeyValue label={tr('Status')} value={party.is_active ? tr('Active') : tr('Inactive')} />
            <KeyValue label={tr('Phone')} value={party.phone} />
            <KeyValue label={tr('Email')} value={party.email} />
            <KeyValue label={tr('Contact person')} value={party.contact_person} />
            <KeyValue label={tr('GSTIN')} value={party.gstin} />
            <KeyValue label={tr('PAN')} value={party.pan} />
            <KeyValue label={tr('Address')} value={[party.address, party.city, tr(stateName(party.state_code) ?? party.state ?? ''), party.pincode].filter(Boolean).join(', ') || null} />
            <KeyValue label={tr('Credit limit')} value={Number(party.credit_limit) ? formatCurrency(Number(party.credit_limit)) : null} />
            <KeyValue label={tr('Opening balance')} value={opening ? `${formatCurrency(opening)} ${party.balance_type === 'cr' ? tr('Cr') : tr('Dr')}` : null} />
          </Card>
          <Row>
            <CanAccess permission="party.edit"><Button style={{ flex: 1 }} icon="edit-2" title={tr('Edit')} onPress={() => router.push(`/parties/${id}/edit`)} /></CanAccess>
            <CanAccess permission="party.delete">
              <Button style={{ flex: 1 }} icon="trash-2" variant="danger" title={tr('Delete')} loading={remove.isPending}
                onPress={() => confirm(tr('Delete {name}?', { name: party.name }), tr('This party will no longer be available for new documents.'), tr('Delete'), () => remove.mutate())} />
            </CanAccess>
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
