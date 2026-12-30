import { ScrollView, View } from 'react-native';
import { Button, CanAccess, Card, KeyValue, Txt } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import type { SavedBill } from './usePosCart';
import { useSlipPrinter } from './useSlipPrinter';
import { useT } from '@/hooks/useT';

/** Shown after a bill is taken, until the next one is started. */
export function SavedBillView({ bill, onNext }: { bill: SavedBill; onNext: () => void }) {
  const tr = useT();
  const colors = useColors();
  const { busy, print, printProvisional, share } = useSlipPrinter();
  // Once the bill has been sent, its real slip can be printed by id
  const waiting = useOutboxStore((s) => s.entries.find((e) => e.id === bill.id));
  const { payload, invoice } = bill;
  const change = 'change_amount' in payload ? payload.change_amount : 0;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, flexGrow: 1, justifyContent: 'center' }}>
      <Card>
        <Txt bold size={20} color={waiting ? colors.warning : colors.success} style={{ textAlign: 'center' }}>
          {waiting ? tr('Saved on this phone') : invoice ? tr('Bill {invoice_number} saved', { invoice_number: invoice.invoice_number }) : tr('Bill sent to the server')}
        </Txt>
        {waiting ? (
          <Txt muted style={{ textAlign: 'center', marginTop: 4 }}>
            {waiting.status === 'rejected' ? tr('The server did not accept it: {error}. Open Sync from the menu to try again.', { error: waiting.error }) : tr('It will be sent when you\'re back online, and gets its invoice number then.')}
          </Txt>
        ) : null}
        <View style={{ marginTop: 16 }}>
          <KeyValue label={tr('Customer')} value={bill.customer ?? tr('Walk-in Customer')} />
          <KeyValue bold label={tr('Amount')} value={formatCurrency(bill.net)} />
          {change > 0 ? <KeyValue bold label={tr('Change to return')} value={formatCurrency(change)} /> : null}
          {'post_payment' in payload ? <KeyValue label={tr('Payment')} value={tr('On credit')} /> : null}
        </View>
      </Card>
      <View style={{ gap: 10 }}>
        <Button title={tr('New bill')} icon="plus" onPress={onNext} />
        {waiting ? <Button title={tr('Print provisional slip')} icon="printer" variant="secondary" loading={!!busy} onPress={() => printProvisional(bill.id, payload, bill.customer)} />
          : <CanAccess permission="sales.view"><Button title={tr('Print slip')} icon="printer" variant="secondary" loading={!!busy} onPress={() => print(bill.id)} /></CanAccess>}
        {invoice ? <Button title={tr('Share on WhatsApp')} icon="message-circle" variant="secondary" onPress={() => share(invoice)} /> : null}
      </View>
    </ScrollView>
  );
}
