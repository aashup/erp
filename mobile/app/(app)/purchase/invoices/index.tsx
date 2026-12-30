import { useState } from 'react';
import { Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { purchaseInvoicesApi } from '@/api/purchase';
import { filterParams, ListFilters, noFilters } from '@/components/purchase/ListFilters';
import { INVOICE_STATUS, useRefresh } from '@/components/purchase/shared';
import { Badge, Button, CanAccess, Card, confirm, IconButton, ListScreen, Row, Txt } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { PurchaseInvoice } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const SORTS = [
  { value: 'invoice_date:asc', label: msg('Oldest first') },
  { value: 'invoice_number:desc', label: msg('Invoice number') },
  { value: 'vendor_invoice_number:asc', label: msg('Vendor invoice number') },
  { value: 'grand_total:desc', label: msg('Highest amount') },
  { value: 'balance_due:desc', label: msg('Highest balance') },
];
const SHOWN_UNSENT = 3;

export default function PurchaseInvoices() {
  const tr = useT();
  const colors = useColors();
  const [filters, setFilters] = useState(noFilters);
  /** null when not choosing invoices to cancel */
  const [selected, setSelected] = useState<string[] | null>(null);
  const refresh = useRefresh();
  const cancel = useMutation({
    mutationFn: (ids: string[]) => purchaseInvoicesApi.bulkCancel(ids),
    onSuccess: (res) => {
      refresh();
      setSelected(null);
      toast.success(res.data.message ?? tr('Invoices cancelled'));
    },
  });
  const toggle = (id: string) => setSelected((s) => (s ?? []).includes(id) ? s!.filter((x) => x !== id) : [...(s ?? []), id]);

  const header = <>
    <Unsent />
    {selected ? (
      <Card>
        <Txt style={{ marginBottom: 10 }}>{selected.length ? tr('{count} selected', { count: selected.length }) : tr('Tap the confirmed invoices to cancel')}</Txt>
        <Row>
          <Button small variant="secondary" title={tr('Done')} style={{ flex: 1 }} disabled={cancel.isPending} onPress={() => setSelected(null)} />
          <Button small variant="danger" title={tr('Cancel invoices')} style={{ flex: 1 }} disabled={!selected.length} loading={cancel.isPending}
            onPress={() => confirm(tr('Cancel {count} invoice{s}?', { count: selected.length, s: selected.length > 1 ? 's' : '' }), tr('Their stock is taken back out and their accounting entries are deleted. This cannot be undone.'), tr('Cancel invoices'), () => cancel.mutate(selected))} />
        </Row>
      </Card>
    ) : (
      <Row style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
        <ListFilters filters={filters} onChange={setFilters} statuses={INVOICE_STATUS} sorts={SORTS} />
        <CanAccess permission="purchase.create"><Button small variant="secondary" icon="camera" title={tr('Scan')} style={{ marginBottom: 12 }} onPress={() => router.push('/purchase/invoices/scan')} /></CanAccess>
        <CanAccess permission="purchase.edit"><Button small variant="secondary" title={tr('Select')} style={{ marginBottom: 12 }} onPress={() => setSelected([])} /></CanAccess>
      </Row>
    )}
  </>;

  return (
    <ListScreen<PurchaseInvoice> title={tr('Purchase invoices')} queryKey="purchase-invoices" fetch={purchaseInvoicesApi.list} params={filterParams(filters)}
      searchPlaceholder={tr('Search by invoice number')} emptyText={tr('No purchase invoices found')} header={header}
      headerRight={() => <CanAccess permission="purchase.create"><IconButton icon="plus" label={tr('New purchase invoice')} onPress={() => router.push('/purchase/invoices/new')} /></CanAccess>}
      renderItem={(inv) => {
        const body = <>
          <Row><Txt bold style={{ flex: 1 }}>{inv.party?.name ?? tr('Vendor')}</Txt><Txt bold>{formatCurrency(Number(inv.grand_total))}</Txt></Row>
          <Row style={{ marginTop: 6 }}>
            <Txt muted size={13} style={{ flex: 1 }}>{inv.invoice_number}, {formatDate(inv.invoice_date)}{inv.vendor_invoice_number ? tr('\nVendor no. {vendor_invoice_number}', { vendor_invoice_number: inv.vendor_invoice_number }) : ''}</Txt>
            <Badge {...INVOICE_STATUS[inv.status]} />
          </Row>
          {inv.status !== 'cancelled' && Number(inv.balance_due) > 0 ? <Txt size={13} color={colors.warning}>{tr('{amount} due', { amount: formatCurrency(Number(inv.balance_due)) })}</Txt> : null}
        </>;
        if (!selected) return <Card onPress={() => router.push(`/purchase/invoices/${inv.id}`)}>{body}</Card>;
        const on = selected.includes(inv.id);
        const can = inv.status === 'confirmed';
        return (
          <Pressable accessibilityRole="checkbox" accessibilityLabel={tr('Select {invoice_number}', { invoice_number: inv.invoice_number })} accessibilityState={{ checked: on, disabled: !can }} disabled={!can} onPress={() => toggle(inv.id)}>
            <Card style={[on && { borderColor: colors.primary }, !can && { opacity: 0.5 }]}>
              {can ? <Feather name={on ? 'check-square' : 'square'} size={22} color={on ? colors.primary : colors.muted} style={{ marginBottom: 6 }} /> : null}
              {body}
            </Card>
          </Pressable>
        );
      }} />
  );
}

/** Invoices saved on this phone that the server does not have yet. */
function Unsent() {
  const tr = useT();
  const entries = useOutboxStore((s) => s.entries).filter((e) => e.kind === 'purchase-invoice');
  return (
    <>
      {entries.slice(0, SHOWN_UNSENT).map((e) => (
        <Card key={e.id} onPress={() => router.push('/sync')}>
          <Row><Txt bold style={{ flex: 1 }}>{e.summary.title}</Txt><Txt bold>{formatCurrency(e.summary.amount)}</Txt></Row>
          <Row style={{ marginTop: 6 }}>
            <Txt muted size={13}>{formatDate(e.summary.date)}</Txt>
            <Badge label={e.status === 'rejected' ? tr('Not accepted') : tr('Waiting to be sent')} tone={e.status === 'rejected' ? 'danger' : 'warning'} />
          </Row>
        </Card>
      ))}
      {entries.length > SHOWN_UNSENT ? <Button small variant="secondary" title={tr('{more} more not sent', { more: entries.length - SHOWN_UNSENT })} onPress={() => router.push('/sync')} style={{ marginBottom: 12 }} /> : null}
    </>
  );
}
