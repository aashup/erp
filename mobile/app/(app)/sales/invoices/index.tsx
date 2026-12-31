import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { salesInvoicesApi } from '@/api/sales';
import { useRefreshMasters } from '@/components/inventory/masters';
import { StatusBadge, useSalesFilters } from '@/components/sales/shared';
import { Badge, Button, CanAccess, Card, IconButton, ListScreen, Row, Txt, confirm } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { SalesInvoice } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const SORTS = [
  { value: 'invoice_number:desc', label: msg('Number, latest first') }, { value: 'invoice_date:desc', label: msg('Date, newest first') },
  { value: 'invoice_date:asc', label: msg('Date, oldest first') }, { value: 'grand_total:desc', label: msg('Highest total') }, { value: 'balance_due:desc', label: msg('Highest balance') },
];
const UNSENT_SHOWN = 2;

function Unsent() {
  const tr = useT();
  const entries = useOutboxStore((s) => s.entries).filter((e) => e.kind === 'sales-invoice');
  // This sits above the scrolling list, so it must stay short
  const more = entries.length - UNSENT_SHOWN;
  return (
    <>
      {entries.slice(0, UNSENT_SHOWN).map((e) => (
        <Card key={e.id} onPress={() => router.push('/sync')}>
          <Row><Txt bold style={{ flex: 1 }}>{e.summary.title}</Txt><Badge label={e.status === 'rejected' ? tr('Not accepted') : tr('Waiting')} tone={e.status === 'rejected' ? 'danger' : 'warning'} /></Row>
          <Row><Txt muted size={13} style={{ flex: 1 }}>{tr('{date}, not sent yet', { date: formatDate(`${e.summary.date}T00:00:00`) })}</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
        </Card>
      ))}
      {more > 0 ? <Button small variant="secondary" title={tr('{more} more not sent', { more })} onPress={() => router.push('/sync')} style={{ marginBottom: 10 }} /> : null}
    </>
  );
}

export default function InvoicesPage() {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const refreshMasters = useRefreshMasters();
  const filters = useSalesFilters(['draft', 'confirmed', 'cancelled'], SORTS);
  const [selected, setSelected] = useState<string[] | null>(null);

  const cancel = useMutation({
    mutationFn: (ids: string[]) => salesInvoicesApi.bulkCancel(ids),
    onSuccess: (res) => {
      setSelected(null);
      toast.success((res.data as { message?: string }).message ?? tr('Invoices cancelled'));
      queryClient.invalidateQueries(); refreshMasters();
    },
  });

  const row = (inv: SalesInvoice) => {
    const balance = Number(inv.balance_due);
    const canSelect = inv.status === 'confirmed';
    const picked = !!selected?.includes(inv.id);
    const press = () => {
      if (!selected) router.push(`/sales/invoices/${inv.id}`);
      else if (canSelect) setSelected(picked ? selected.filter((x) => x !== inv.id) : [...selected, inv.id]);
    };
    return (
      <Card onPress={press} style={selected && !canSelect ? { opacity: 0.5 } : undefined}>
        <Row>
          {selected && canSelect ? <Feather name={picked ? 'check-square' : 'square'} size={20} color={picked ? colors.primary : colors.muted} /> : null}
          <Txt bold style={{ flex: 1 }}>{inv.invoice_number}</Txt><StatusBadge status={inv.status} />
        </Row>
        <Row><Txt numberOfLines={1} style={{ flex: 1 }}>{inv.party?.name ?? tr('No customer')}</Txt><Txt bold>{formatCurrency(Number(inv.grand_total))}</Txt></Row>
        <Row>
          <Txt muted size={13}>{formatDate(inv.invoice_date)}{inv.pos_held ? tr(', held at POS') : ''}</Txt>
          {inv.status === 'cancelled' ? null : <Txt size={13} color={balance > 0 ? colors.primary : colors.success}>{balance > 0 ? tr('{amount} due', { amount: formatCurrency(balance) }) : tr('Paid')}</Txt>}
        </Row>
      </Card>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <ListScreen<SalesInvoice> title={tr('Sales invoices')} queryKey="sales-invoices" fetch={salesInvoicesApi.list} params={filters.params} searchPlaceholder={tr('Search invoice number')}
        emptyText={tr('No sales invoices')} renderItem={row}
        headerRight={() => <CanAccess permission="sales.create"><IconButton icon="plus" label={tr('New invoice')} color={colors.primary} onPress={() => router.push('/sales/invoices/new')} /></CanAccess>}
        header={
          <>
            <Row style={{ marginBottom: 12 }}>
              {filters.button}
              <CanAccess permission="sales.edit">
                <Button small variant="secondary" style={{ flex: 1 }} title={selected ? tr('Stop selecting') : tr('Select')} onPress={() => setSelected(selected ? null : [])} />
              </CanAccess>
            </Row>
            {filters.sheet}
            <Unsent />
          </>
        } />
      {selected ? (
        <View style={{ padding: 12, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button variant="danger" disabled={!selected.length} loading={cancel.isPending} title={selected.length ? tr('Cancel {count} selected', { count: selected.length }) : tr('Choose invoices to cancel')}
            onPress={() => confirm(tr('Cancel {count} invoice(s)?', { count: selected.length }), tr('Stock goes back and the accounting entries are removed. Money already received is not reversed. This cannot be undone.'), tr('Cancel invoices'), () => cancel.mutate(selected))} />
        </View>
      ) : null}
    </View>
  );
}
