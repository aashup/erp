import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { PartyFormSheet } from '@/components/parties/PartyFormSheet';
import { Badge, Button, CanAccess, Card, DateField, KeyValue, Row, Select, Sheet, Txt, toNumber, type Option, type Tone } from '@/components/ui';
import { useGodowns, useItems, useParties } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { getAll } from '@/lib/db';
import type { DraftLine } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, localDateToUtcRange } from '@/lib/utils';
import type { Item, Party } from '@/types';
import { useT } from '@/hooks/useT';
import { msg, tr, trOptions } from '@/i18n';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: msg('Draft'), tone: 'neutral' },
  confirmed: { label: msg('Confirmed'), tone: 'success' },
  partially_delivered: { label: msg('Partially delivered'), tone: 'warning' },
  delivered: { label: msg('Delivered'), tone: 'primary' },
  cancelled: { label: msg('Cancelled'), tone: 'danger' },
};
export const statusLabel = (status: string) => tr(STATUS[status]?.label ?? status);
export const StatusBadge = ({ status }: { status: string }) => <Badge label={statusLabel(status)} tone={STATUS[status]?.tone} />;

/** Due and delivery dates are sent and stored as plain days, so the time zone must not shift them. */
export const plainDay = (date: string | null | undefined) => date?.slice(0, 10) ?? '';

/** Run a print or share action, whose failures the API client does not announce. */
export const attempt = (action: () => Promise<unknown>) => action().catch((e) => toast.error(errorMessage(e)));

export function useSalesFilters(statuses: string[], sorts: Option[]) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState(sorts[0].value);

  const params = useMemo(() => {
    const [sort_by, sort_order] = sort.split(':');
    return {
      sort_by, sort_order,
      ...(status ? { status } : {}),
      ...(from ? { date_from: localDateToUtcRange(from, from).date_from } : {}),
      ...(to ? { date_to: localDateToUtcRange(to, to).date_to } : {}),
    } as Record<string, string>;
  }, [from, to, status, sort]);
  const count = [from, to, status].filter(Boolean).length;

  const button = <Button small style={{ flex: 1 }} variant="secondary" icon="filter" title={count ? tr('Filters ({count})', { count }) : tr('Filters')} onPress={() => setOpen(true)} />;
  const sheet = (
    <Sheet visible={open} title={tr('Filters')} onClose={() => setOpen(false)} footer={<Button title={tr('Show results')} onPress={() => setOpen(false)} />}>
      <Select label={tr('Status')} value={status} onChange={setStatus} allowClear placeholder={tr('All')} options={statuses.map((s) => ({ value: s, label: statusLabel(s) }))} />
      <DateField label={tr('From date')} value={from} onChange={setFrom} allowClear />
      <DateField label={tr('To date')} value={to} onChange={setTo} allowClear />
      <Select label={tr('Sort by')} value={sort} onChange={setSort} options={trOptions(sorts)} />
      <Button variant="secondary" title={tr('Clear filters')} onPress={() => { setFrom(''); setTo(''); setStatus(''); setSort(sorts[0].value); }} />
    </Sheet>
  );
  return { params, button, sheet };
}

export function CustomerPicker({ party, onChange, error }: { party: Party | null; onChange: (party: Party) => void; error?: string }) {
  const tr = useT();
  const { data = [] } = useParties('customer');
  const [adding, setAdding] = useState(false);
  // Someone just added, or since made inactive, is not in the phone's list
  const parties = party && !data.some((p) => p.id === party.id) ? [party, ...data] : data;
  return (
    <>
      <Select label={tr('Customer')} required error={error} value={party?.id} options={parties.map((p) => ({ value: p.id, label: p.name, subtitle: [p.city, p.phone].filter(Boolean).join(', ') }))}
        onChange={(id) => { const picked = parties.find((p) => p.id === id); if (picked) onChange(picked); }} />
      <CanAccess permission="party.create">
        <Button small variant="secondary" icon="user-plus" title={tr('Add customer')} onPress={() => setAdding(true)} style={{ marginBottom: 12 }} />
        <PartyFormSheet visible={adding} type="customer" onClose={() => setAdding(false)} onCreated={(p) => { onChange(p); setAdding(false); }} />
      </CanAccess>
    </>
  );
}

