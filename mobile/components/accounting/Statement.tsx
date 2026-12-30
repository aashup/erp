import type { ReactNode } from 'react';
import { router } from 'expo-router';
import type { UseQueryResult } from '@tanstack/react-query';
import { Card, KeyValue, Message, Row, Txt } from '@/components/ui';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { BookLedgerInfo, LedgerTransactionRow, Voucher } from '@/types';
import { drCr, rowDate, sum, VOUCHER_LABEL } from './logic';
import { RangeBar, ReportList, type ReportRange } from './Report';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

export interface StatementData { ledger: BookLedgerInfo | null; /** oldest first */ rows: LedgerTransactionRow[]; closing: number }
export const voucherLabel = (type: string) => tr(VOUCHER_LABEL[type as Voucher['voucher_type']] ?? type);

/** Cash book, bank book and ledger: opening balance, each entry with its running balance, closing balance. */
export function Statement({ title, query, range, picker, noLedger }: {
  title: string; query: UseQueryResult<StatementData>; range: ReportRange; picker?: ReactNode; noLedger: string;
}) {
  const tr = useT();
  const ledger = query.data?.ledger;
  const rows = query.data?.rows ?? [];
  const closing = query.data?.closing ?? 0;
  const opening = ledger ? Number(ledger.opening_debit) - Number(ledger.opening_credit) : 0;
  const debit = sum(rows, (r) => r.debit);
  const credit = sum(rows, (r) => r.credit);
  // The API always opens with the year's balance, even when the dates start later
  const openingLabel = range.dates ? tr('Opening balance (start of year)') : tr('Opening balance');

  const print = () => (ledger ? {
    title: `${title}: ${ledger.name}`, subtitle: range.label, textColumns: 4,
    head: [tr('Date'), tr('Voucher'), tr('Type'), tr('Narration'), tr('Debit'), tr('Credit'), tr('Balance')],
    rows: [
      { bold: true, cells: ['', '', '', openingLabel, '', '', drCr(opening)] },
      ...rows.map((r) => ({ cells: [formatDate(rowDate(r.voucher_date)), r.voucher_number, voucherLabel(r.voucher_type), r.narration ?? '',
        Number(r.debit) ? formatCurrency(r.debit) : '', Number(r.credit) ? formatCurrency(r.credit) : '', drCr(Number(r.balance))] })),
      { bold: true, cells: ['', '', '', tr('Total'), formatCurrency(debit), formatCurrency(credit), ''] },
      { bold: true, cells: ['', '', '', tr('Closing balance'), '', '', drCr(closing)] },
    ],
  } : null);

  const waiting = query.fetchStatus === 'idle' && query.isPending; // no ledger chosen yet
  return (
    <ReportList title={title} query={waiting ? null : query} rows={ledger ? rows : []} keyOf={(r, i) => `${r.voucher_id}-${i}`}
      bar={<><RangeBar range={range} print={print} />{picker}</>}
      empty={<Message title={ledger ? tr('No transactions in this period') : noLedger} />}
      header={ledger ? (
        <Card title={ledger.name}>
          {ledger.group_name ? <Txt muted size={13}>{tr('Under {group_name}', { group_name: ledger.group_name })}</Txt> : null}
          <KeyValue label={openingLabel} value={drCr(opening)} />
          <KeyValue label={tr('Total debit')} value={formatCurrency(debit)} />
          <KeyValue label={tr('Total credit')} value={formatCurrency(credit)} />
          <KeyValue bold label={tr('Closing balance')} value={drCr(closing)} />
        </Card>
      ) : null}
      renderRow={(r) => (
        <Card onPress={() => router.push(`/accounting/vouchers/${r.voucher_id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{r.voucher_number}</Txt>
            <Txt bold>{Number(r.debit) ? tr('{amount} Dr', { amount: formatCurrency(Number(r.debit)) }) : tr('{amount} Cr', { amount: formatCurrency(Number(r.credit)) })}</Txt></Row>
          <Row><Txt muted size={13} style={{ flex: 1 }}>{formatDate(rowDate(r.voucher_date))} · {voucherLabel(r.voucher_type)}</Txt>
            <Txt muted size={13}>{tr('Balance {balance}', { balance: drCr(Number(r.balance)) })}</Txt></Row>
          {r.narration ? <Txt size={13} style={{ marginTop: 4 }}>{r.narration}</Txt> : null}
        </Card>
      )} />
  );
}

/** Open a ledger's transactions for the same period as the report it was tapped in. */
export function openStatement(id: string, range: ReportRange) {
  router.push({ pathname: '/reports/account-books/ledger', params: { ledgerId: id, ...range.dates } });
}
