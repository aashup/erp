import { useState } from 'react';
import { Share } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { salesInvoicesApi } from '@/api/sales';
import { ReceiptSheet } from '@/components/sales/ReceiptSheet';
import { Amounts, SavedLines, StatusBadge, attempt, plainDay } from '@/components/sales/shared';
import { Badge, Button, CanAccess, Card, KeyValue, Row, Screen, Txt, confirm } from '@/components/ui';
import { apiBaseUrl } from '@/lib/config';
import { useOutboxStore } from '@/lib/outbox';
import { printHtml, printThermal, shareInvoicePdf } from '@/lib/print';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { Branch, SalesInvoice } from '@/types';

const shareLink = (inv: SalesInvoice) => Share.share({
  message: [
    `Invoice ${inv.invoice_number}`, `Amount: ${formatCurrency(Number(inv.grand_total))}`, `Date: ${formatDate(inv.invoice_date)}`,
    `View invoice: ${apiBaseUrl()}/api/v1/public/invoices/${inv.share_token}`,
  ].join('\n'),
});

export default function InvoicePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [receiving, setReceiving] = useState(false);
  const { data: inv, isPending, error, refetch, isRefetching } = useQuery({
    queryKey: ['sales-invoices', 'detail', id], queryFn: async () => (await salesInvoicesApi.get(id)).data.data as SalesInvoice & { branch?: Branch | null },
  });
  const unsent = useOutboxStore((s) => s.entries).filter((e) => e.kind === 'payment-receipt' && e.payload.sales_invoice_id === id)
    .reduce((t, e) => t + Number(e.payload.amount), 0);

  const output = useMutation({ mutationFn: (action: () => Promise<unknown>) => attempt(action) });
  const cancel = useMutation({
    // Not updateStatus: the API's single-invoice cancel fails with a server error
    mutationFn: () => salesInvoicesApi.bulkCancel([id]),
    onSuccess: () => { toast.success('Invoice cancelled'); queryClient.invalidateQueries(); },
  });
  const remove = useMutation({
    mutationFn: () => salesInvoicesApi.delete(id),
    onSuccess: () => {
      toast.success('Invoice deleted');
      router.dismissTo('/sales/invoices');
      queryClient.invalidateQueries({ queryKey: ['sales-invoices', 'list'] });
    },
  });

  if (!inv) return <Screen title="Invoice" loading={isPending} error={error} onRefresh={refetch} />;

  const paid = Number(inv.amount_paid);
  const balance = Number(inv.balance_due);
  const due = Number((balance - unsent).toFixed(2));
  const payment = balance <= 0 ? <Badge label="Paid" tone="success" /> : paid > 0 ? <Badge label="Part paid" tone="warning" /> : <Badge label="Unpaid" tone="danger" />;
  const busy = output.isPending;

  return (
    <Screen title={inv.invoice_number} onRefresh={refetch} refreshing={isRefetching}>
      <Card>
        <Row><Txt bold size={17} style={{ flex: 1 }}>{inv.party?.name ?? 'No customer'}</Txt><StatusBadge status={inv.status} /></Row>
        {inv.party?.gstin ? <Txt muted size={13}>GSTIN {inv.party.gstin}</Txt> : null}
        <KeyValue label="Invoice date" value={formatDate(inv.invoice_date)} />
        {inv.due_date ? <KeyValue label="Due date" value={formatDate(`${plainDay(inv.due_date)}T00:00:00`)} /> : null}
        {inv.branch ? <KeyValue label="Branch" value={inv.branch.name} /> : null}
        {inv.pos_held ? <Txt muted size={13}>Held at POS</Txt> : null}
        {inv.notes ? <Txt style={{ marginTop: 6 }}>{inv.notes}</Txt> : null}
      </Card>

      {inv.status === 'confirmed' ? (
        <Card>
          <Row><Txt bold>Payment</Txt>{payment}</Row>
          <KeyValue label="Received" value={formatCurrency(paid)} />
          {unsent > 0 ? <KeyValue label="Received, not sent yet" value={formatCurrency(unsent)} /> : null}
          <KeyValue bold label="Balance due" value={formatCurrency(due)} />
          {due > 0 && inv.party_id ? (
            <CanAccess permission="accounting.create"><Button small icon="dollar-sign" title="Receive payment" onPress={() => setReceiving(true)} style={{ marginTop: 8 }} /></CanAccess>
          ) : null}
        </Card>
      ) : null}

      <SavedLines lines={inv.lines} />
      <Amounts total={inv.grand_total} rows={[
        ['Taxable', inv.taxable_amount],
        ...(inv.is_inter_state ? [['IGST', inv.igst_total]] : [['CGST', inv.cgst_total], ['SGST', inv.sgst_total]]) as [string, number][],
        ...(Number(inv.round_off) ? [['Round off', inv.round_off]] : []) as [string, number][],
      ]} />

      <Card title="Print and share">
        <Row style={{ marginBottom: 10 }}>
          <Button small style={{ flex: 1 }} variant="secondary" disabled={busy} icon="share-2" title="Share PDF" onPress={() => output.mutate(() => shareInvoicePdf(id, inv.invoice_number))} />
          {inv.share_token ? <Button small style={{ flex: 1 }} variant="secondary" disabled={busy} icon="link" title="Share link" onPress={() => output.mutate(() => shareLink(inv))} /> : null}
        </Row>
        <Row>
          <Button small style={{ flex: 1 }} variant="secondary" disabled={busy} icon="printer" title="Print thermal" onPress={() => output.mutate(() => printThermal(id))} />
          <Button small style={{ flex: 1 }} variant="secondary" disabled={busy} icon="file-text" title="Print A4" onPress={() => output.mutate(async () => printHtml((await salesInvoicesApi.getHtml(id)).data))} />
        </Row>
      </Card>

      {inv.status === 'draft' ? (
        <>
          <CanAccess permission="sales.edit"><Button variant="secondary" icon="edit-2" title="Edit" onPress={() => router.push(`/sales/invoices/${id}/edit`)} style={{ marginBottom: 10 }} /></CanAccess>
          <CanAccess permission="sales.delete">
            <Button variant="danger" icon="trash-2" title="Delete" loading={remove.isPending}
              onPress={() => confirm('Delete this invoice?', `${inv.invoice_number} will be deleted.`, 'Delete', () => remove.mutate())} />
          </CanAccess>
        </>
      ) : null}
      {inv.status === 'confirmed' ? (
        <CanAccess permission="sales.edit">
          <Button variant="danger" title="Cancel invoice" loading={cancel.isPending}
            onPress={() => confirm('Cancel this invoice?', `Stock goes back and the accounting entry is removed.${paid > 0 ? ' Money already received is not reversed.' : ''} This cannot be undone.`, 'Cancel invoice', () => cancel.mutate())} />
        </CanAccess>
      ) : null}
      {receiving ? <ReceiptSheet invoice={inv} due={due} onClose={() => setReceiving(false)} /> : null}
    </Screen>
  );
}
