import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { rowDate } from '@/components/accounting/logic';
import { ExpandButtons, RangeBar, ReportList, useExpanded, useReportRange } from '@/components/accounting/Report';
import { voucherLabel } from '@/components/accounting/Statement';
import { Badge, Button, Card, KeyValue, Message, Row, Txt } from '@/components/ui';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useT } from '@/hooks/useT';

const amount = (n: number) => (Number(n) ? formatCurrency(Number(n)) : '');

export default function DayBook() {
  const tr = useT();
  const range = useReportRange();
  const { expanded, setExpanded, toggle } = useExpanded();
  const query = useQuery({ queryKey: ['accounting', 'day-book', ...range.key], queryFn: async () => (await reportsApi.dayBook(range.params)).data });
  const entries = query.data?.data ?? [];
  const summary = query.data?.summary;

  const print = () => (summary && entries.length ? {
    title: tr('Day book'), subtitle: range.label, textColumns: 4, head: [tr('Date'), tr('Voucher'), tr('Type'), tr('Particulars'), tr('Debit'), tr('Credit')],
    rows: [
      ...entries.flatMap((e) => [
        { bold: true, cells: [formatDate(rowDate(e.voucher_date)), e.voucher_number, voucherLabel(e.voucher_type), e.narration ?? '', amount(e.total_debit), amount(e.total_credit)] },
        ...e.lines.map((l) => ({ cells: ['', '', '', l.narration ? `${l.ledger_name}: ${l.narration}` : l.ledger_name, amount(l.debit), amount(l.credit)] })),
      ]),
      { bold: true, cells: ['', '', '', tr('Grand total'), formatCurrency(Number(summary.total_debit)), formatCurrency(Number(summary.total_credit))] },
    ],
  } : null);

  return (
    <ReportList title={tr('Day book')} query={query} rows={entries} keyOf={(e) => e.voucher_id} empty={<Message title={tr('No vouchers in this period')} />}
      bar={<RangeBar range={range} print={print} />}
      header={entries.length && summary ? (
        <>
          <Card>
            <KeyValue label={tr('Vouchers')} value={entries.length} />
            <KeyValue bold label={tr('Total debit')} value={formatCurrency(Number(summary.total_debit))} />
            <KeyValue bold label={tr('Total credit')} value={formatCurrency(Number(summary.total_credit))} />
          </Card>
          <ExpandButtons onExpand={() => setExpanded(new Set(entries.map((e) => e.voucher_id)))} onCollapse={() => setExpanded(new Set())} />
        </>
      ) : null}
      renderRow={(e) => (
        <Card onPress={() => toggle(e.voucher_id)}>
          <Row><Txt bold style={{ flex: 1 }}>{e.voucher_number}</Txt><Txt bold>{formatCurrency(Number(e.total_debit))}</Txt></Row>
          <Row><Txt muted size={13}>{formatDate(rowDate(e.voucher_date))}</Txt><Badge label={voucherLabel(e.voucher_type)} /></Row>
          {e.narration ? <Txt size={13} style={{ marginTop: 4 }}>{e.narration}</Txt> : null}
          {expanded.has(e.voucher_id) ? (
            <>
              {e.lines.map((l, i) => <KeyValue key={i} label={l.ledger_name} value={Number(l.debit) ? tr('{debit} Dr', { debit: amount(l.debit) }) : tr('{credit} Cr', { credit: amount(l.credit) })} />)}
              <Button small variant="secondary" title={tr('Open voucher')} onPress={() => router.push(`/accounting/vouchers/${e.voucher_id}`)} />
            </>
          ) : null}
        </Card>
      )} />
  );
}
