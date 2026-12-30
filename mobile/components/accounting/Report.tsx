import { useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { Stack } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import type { UseQueryResult } from '@tanstack/react-query';
import { FYSelector } from '@/components/FYSelector';
import { Button, DateField, IconButton, Loading, Message, Refresher, Row, Sheet, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { printHtml } from '@/lib/print';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatDate, localDateToUtcRange } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import { reportHtml, signed, type FlatNode, type PrintDoc, type TreeRow } from './logic';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

interface Dates { from: string; to: string }
const show = (d: string) => formatDate(`${d}T00:00:00`);

/**
 * The period of a report: the selected financial year unless the user picks dates. The API client
 * sends the year itself. Changing the year drops the picked dates.
 */
export function useReportRange(initial?: Partial<Dates>) {
  const tr = useT();
  const fy = useFYStore((s) => s.selectedFY);
  const [picked, setPicked] = useState<(Dates & { fyId?: string }) | null>(
    initial?.from && initial.to ? { from: initial.from, to: initial.to, fyId: fy?.id } : null);
  // A page can open before the year has loaded; that is not a change of year
  const dates = picked && (picked.fyId ?? fy?.id) === fy?.id ? { from: picked.from, to: picked.to } : null;
  return {
    dates,
    setDates: (d: Dates | null) => setPicked(d && { ...d, fyId: fy?.id }),
    params: (dates ? localDateToUtcRange(dates.from, dates.to) : {}) as Record<string, string>,
    key: [dates?.from, dates?.to, fy?.id],
    label: dates ? tr('{from} to {to}', { from: show(dates.from), to: show(dates.to) }) : fy ? tr('FY {fy}', { fy: fy.label }) : tr('All dates'),
  };
}
export type ReportRange = ReturnType<typeof useReportRange>;

/** Financial year, dates and print. `filters` are extra controls for the filter sheet. */
export function RangeBar({ range, filters, print }: { range: ReportRange; filters?: ReactNode; print?: () => PrintDoc | null }) {
  const tr = useT();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Dates>({ from: '', to: '' });
  const [error, setError] = useState('');
  const company = useAuthStore((s) => s.user?.company?.name ?? '');
  const doc = print?.();

  const apply = () => {
    if (!draft.from && !draft.to) range.setDates(null);
    else if (!draft.from || !draft.to) return setError(tr('Choose both dates'));
    else if (draft.from > draft.to) return setError(tr('The first date must be before the last'));
    else range.setDates(draft);
    setOpen(false);
  };
  return (
    <View style={{ marginBottom: 8 }}>
      <Row style={{ marginHorizontal: -8 }}>
        <FYSelector />
        <Row>
          <IconButton icon="filter" label={tr('Filters')} color={range.dates ? colors.primary : colors.text}
            onPress={() => { setDraft(range.dates ?? { from: '', to: '' }); setError(''); setOpen(true); }} />
          {print ? (
            <IconButton icon="printer" label={tr('Print or share')} disabled={!doc}
              onPress={() => { if (doc) printHtml(reportHtml(doc, company)).catch(() => toast.error(tr('Could not print this report.'))); }} />
          ) : null}
        </Row>
      </Row>
      {range.dates ? (
        <Row><Txt size={13} bold color={colors.primary} style={{ flex: 1 }}>{range.label}</Txt><IconButton icon="x" label={tr('Clear dates')} onPress={() => range.setDates(null)} /></Row>
      ) : null}
      <Sheet visible={open} title={tr('Filters')} onClose={() => setOpen(false)} footer={(
        <Row>
          <Button title={tr('Full year')} variant="secondary" style={{ flex: 1 }} onPress={() => { range.setDates(null); setOpen(false); }} />
          <Button title={tr('Apply')} style={{ flex: 1 }} onPress={apply} />
        </Row>
      )}>
        <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('Leave the dates empty to use the selected financial year.')}</Txt>
        <DateField label={tr('From')} value={draft.from} allowClear onChange={(from) => setDraft((d) => ({ ...d, from }))} />
        <DateField label={tr('To')} value={draft.to} allowClear error={error} onChange={(to) => setDraft((d) => ({ ...d, to }))} />
        {filters}
      </Sheet>
    </View>
  );
}

