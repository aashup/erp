import { useMemo, useState, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Message, Toggle } from '@/components/ui';
import { buildTree, flatten, groupIds, signed, type FlatNode, type TreeRow } from './logic';
import { ExpandButtons, PlainRow, RangeBar, ReportList, SectionTitle, TreeItem, useExpanded, type ReportRange } from './Report';
import { openStatement } from './Statement';
import { useT } from '@/hooks/useT';

interface Extra { label: string; amount: number }
export interface Side<R extends TreeRow> {
  title: string; rows: R[];
  /** The first amount is the one shown. The others only decide whether an account has activity. */
  amounts: (row: R) => number[];
  before?: Extra[]; after?: Extra[]; total: number;
}
type Item<R extends TreeRow> = { title: string } | (Extra & { key: string; bold?: boolean }) | (FlatNode<R> & { key: string });

/** Profit & loss and balance sheet: two trees, one under the other, each with its total. */
export function TwoSided<R extends TreeRow>({ title, query, range, sides, summary, closing, empty }: {
  title: string; query: UseQueryResult<{ data: R[] }>; range: ReportRange; sides: Side<R>[];
  summary: ReactNode; /** Last line of the printout */ closing?: Extra; empty: string;
}) {
  const tr = useT();
  const [hideZero, setHideZero] = useState(true);
  const { expanded, setExpanded, toggle } = useExpanded();
  const data = query.data;
  // `sides` is rebuilt on every render but depends only on the loaded data
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trees = useMemo(() => sides.map((s) => ({ ...s, nodes: buildTree(s.rows, s.amounts) })), [data]);
  const hasRows = !!data?.data.length;

  const items: Item<R>[] = !hasRows ? [] : trees.flatMap((s) => [
    { title: s.title },
    ...(s.before ?? []).map((e) => ({ ...e, key: s.title + e.label })),
    ...flatten(s.nodes, hideZero, expanded).map((f) => ({ ...f, key: f.node.row.account_id })),
    ...(s.after ?? []).map((e) => ({ ...e, key: s.title + e.label })),
    { label: tr('Total {title}', { title: s.title.toLowerCase() }), amount: s.total, key: `${s.title}-total`, bold: true },
  ]);
  const print = () => (hasRows ? {
    title, subtitle: range.label, textColumns: 1, head: [tr('Particulars'), tr('Amount')],
    rows: [
      ...trees.flatMap((s) => [
        { bold: true, cells: [s.title, ''] },
        ...(s.before ?? []).map((e) => ({ indent: 1, cells: [e.label, signed(e.amount)] })),
        ...flatten(s.nodes, hideZero).map(({ node, depth }) => ({ bold: node.row.is_group, indent: depth + 1, cells: [node.row.name, signed(node.totals[0])] })),
        ...(s.after ?? []).map((e) => ({ indent: 1, cells: [e.label, signed(e.amount)] })),
        { bold: true, cells: [tr('Total {title}', { title: s.title.toLowerCase() }), signed(s.total)] },
      ]),
      ...(closing ? [{ bold: true, cells: [closing.label, signed(closing.amount)] }] : []),
    ],
  } : null);

  return (
    <ReportList title={title} query={query} rows={items} keyOf={(i) => ('title' in i ? i.title : i.key)} empty={<Message title={empty} />}
      bar={<RangeBar range={range} print={print} filters={<Toggle label={tr('Hide zero-balance accounts')} hint={tr('Hide groups and ledgers with no activity')} value={hideZero} onChange={setHideZero} />} />}
      header={hasRows ? (
        <>{summary}<ExpandButtons onExpand={() => setExpanded(new Set(trees.flatMap((s) => groupIds(s.nodes))))} onCollapse={() => setExpanded(new Set())} /></>
      ) : null}
      renderRow={(item) => {
        if ('title' in item) return <SectionTitle title={item.title} />;
        if ('label' in item) return <PlainRow label={item.label} amount={item.amount} bold={item.bold} />;
        const { row, totals } = item.node;
        return (
          <TreeItem item={item} expanded={expanded.has(row.account_id)} amounts={[signed(totals[0])]}
            onPress={() => (row.is_group ? toggle(row.account_id) : openStatement(row.account_id, range))} />
        );
      }} />
  );
}