/** Stock on this phone for the items being sold. Selling more than this is allowed, as on the web. */
export function StockOnHand({ lines, byGodown }: { lines: DraftLine[]; byGodown: boolean }) {
  const tr = useT();
  const colors = useColors();
  const { data: items = [] } = useItems();
  const { data: godowns = [] } = useGodowns();
  const { data: stock = [] } = useQuery({
    queryKey: ['local', 'stock_balances'],
    queryFn: () => getAll<{ item_id: string; godown_id: string; quantity: number }>('stock_balances'),
  });
  const needed = new Map<string, { item_id: string; godown_id: string; quantity: number }>();
  for (const l of lines) {
    const godown_id = byGodown ? l.godown_id : '';
    const key = `${l.item_id}:${godown_id}`;
    needed.set(key, { item_id: l.item_id, godown_id, quantity: (needed.get(key)?.quantity ?? 0) + toNumber(l.quantity) * l.conversion_factor });
  }
  if (!stock.length || !needed.size) return null;
  return (
    <Card title={tr('Stock in hand')}>
      {[...needed].map(([key, n]) => {
        const item = items.find((i) => i.id === n.item_id);
        const have = stock.filter((s) => s.item_id === n.item_id && (!byGodown || s.godown_id === n.godown_id)).reduce((t, s) => t + Number(s.quantity), 0);
        const place = byGodown ? godowns.find((g) => g.id === n.godown_id)?.name : null;
        return (
          <Row key={key} style={{ paddingVertical: 4 }}>
            <Txt muted style={{ flex: 1 }}>{item?.name ?? tr('Unknown item')}{place ? `, ${place}` : ''}</Txt>
            <Txt bold color={have < n.quantity ? colors.danger : undefined}>{Number(have.toFixed(3))} {item?.unit}</Txt>
          </Row>
        );
      })}
    </Card>
  );
}

interface SavedLine {
  id: string; quantity: number; rate: number; discount_percent: number; gst_rate: number; taxable_amount: number;
  unit?: string | null; conversion_factor?: number; batch?: { batch_number: string } | null; item?: Item;
}
export function SavedLines({ lines = [] }: { lines?: SavedLine[] }) {
  const tr = useT();
  return (
    <Card title={tr('Items')}>
      {lines.map((l) => {
        const factor = Number(l.conversion_factor ?? 1);
        return (
          <View key={l.id} style={{ paddingVertical: 6 }}>
            <Row><Txt style={{ flex: 1 }}>{l.item?.name ?? tr('Deleted item')}</Txt><Txt bold>{formatCurrency(Number(l.taxable_amount))}</Txt></Row>
            <Txt muted size={13}>{tr('{quantity} {unit}{factor} @ {amount}{discount_percent}, GST {gst_rate}%{batch_number}', { quantity: Number(l.quantity), unit: l.unit ?? l.item?.unit, factor: factor !== 1 ? ` (×${factor})` : '', amount: formatCurrency(Number(l.rate)), discount_percent: Number(l.discount_percent) ? tr(', {discount_percent}% off', { discount_percent: Number(l.discount_percent) }) : '', gst_rate: Number(l.gst_rate), batch_number: l.batch ? tr(', batch {batch_number}', { batch_number: l.batch.batch_number }) : '' })}</Txt>
          </View>
        );
      })}
    </Card>
  );
}

export function Amounts({ rows, total }: { rows: [label: string, value: number | string | undefined][]; total: number | string }) {
  const tr = useT();
  return (
    <Card>
      {rows.map(([label, value]) => <KeyValue key={label} label={label} value={formatCurrency(Number(value ?? 0))} />)}
      <KeyValue bold label={tr('Total')} value={formatCurrency(Number(total))} />
    </Card>
  );
}
