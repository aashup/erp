import { useState } from 'react';
import { router } from 'expo-router';
import { paymentReceiptsApi } from '@/api/accounting';
import { Badge, CanAccess, Card, IconButton, ListScreen, Row, Segmented, Txt } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { PaymentReceipt } from '@/types';
import { useT } from '@/hooks/useT';

type Filter = 'all' | PaymentReceipt['type'];

export default function Payments() {
  const tr = useT();
  const colors = useColors();
  const [type, setType] = useState<Filter>('all');
  const unsent = useOutboxStore((s) => s.entries).filter((e) => e.kind === 'payment-receipt' && (type === 'all' || e.payload.type === type));
  return (
    <ListScreen<PaymentReceipt> title={tr('Payments & receipts')} queryKey="payment-receipts" fetch={paymentReceiptsApi.list} params={type === 'all' ? undefined : { type }}
      searchPlaceholder={tr('Search number')} emptyText={tr('No payments or receipts yet')}
      headerRight={() => <CanAccess permission="accounting.create"><IconButton icon="plus" label={tr('New payment or receipt')} color={colors.primary} onPress={() => router.push('/accounting/payments/new')} /></CanAccess>}
      header={(
        <>
          <Segmented<Filter> value={type} onChange={setType} options={[{ value: 'all', label: tr('All') }, { value: 'payment', label: tr('Payments') }, { value: 'receipt', label: tr('Receipts') }]} />
          {unsent.map((e) => (
            <Card key={e.id} onPress={() => router.push('/sync')}>
              <Row><Txt bold style={{ flex: 1 }}>{e.summary.title}</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
              <Row><Txt muted size={13}>{formatDate(e.summary.date)}</Txt>
                <Badge label={e.status === 'rejected' ? tr('Not accepted') : tr('Waiting to be sent')} tone={e.status === 'rejected' ? 'danger' : 'warning'} /></Row>
            </Card>
          ))}
        </>
      )}
      renderItem={(p) => (
        <Card onPress={() => router.push(`/accounting/payments/${p.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{p.party?.name ?? tr('Deleted party')}</Txt><Txt bold>{formatCurrency(Number(p.amount))}</Txt></Row>
          <Row><Txt muted size={13} style={{ flex: 1 }}>{p.receipt_number} · {formatDate(p.receipt_date)} · {tr(p.payment_mode.toUpperCase())}</Txt>
            <Badge label={p.type === 'receipt' ? tr('Receipt') : tr('Payment')} tone={p.type === 'receipt' ? 'success' : 'primary'} /></Row>
        </Card>
      )} />
  );
}
