import { ScrollView } from 'react-native';
import { salesInvoicesApi } from '@/api/sales';
import { useSlipPrinter } from '@/components/pos/useSlipPrinter';
import { Badge, Button, Card, ListScreen, Message, Row, Screen, Txt } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useOutboxStore } from '@/lib/outbox';
import { WALK_IN, type CheckoutPayload } from '@/lib/pos';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useT } from '@/hooks/useT';

const CONFIRMED = { status: 'confirmed' };

export default function RecentBillsPage() {
  const tr = useT();
  const { hasPermission } = usePermissions();
  const { busy, print, printProvisional, share } = useSlipPrinter();
  const entries = useOutboxStore((s) => s.entries);
  const unsent = entries.filter((e) => e.kind === 'pos-checkout').reverse();
  if (!hasPermission('sales.view')) return <Screen title={tr('Recent bills')}><Message title={tr('You do not have access to bills')} /></Screen>;

  return (
    <ListScreen title={tr('Recent bills')} queryKey="sales-invoices" fetch={salesInvoicesApi.list} params={CONFIRMED} searchPlaceholder={tr('Search by bill number')} emptyText={tr('No bills yet')}
      header={unsent.length ? (
        <ScrollView style={{ maxHeight: 240, marginBottom: 8 }}>
          {unsent.map((e) => (
            <Card key={e.id}>
              <Row><Txt bold style={{ flex: 1 }}>{e.summary.title}</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
              <Badge label={tr('Not sent yet')} tone="warning" />
              <Button small style={{ marginTop: 10 }} variant="secondary" icon="printer" title={tr('Print provisional slip')} loading={busy === e.id}
                onPress={() => printProvisional(e.id, e.payload as unknown as CheckoutPayload, e.summary.title)} />
            </Card>
          ))}
        </ScrollView>
      ) : undefined}
      renderItem={(bill) => (
        <Card>
          <Row><Txt bold style={{ flex: 1 }}>{bill.invoice_number}</Txt><Txt bold>{formatCurrency(Number(bill.grand_total))}</Txt></Row>
          <Txt muted size={13}>{bill.party?.name ?? WALK_IN}, {formatDate(bill.invoice_date)}</Txt>
          <Row style={{ marginTop: 10 }}>
            <Button small style={{ flex: 1 }} variant="secondary" icon="printer" title={tr('Print')} loading={busy === bill.id} onPress={() => print(bill.id)} />
            <Button small style={{ flex: 1 }} variant="secondary" icon="message-circle" title={tr('WhatsApp')} onPress={() => share(bill)} />
          </Row>
        </Card>
      )} />
  );
}
