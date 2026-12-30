import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { buildTree, flatten, groupIds, hasActivity, paise, sum, TYPES, type FlatNode, type TreeNode } from '@/components/accounting/logic';
import { ExpandButtons, RangeBar, ReportList, SectionTitle, TreeItem, useExpanded, useReportRange } from '@/components/accounting/Report';
import { openStatement } from '@/components/accounting/Statement';
import { Badge, Card, KeyValue, Message, Toggle } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { TrialBalanceRow } from '@/types';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

// Totals are kept in this order: opening Dr, Cr, transactions Dr, Cr, closing Dr, Cr
const amounts = (r: TrialBalanceRow) => [r.opening_debit, r.opening_credit, r.txn_debit, r.txn_credit, r.closing_debit, r.closing_credit];
const pair = (dr: number, cr: number) => [paise(dr) ? tr('{amount} Dr', { amount: formatCurrency(dr) }) : '', paise(cr) ? tr('{amount} Cr', { amount: formatCurrency(cr) }) : ''].filter(Boolean);
const cell = (n: number) => (paise(n) ? formatCurrency(n) : '-');

function detail([oDr, oCr, tDr, tCr]: number[]): string {
  const opening = pair(oDr, oCr).join(', ');
  const moved = pair(tDr, tCr).join(', ');
  return [opening && tr('Opening {opening}', { opening }), moved && tr('Transactions {moved}', { moved })].filter(Boolean).join(' · ');
}

type Item = { section: string; nodes: TreeNode<TrialBalanceRow>[] } | FlatNode<TrialBalanceRow>;

export default function TrialBalance() {
  const tr = useT();
  const range = useReportRange();
  const [hideZero, setHideZero] = useState(true);
  const { expanded, setExpanded, toggle } = useExpanded();
  const query = useQuery({ queryKey: ['accounting', 'trial-balance', ...range.key], queryFn: async () => (await reportsApi.trialBalance(range.params)).data });
  const rows = query.data?.data;
  const summary = query.data?.summary;
  const sections = useMemo(() => TYPES.map(({ type, label }) => ({ section: tr(label), nodes: buildTree((rows ?? []).filter((r) => r.type === type), amounts) })), [rows, tr]);
  const shown = sections.filter((s) => s.nodes.length && (!hideZero || s.nodes.some(hasActivity)));
  const items: Item[] = shown.flatMap((s) => [s, ...flatten(s.nodes, hideZero, expanded)]);
  const all = sections.flatMap((s) => s.nodes);
  const total = (i: number) => sum(all, (n) => n.totals[i]);
  const difference = Number(summary?.difference ?? 0);

  const print = () => (summary && shown.length ? {
    title: tr('Trial balance'), subtitle: range.label, textColumns: 1,
    head: [tr('Account'), tr('Opening Dr'), tr('Opening Cr'), tr('Debit'), tr('Credit'), tr('Closing Dr'), tr('Closing Cr')],
    rows: [
      ...shown.flatMap((s) => [
        { bold: true, cells: [s.section, ...[0, 1, 2, 3, 4, 5].map((i) => cell(sum(s.nodes, (n) => n.totals[i])))] },
        ...flatten(s.nodes, hideZero).map(({ node, depth }) => ({ bold: node.row.is_group, indent: depth + 1, cells: [node.row.name, ...node.totals.map(cell)] })),
      ]),
      { bold: true, cells: [tr('Grand total'), ...[0, 1, 2, 3].map((i) => cell(total(i))), cell(Number(summary.total_debit)), cell(Number(summary.total_credit))] },
    ],
  } : null);

  return (
    <ReportList title={tr('Trial balance')} query={query} rows={items} keyOf={(i) => ('section' in i ? i.section : i.node.row.account_id)}
      bar={<RangeBar range={range} print={print} filters={<Toggle label={tr('Hide zero-balance accounts')} hint={tr('Hide groups and ledgers with no activity')} value={hideZero} onChange={setHideZero} />} />}
      header={shown.length && summary ? (
        <>
          <Card>
            <KeyValue bold label={tr('Closing debit')} value={formatCurrency(Number(summary.total_debit))} />
            <KeyValue bold label={tr('Closing credit')} value={formatCurrency(Number(summary.total_credit))} />
            <Badge tone={difference ? 'warning' : 'success'}
              label={difference ? tr('Difference {amount} ({difference} side exceeds)', { amount: formatCurrency(Math.abs(difference)), difference: difference > 0 ? tr('Dr') : tr('Cr') }) : tr('Total debit equals total credit')} />
          </Card>
          <ExpandButtons onExpand={() => setExpanded(new Set(groupIds(all)))} onCollapse={() => setExpanded(new Set())} />
        </>
      ) : null}
      empty={rows?.length ? (
        <Message title={tr('All accounts have zero balance {range}', { range: range.dates ? tr('in the selected period') : tr('for {range}', { range: range.label }) })}
          detail={tr('No transactions may have been posted in this period, or the wrong financial year is selected.')}
          action={tr('Show all accounts')} onAction={() => setHideZero(false)} />
      ) : <Message title={tr('No accounts found')} detail={tr('Set up your chart of accounts and post some transactions.')} />}
      renderRow={(item) => {
        if ('section' in item) return <SectionTitle title={item.section} amounts={pair(sum(item.nodes, (n) => n.totals[4]), sum(item.nodes, (n) => n.totals[5]))} />;
        const { row, totals } = item.node;
        const closing = pair(totals[4], totals[5]);
        return (
          <TreeItem item={item} expanded={expanded.has(row.account_id)} amounts={closing.length ? closing : ['-']} detail={detail(totals)}
            onPress={() => (row.is_group ? toggle(row.account_id) : openStatement(row.account_id, range))} />
        );
      }} />
  );
}
