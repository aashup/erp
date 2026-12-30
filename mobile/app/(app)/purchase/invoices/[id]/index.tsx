import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { purchaseInvoicesApi } from '@/api/purchase';
import { PaymentSheet } from '@/components/purchase/PaymentSheet';
import { INVOICE_STATUS, qty, round, useRefresh } from '@/components/purchase/shared';
import { Badge, Button, CanAccess, Card, confirm, KeyValue, Row, Screen, Txt } from '@/components/ui';
import { useOutboxStore } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { Batch, PurchaseInvoiceLine } from '@/types';
import { useT } from '@/hooks/useT';

export default function PurchaseInvoicePage() {
  const tr = useT();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const refresh = useRefresh();
  const [paying, setPaying] = useState(false);
  const query = useQuery({ queryKey: ['purchase-invoices', id], queryFn: async () => (await purchaseInvoicesApi.get(id)).data.data });
  const inv = query.data;

  // Payments made offline are not in the server's balance yet
  const waiting = useOutboxStore((s) => s.entries)
    .filter((e) => e.kind === 'payment-receipt' && e.status === 'pending' && e.payload.purchase_invoice_id === id)
    .reduce((sum, e) => sum + e.summary.amount, 0);
  const due = inv ? Math.max(0, round(Number(inv.balance_due) - waiting, 2)) : 0;

  const cancel = useMutation({
    mutationFn: () => purchaseInvoicesApi.bulkCancel([id]),
    onSuccess: (res) => { refresh(); toast.success(res.data.message ?? tr('Invoice cancelled')); },
  });
  const remove = useMutation({
    mutationFn: () => purchaseInvoicesApi.delete(id),
    onSuccess: () => { toast.success(tr('Purchase invoice deleted')); router.dismissTo('/purchase/invoices'); refresh(); },
  });

  return (
    <Screen title={inv?.invoice_number ?? tr('Purchase invoice')} loading={query.isPending} error={!inv ? query.error : undefined} onRefresh={query.refetch} refreshing={query.isRefetching}>
      {inv ? <>
        <Card>
          <Row><Txt bold size={17} style={{ flex: 1 }}>{inv.party?.name ?? tr('Vendor')}</Txt><Badge {...INVOICE_STATUS[inv.status]} /></Row>
          <KeyValue label={tr('Invoice date')} value={formatDate(inv.invoice_date)} />
          <KeyValue label={tr('Vendor invoice number')} value={inv.vendor_invoice_number} />
          <KeyValue label={tr('Due date')} value={inv.due_date ? formatDate(inv.due_date) : null} />
          {inv.notes ? <KeyValue label={tr('Notes')} value={inv.notes} /> : null}
          {inv.purchase_order_id ? <Button small variant="secondary" title={tr('Open purchase order')} style={{ marginTop: 8 }} onPress={() => router.push(`/purchase/orders/${inv.purchase_order_id}`)} /> : null}
        </Card>

        {(inv.lines as (PurchaseInvoiceLine & { batch?: Batch | null })[] | undefined ?? []).map((l) => (
          <Card key={l.id}>
            <Row><Txt bold style={{ flex: 1 }}>{l.item?.name ?? tr('Item')}</Txt><Txt bold>{formatCurrency(Number(l.taxable_amount))}</Txt></Row>
            <Txt muted size={13}>{tr('{quantity} {unit}{conversion_factor} @ ₹{rate}{discount_percent}, GST {gst_rate}%', { quantity: qty(l.quantity), unit: l.unit ?? l.item?.unit, conversion_factor: Number(l.conversion_factor ?? 1) !== 1 ? ` (×${qty(l.conversion_factor)})` : '', rate: qty(l.rate), discount_percent: Number(l.discount_percent) ? tr(', {discount_percent}% off', { discount_percent: qty(l.discount_percent) }) : '', gst_rate: qty(l.gst_rate) })}</Txt>
            {l.batch ? <Txt muted size={13}>{tr('Batch {batch_number}{expiry_date}', { batch_number: l.batch.batch_number, expiry_date: l.batch.expiry_date ? tr(', expires {expiry_date}', { expiry_date: formatDate(l.batch.expiry_date) }) : '' })}</Txt> : null}
          </Card>
        ))}

        <Card>
          <KeyValue label={tr('Taxable')} value={formatCurrency(Number(inv.taxable_amount))} />
          {inv.is_inter_state ? <KeyValue label={tr('IGST')} value={formatCurrency(Number(inv.igst_total))} /> : <>
            <KeyValue label={tr('CGST')} value={formatCurrency(Number(inv.cgst_total))} />
            <KeyValue label={tr('SGST')} value={formatCurrency(Number(inv.sgst_total))} />
          </>}
          <KeyValue bold label={tr('Total')} value={formatCurrency(Number(inv.grand_total))} />
          <KeyValue label={tr('Paid')} value={formatCurrency(Number(inv.amount_paid))} />
          {inv.status !== 'cancelled' ? <KeyValue bold label={tr('Balance due')} value={formatCurrency(due)} /> : null}
          {waiting ? <Txt size={13} color={colors.warning}>{tr('Includes {amount} paid, waiting to be sent from this phone', { amount: formatCurrency(waiting) })}</Txt> : null}
        </Card>

        {inv.status === 'confirmed' && due > 0 ? (
          <CanAccess permission="accounting.create">
            <Button title={tr('Record payment')} icon="credit-card" disabled={cancel.isPending} onPress={() => setPaying(true)} style={{ marginBottom: 10 }} />
          </CanAccess>
        ) : null}
        <CanAccess permission="purchase.edit">
          {inv.status === 'draft' ? <Button title={tr('Edit')} variant="secondary" icon="edit-2" onPress={() => router.push(`/purchase/invoices/${id}/edit`)} style={{ marginBottom: 10 }} /> : null}
          {inv.status === 'confirmed' ? (
            <Button title={tr('Cancel invoice')} variant="secondary" loading={cancel.isPending} onPress={() => confirm(tr('Cancel {invoice_number}?', { invoice_number: inv.invoice_number }),
              tr('Its stock is taken back out and its accounting entry is deleted. This cannot be undone.{waiting}', { waiting: Number(inv.amount_paid) + waiting > 0 ? (' ' + tr('Payments already recorded are not reversed.')) : '' }),
              tr('Cancel invoice'), () => cancel.mutate())} />
          ) : null}
        </CanAccess>
        {inv.status === 'draft' ? (
          <CanAccess permission="purchase.delete">
            <Button title={tr('Delete invoice')} variant="danger" loading={remove.isPending} onPress={() => confirm(tr('Delete {invoice_number}?', { invoice_number: inv.invoice_number }), tr('This cannot be undone.'), tr('Delete'), () => remove.mutate())} />
          </CanAccess>
        ) : null}
        {paying ? <PaymentSheet invoice={inv} due={due} onClose={() => setPaying(false)} /> : null}
      </> : null}
    </Screen>
  );
}
