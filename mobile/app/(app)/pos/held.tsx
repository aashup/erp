import { useState } from 'react';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { posApi } from '@/api/pos';
import { usePosCart } from '@/components/pos/usePosCart';
import { Button, CanAccess, Card, Message, Row, Screen, Txt, confirm } from '@/components/ui';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { usePermissions } from '@/hooks/usePermissions';
import { isOffline } from '@/lib/axios';
import { newId } from '@/lib/outbox';
import { cartFromHeld, WALK_IN } from '@/lib/pos';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { SalesInvoice } from '@/types';
import { useT } from '@/hooks/useT';

export default function HeldBillsPage() {
  const tr = useT();
  const online = useOnlineStatus();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: bills = [], isPending, error, refetch, isRefetching } = useQuery({
    queryKey: ['pos', 'held'], queryFn: async () => (await posApi.getHeld()).data.data, enabled: online && hasPermission('pos.view'),
  });

  /** Removes the bill from the server, then runs `done`. The API client shows any refusal. */
  const remove = async (bill: SalesInvoice, done: (sure: boolean) => void) => {
    setBusy(bill.id);
    try {
      await posApi.deleteHeld(bill.id);
      done(true);
    } catch (e) {
      if (isOffline(e)) done(false);
    } finally {
      setBusy(null);
      queryClient.invalidateQueries({ queryKey: ['pos', 'held'] });
    }
  };

  const resume = (bill: SalesInvoice) => remove(bill, (sure) => {
    usePosCart.getState().load(cartFromHeld(bill, newId));
    if (sure) toast.success(tr('Bill resumed'));
    // The server may have removed it before the connection dropped, so the bill must not be lost here
    else toast.error(tr('Bill resumed, but the server did not answer. If it is still in Held bills later, delete it there.'));
    router.dismissTo('/pos');
  });
  const askResume = (bill: SalesInvoice) => (usePosCart.getState().lines.length
    ? confirm(tr('Replace the current bill?'), tr('The items on the bill you are making will be removed.'), tr('Replace'), () => { resume(bill); })
    : resume(bill));

  if (!hasPermission('pos.view')) return <Screen title={tr('Held bills')}><Message title={tr('You do not have access to POS')} /></Screen>;
  if (!online) return <Screen title={tr('Held bills')}><Message title={tr('Held bills need a connection')} detail={tr('They are kept on the server so that any phone or computer can open them.')} /></Screen>;
  return (
    <Screen title={tr('Held bills')} loading={isPending} error={error} onRefresh={refetch} refreshing={isRefetching}>
      {!bills.length ? <Message title={tr('No held bills')} /> : null}
      {bills.map((bill) => (
        <Card key={bill.id}>
          <Row><Txt bold style={{ flex: 1 }}>{bill.party?.name ?? WALK_IN}</Txt><Txt bold>{formatCurrency(Number(bill.grand_total))}</Txt></Row>
          <Txt muted size={13}>{bill.invoice_number}, {formatDate(bill.invoice_date)}, {bill.lines?.length ?? 0} {bill.lines?.length === 1 ? 'item' : 'items'}</Txt>
          <CanAccess permission="pos.create">
            <Button small style={{ marginTop: 10 }} title={tr('Resume')} loading={busy === bill.id} disabled={!!busy} onPress={() => askResume(bill)} />
          </CanAccess>
          {hasPermission('pos.create') || hasPermission('pos.delete') ? (
            <Button small style={{ marginTop: 8 }} title={tr('Delete')} variant="secondary" disabled={!!busy}
              onPress={() => confirm(tr('Delete this held bill?'), tr('{invoice_number} cannot be brought back.', { invoice_number: bill.invoice_number }), tr('Delete'), () => { remove(bill, (sure) => { if (sure) toast.success(tr('Held bill deleted')); }); })} />
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
