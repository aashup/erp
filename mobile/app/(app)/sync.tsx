import { Button, Card, KeyValue, Row, Badge, Message, Screen, Txt, confirm } from '@/components/ui';
import { useSync } from '@/hooks/useSync';
import { discardEntry, retryRejected, useOutboxStore, type OutboxKind } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate, formatTime } from '@/lib/utils';

const KIND: Record<OutboxKind, string> = {
  'pos-checkout': 'POS bill', 'sales-invoice': 'Sales invoice', 'purchase-invoice': 'Purchase invoice', 'payment-receipt': 'Payment or receipt',
};

export default function SyncPage() {
  const colors = useColors();
  const { sync, running, lastSyncedAt, error } = useSync();
  const entries = useOutboxStore((s) => s.entries);
  return (
    <Screen title="Sync" footer={<Button title="Sync now" icon="refresh-cw" loading={running} onPress={sync} />}>
      <Card>
        <KeyValue label="Last synced" value={lastSyncedAt ? formatTime(lastSyncedAt) : 'Not since the app was opened'} />
        {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      </Card>
      {!entries.length ? <Message title="Everything is sent" detail="Bills saved without a connection wait here until they reach the server." /> : null}
      {entries.map((e) => (
        <Card key={e.id}>
          <Row><Txt bold>{KIND[e.kind]}</Txt><Badge label={e.status === 'rejected' ? 'Not accepted' : 'Waiting'} tone={e.status === 'rejected' ? 'danger' : 'warning'} /></Row>
          <Row><Txt style={{ flex: 1 }}>{e.summary.title}</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
          <Txt muted size={13}>Saved {formatDate(e.created_at)}, {formatTime(e.created_at)}</Txt>
          {e.error ? <Txt color={colors.danger} style={{ marginTop: 6 }}>{e.error}</Txt> : null}
          {e.status === 'rejected' ? (
            <Row style={{ marginTop: 10 }}>
              <Button small style={{ flex: 1 }} title="Try again" onPress={async () => { await retryRejected(e.id); sync(); }} />
              <Button small style={{ flex: 1 }} variant="danger" title="Delete"
                onPress={() => confirm('Delete this document?', `${e.summary.title} was never saved on the server. Deleting it cannot be undone.`, 'Delete', () => { discardEntry(e.id); })} />
            </Row>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
