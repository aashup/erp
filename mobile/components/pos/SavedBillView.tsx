import { ScrollView, View } from 'react-native';
import { Button, CanAccess, Card, KeyValue, Txt } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import type { SavedBill } from './usePosCart';
import { useSlipPrinter } from './useSlipPrinter';

/** Shown after a bill is taken, until the next one is started. */
export function SavedBillView({ bill, onNext }: { bill: SavedBill; onNext: () => void }) {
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
          {waiting ? 'Saved on this phone' : invoice ? `Bill ${invoice.invoice_number} saved` : 'Bill sent to the server'}
        </Txt>
        {waiting ? (
          <Txt muted style={{ textAlign: 'center', marginTop: 4 }}>
            {waiting.status === 'rejected' ? `The server did not accept it: ${waiting.error}. Open Sync from the menu to try again.` : "It will be sent when you're back online, and gets its invoice number then."}
          </Txt>
        ) : null}
        <View style={{ marginTop: 16 }}>
          <KeyValue label="Customer" value={bill.customer ?? 'Walk-in Customer'} />
          <KeyValue bold label="Amount" value={formatCurrency(bill.net)} />
          {change > 0 ? <KeyValue bold label="Change to return" value={formatCurrency(change)} /> : null}
          {'post_payment' in payload ? <KeyValue label="Payment" value="On credit" /> : null}
        </View>
      </Card>
      <View style={{ gap: 10 }}>
        <Button title="New bill" icon="plus" onPress={onNext} />
        {waiting ? <Button title="Print provisional slip" icon="printer" variant="secondary" loading={!!busy} onPress={() => printProvisional(bill.id, payload, bill.customer)} />
          : <CanAccess permission="sales.view"><Button title="Print slip" icon="printer" variant="secondary" loading={!!busy} onPress={() => print(bill.id)} /></CanAccess>}
        {invoice ? <Button title="Share on WhatsApp" icon="message-circle" variant="secondary" onPress={() => share(invoice)} /> : null}
      </View>
    </ScrollView>
  );
}