/** A long report: controls and summary above the rows, totals below, with loading, error and empty states. */
export function ReportList<T>({ title, query, bar, header, footer, rows, keyOf, renderRow, empty }: {
  title: string; query: Pick<UseQueryResult, 'isPending' | 'isError' | 'error' | 'isRefetching' | 'refetch' | 'data'> | null; bar: ReactNode;
  header?: ReactNode; footer?: ReactNode; rows: T[]; keyOf: (row: T, index: number) => string; renderRow: (row: T) => ReactElement | null; empty: ReactElement;
}) {
  const tr = useT();
  const colors = useColors();
  const failed = query?.isError && !query.data;
  const ready = !query || !!query.data;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title }} />
      <FlatList data={ready ? rows : []} keyExtractor={keyOf} renderItem={({ item }) => renderRow(item)} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, flexGrow: 1 }}
        refreshControl={query ? <Refresher refreshing={query.isRefetching} onRefresh={() => query.refetch()} /> : undefined}
        ListHeaderComponent={<>{bar}{ready ? header : null}</>} ListFooterComponent={ready ? <>{footer}</> : null}
        ListEmptyComponent={ready ? empty : failed
          ? <Message title={tr('Could not load')} detail={errorMessage(query.error)} action={tr('Try again')} onAction={() => query.refetch()} /> : <Loading />} />
    </View>
  );
}

export function useExpanded() {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  return {
    expanded, setExpanded,
    toggle: (id: string) => setExpanded((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
  };
}

export function ExpandButtons({ onExpand, onCollapse }: { onExpand: () => void; onCollapse: () => void }) {
  const tr = useT();
  return (
    <Row style={{ marginBottom: 10 }}>
      <Button small variant="secondary" title={tr('Expand all')} style={{ flex: 1 }} onPress={onExpand} />
      <Button small variant="secondary" title={tr('Collapse all')} style={{ flex: 1 }} onPress={onCollapse} />
    </Row>
  );
}

/** One group or ledger. Groups open and close, ledgers open their statement. */
export function TreeItem<R extends TreeRow>({ item, expanded, onPress, amounts, detail, badges, actions }: {
  item: FlatNode<R>; expanded: boolean; onPress: () => void; amounts?: string[]; detail?: string; badges?: ReactNode; actions?: ReactNode;
}) {
  const colors = useColors();
  const { row } = item.node;
  return (
    <Row style={{ backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border, paddingRight: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={[row.name, ...(amounts ?? [])].join(', ')} accessibilityState={row.is_group ? { expanded } : undefined}
        onPress={onPress} style={({ pressed }) => ({ flex: 1, minHeight: 48, paddingVertical: 8, paddingLeft: 8 + item.depth * 14, opacity: pressed ? 0.6 : 1 })}>
        <Row>
          <Feather name={row.is_group ? (expanded ? 'chevron-down' : 'chevron-right') : 'file-text'} size={16} color={colors.muted} />
          <View style={{ flex: 1 }}><Txt bold={row.is_group}>{row.name}</Txt>{badges}</View>
          <View>{amounts?.map((a) => <Txt key={a} right bold={row.is_group}>{a}</Txt>)}</View>
        </Row>
        {detail ? <Txt muted size={12} style={{ marginLeft: 26, marginTop: 2 }}>{detail}</Txt> : null}
      </Pressable>
      {actions}
    </Row>
  );
}

export function SectionTitle({ title, amounts }: { title: string; amounts?: string[] }) {
  const colors = useColors();
  return (
    <Row style={{ backgroundColor: colors.primaryLight, paddingHorizontal: 10, paddingVertical: 10, marginTop: 12 }}>
      <Txt bold color={colors.primaryDark} style={{ flex: 1 }}>{title}</Txt>
      <View>{amounts?.map((a) => <Txt key={a} bold right color={colors.primaryDark}>{a}</Txt>)}</View>
    </Row>
  );
}

/** A line that is not a ledger: stock, profit or a total. */
export function PlainRow({ label, amount, bold }: { label: string; amount: number; bold?: boolean }) {
  const colors = useColors();
  return (
    <Row style={{ backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border, padding: 10 }}>
      <Txt bold={bold} style={{ flex: 1 }}>{label}</Txt><Txt bold={bold} right>{signed(amount)}</Txt>
    </Row>
  );
}
