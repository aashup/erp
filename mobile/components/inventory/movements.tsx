import { useQuery } from '@tanstack/react-query';
import { stockLedgerApi } from '@/api/inventory';
import { Badge, Card, Message, Row, Txt, type Tone } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { StockLedgerEntry } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

export type Movement = StockLedgerEntry & { date?: string };

const TYPES: Record<StockLedgerEntry['type'], { label: string; tone: Tone }> = {
  purchase: { label: msg('Purchase'), tone: 'primary' }, purchase_return: { label: msg('Purchase return'), tone: 'danger' },
  sale: { label: msg('Sale'), tone: 'success' }, sale_return: { label: msg('Sale return'), tone: 'warning' },
  transfer_in: { label: msg('Transfer in'), tone: 'primary' }, transfer_out: { label: msg('Transfer out'), tone: 'warning' },
  adjustment: { label: msg('Adjustment'), tone: 'neutral' }, opening: { label: msg('Opening'), tone: 'neutral' },
};
export const TYPE_OPTIONS = Object.entries(TYPES).map(([value, { label }]) => ({ value, label }));

/** The document's date, which is what the API sorts and filters by. */
export const movementDate = (m: Movement) => m.date ?? m.created_at;

export function MovementCard({ movement: m, balance, showItem = true }: { movement: Movement; balance?: number; showItem?: boolean }) {
  const tr = useT();
  const colors = useColors();
  const quantity = Number(m.quantity);
  const type = TYPES[m.type] ?? { label: m.type, tone: 'neutral' };
  return (
    <Card>
      <Row>
        <Txt bold style={{ flex: 1 }}>{showItem ? m.item?.name ?? tr('Deleted item') : formatDate(movementDate(m))}</Txt>
        <Badge {...type} />
      </Row>
      <Row>
        <Txt muted size={13} style={{ flex: 1 }}>
          {[showItem && formatDate(movementDate(m)), m.godown?.name, m.batch && tr('Batch {batch_number}', { batch_number: m.batch.batch_number })].filter(Boolean).join(' · ')}
        </Txt>
        <Txt bold color={quantity >= 0 ? colors.success : colors.danger}>{quantity > 0 ? '+' : ''}{quantity} {m.item?.unit ?? ''}</Txt>
      </Row>
      <Row>
        <Txt muted size={13} style={{ flex: 1 }}>@ {formatCurrency(Number(m.rate))} = {formatCurrency(Number(m.value))}</Txt>
        {balance === undefined ? null : <Txt size={13}>{tr('Balance {balance}', { balance })}</Txt>}
      </Row>
      {m.narration ? <Txt muted size={13}>{m.narration}</Txt> : null}
    </Card>
  );
}

/** The last ten movements of one type, under the form that makes them. */
export function RecentMovements({ type, title }: { type: 'adjustment' | 'transfer_out'; title: string }) {
  const tr = useT();
  const colors = useColors();
  const { data, error } = useQuery({
    queryKey: ['stock-ledger', 'recent', type],
    queryFn: async () => (await stockLedgerApi.list({ type, page: '1', per_page: '10' })).data.data,
  });
  return (
    <>
      <Txt bold style={{ marginTop: 20, marginBottom: 8 }}>{title}</Txt>
      {data?.map((m) => <MovementCard key={m.id} movement={m} />)}
      {data && !data.length ? <Message title={tr('Nothing recorded yet')} /> : null}
      {error && !data ? <Txt color={colors.danger}>{errorMessage(error)}</Txt> : null}
    </>
  );
}
