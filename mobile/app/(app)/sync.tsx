import { Button, Card, KeyValue, Row, Badge, Message, Screen, Txt, confirm } from '@/components/ui';
import { useSync } from '@/hooks/useSync';
import { discardEntry, retryRejected, useOutboxStore, type OutboxKind } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate, formatTime } from '@/lib/utils';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const KIND: Record<OutboxKind, string> = {
  'pos-checkout': msg('POS bill'), 'sales-invoice': msg('Sales invoice'), 'purchase-invoice': msg('Purchase invoice'), 'payment-receipt': msg('Payment or receipt'),
};

export default function SyncPage() {
  const tr = useT();
  const colors = useColors();
  const { sync, running, lastSyncedAt, error } = useSync();
  const entries = useOutboxStore((s) => s.entries);
  return (
    <Screen title={tr('Sync')} footer={<Button title={tr('Sync now')} icon="refresh-cw" loading={running} onPress={sync} />}>
      <Card>
        <KeyValue label={tr('Last synced')} value={lastSyncedAt ? formatTime(lastSyncedAt) : tr('Not since the app was opened')} />
        {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      </Card>
      {!entries.length ? <Message title={tr('Everything is sent')} detail={tr('Bills saved without a connection wait here until they reach the server.')} /> : null}
      {entries.map((e) => (
        <Card key={e.id}>
          <Row><Txt bold>{tr(KIND[e.kind])}</Txt><Badge label={e.status === 'rejected' ? tr('Not accepted') : tr('Waiting')} tone={e.status === 'rejected' ? 'danger' : 'warning'} /></Row>
          <Row><Txt style={{ flex: 1 }}>{e.summary.title}</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
          <Txt muted size={13}>{tr('Saved {created_at}, {created_at2}', { created_at: formatDate(e.created_at), created_at2: formatTime(e.created_at) })}</Txt>
          {e.error ? <Txt color={colors.danger} style={{ marginTop: 6 }}>{e.error}</Txt> : null}
          {e.status === 'rejected' ? (
            <Row style={{ marginTop: 10 }}>
              <Button small style={{ flex: 1 }} title={tr('Try again')} onPress={async () => { await retryRejected(e.id); sync(); }} />
              <Button small style={{ flex: 1 }} variant="danger" title={tr('Delete')}
                onPress={() => confirm(tr('Delete this document?'), tr('{title} was never saved on the server. Deleting it cannot be undone.', { title: e.summary.title }), tr('Delete'), () => { discardEntry(e.id); })} />
            </Row>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
