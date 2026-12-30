import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { salesInvoicesApi } from '@/api/sales';
import { StatusBadge, useSalesFilters } from '@/components/sales/shared';
import { Badge, Button, CanAccess, Card, IconButton, ListScreen, Row, Txt, confirm } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { SalesInvoice } from '@/types';

const SORTS = [
  { value: 'invoice_number:desc', label: 'Number, latest first' }, { value: 'invoice_date:desc', label: 'Date, newest first' },
  { value: 'invoice_date:asc', label: 'Date, oldest first' }, { value: 'grand_total:desc', label: 'Highest total' }, { value: 'balance_due:desc', label: 'Highest balance' },
];
const UNSENT_SHOWN = 2;

function Unsent() {
  const entries = useOutboxStore((s) => s.entries).filter((e) => e.kind === 'sales-invoice');
  // This sits above the scrolling list, so it must stay short
  const more = entries.length - UNSENT_SHOWN;
  return (
    <>
      {entries.slice(0, UNSENT_SHOWN).map((e) => (
        <Card key={e.id} onPress={() => router.push('/sync')}>
          <Row><Txt bold style={{ flex: 1 }}>{e.summary.title}</Txt><Badge label={e.status === 'rejected' ? 'Not accepted' : 'Waiting'} tone={e.status === 'rejected' ? 'danger' : 'warning'} /></Row>
          <Row><Txt muted size={13} style={{ flex: 1 }}>{formatDate(`${e.summary.date}T00:00:00`)}, not sent yet</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
        </Card>
      ))}
      {more > 0 ? <Button small variant="secondary" title={`${more} more not sent`} onPress={() => router.push('/sync')} style={{ marginBottom: 10 }} /> : null}
    </>
  );
}

export default function InvoicesPage() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const filters = useSalesFilters(['draft', 'confirmed', 'cancelled'], SORTS);
  const [selected, setSelected] = useState<string[] | null>(null);

  const cancel = useMutation({
    mutationFn: (ids: string[]) => salesInvoicesApi.bulkCancel(ids),
    onSuccess: (res) => {
      setSelected(null);
      toast.success((res.data as { message?: string }).message ?? 'Invoices cancelled');
      queryClient.invalidateQueries();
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
        <Row><Txt numberOfLines={1} style={{ flex: 1 }}>{inv.party?.name ?? 'No customer'}</Txt><Txt bold>{formatCurrency(Number(inv.grand_total))}</Txt></Row>
        <Row>
          <Txt muted size={13}>{formatDate(inv.invoice_date)}{inv.pos_held ? ', held at POS' : ''}</Txt>
          {inv.status === 'cancelled' ? null : <Txt size={13} color={balance > 0 ? colors.primary : colors.success}>{balance > 0 ? `${formatCurrency(balance)} due` : 'Paid'}</Txt>}
        </Row>
      </Card>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <ListScreen<SalesInvoice> title="Sales invoices" queryKey="sales-invoices" fetch={salesInvoicesApi.list} params={filters.params} searchPlaceholder="Search invoice number"
        emptyText="No sales invoices" renderItem={row}
        headerRight={() => <CanAccess permission="sales.create"><IconButton icon="plus" label="New invoice" color={colors.primary} onPress={() => router.push('/sales/invoices/new')} /></CanAccess>}
        header={
          <>
            <Row style={{ marginBottom: 12 }}>
              {filters.button}
              <CanAccess permission="sales.edit">
                <Button small variant="secondary" style={{ flex: 1 }} title={selected ? 'Stop selecting' : 'Select'} onPress={() => setSelected(selected ? null : [])} />
              </CanAccess>
            </Row>
            {filters.sheet}
            <Unsent />
          </>
        } />
      {selected ? (
        <View style={{ padding: 12, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button variant="danger" disabled={!selected.length} loading={cancel.isPending} title={selected.length ? `Cancel ${selected.length} selected` : 'Choose invoices to cancel'}
            onPress={() => confirm(`Cancel ${selected.length} invoice(s)?`, 'Stock goes back and the accounting entries are removed. Money already received is not reversed. This cannot be undone.', 'Cancel invoices', () => cancel.mutate(selected))} />
        </View>
      ) : null}
    </View>
  );
}
