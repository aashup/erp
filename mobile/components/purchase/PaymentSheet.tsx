import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { Button, Card, DateField, Input, KeyValue, NumberInput, Row, Select, Sheet, Txt } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { errorMessage } from '@/lib/axios';
import { newId, saveDocument } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, formatCurrency, formatDate, fyDateBounds, toNumber, todayLocalDate } from '@/lib/utils';
import { useFYStore } from '@/store/fyStore';
import type { PurchaseInvoice } from '@/types';
import { round, useRefresh } from './shared';

const MODES = [
  { value: 'cash', label: 'Cash', subtitle: 'From the cash account' },
  { value: 'bank', label: 'Bank transfer', subtitle: 'From the bank account' },
  { value: 'cheque', label: 'Cheque', subtitle: 'From the bank account' },
  { value: 'upi', label: 'UPI', subtitle: 'From the bank account' },
  { value: 'other', label: 'Other', subtitle: 'From the bank account' },
];

/** Same pattern as the web: the server requires a number but does not make one. */
const paymentNumber = () => `PAY-${todayLocalDate().replace(/-/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`;

/** @param due what is left to pay, less payments still waiting on this phone */
export function PaymentSheet({ invoice, due, onClose }: { invoice: PurchaseInvoice; due: number; onClose: () => void }) {
  const colors = useColors();
  const [id] = useState(newId);
  const [receiptNumber] = useState(paymentNumber);
  const [f, setF] = useState({ amount: String(due), date: todayLocalDate(), mode: 'cash', reference: '', notes: `Payment for invoice ${invoice.invoice_number}` });
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const allFYs = useFYStore((s) => s.allFYs);
  const fyId = useFYStore((s) => s.selectedFY?.id);
  const refresh = useRefresh();
  const { data: ledger } = useQuery({
    queryKey: ['purchase-invoices', 'vendor-ledger', invoice.party_id, fyId],
    queryFn: async () => (await reportsApi.partyLedger({ party_id: invoice.party_id })).data,
    enabled: usePermissions().hasPermission('accounting.view'),
  });
  const vendor = invoice.party?.name ?? 'Vendor';
  const amount = toNumber(f.amount);

  const save = useMutation({
    mutationFn: () => saveDocument('payment-receipt', id, {
      party_id: invoice.party_id, type: 'payment', receipt_number: receiptNumber, receipt_date: dateToUtcIso(f.date), amount,
      payment_mode: f.mode, reference_number: f.reference.trim() || null, purchase_invoice_id: invoice.id, notes: f.notes.trim() || null,
    }, { title: `${vendor}, ${invoice.invoice_number}`, amount, date: f.date }),
    onSuccess: ({ queued }) => {
      refresh();
      if (queued) toast.info("Saved on this phone. It will be sent when you're back online.");
      else toast.success('Payment recorded');
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = () => {
    const inFY = !allFYs.length || allFYs.some((fy) => { const b = fyDateBounds(fy); return f.date >= b.start && f.date <= b.end; });
    const problem = amount < 0.01 ? 'Enter an amount' : amount > due ? `Amount cannot be more than ${formatCurrency(due)}`
      // The server would save the payment but skip its accounting entry
      : !inFY ? 'No financial year covers this date' : '';
    setError(problem);
    if (!problem) save.mutate();
  };

  return (
    <Sheet visible title="Record payment" onClose={onClose} footer={<>
      {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
      <Button title="Save payment" loading={save.isPending} onPress={submit} />
    </>}>
      <Card>
        <KeyValue label="Invoice" value={invoice.invoice_number} />
        <KeyValue label="Vendor" value={vendor} />
        <KeyValue label="Total" value={formatCurrency(Number(invoice.grand_total))} />
        <KeyValue label="Paid" value={formatCurrency(Number(invoice.amount_paid))} />
        <KeyValue bold label="Balance due" value={formatCurrency(due)} />
      </Card>
      <NumberInput label="Amount (₹)" required value={f.amount} onChangeText={(v) => set({ amount: v })} />
      {amount > 0 && amount < due ? <Txt size={13} color={colors.warning} style={{ marginBottom: 12 }}>Part payment: {formatCurrency(round(due - amount, 2))} will remain</Txt> : null}
      <DateField label="Payment date" required value={f.date} onChange={(date) => set({ date })} />
      <Select label="Paid by" required value={f.mode} onChange={(mode) => set({ mode })} options={MODES} />
      {f.mode !== 'cash' ? <Input label="Reference number" value={f.reference} onChangeText={(reference) => set({ reference })} autoCorrect={false} /> : null}
      <Input label="Notes" value={f.notes} onChangeText={(notes) => set({ notes })} />
      {ledger ? (
        <Card title={`${vendor}: account`}>
          {/* The report counts debit as positive, so money owed to a vendor is negative */}
          <KeyValue bold label={ledger.closing_balance < 0 ? 'You owe' : ledger.closing_balance > 0 ? 'Paid in advance' : 'Balance'} value={formatCurrency(Math.abs(ledger.closing_balance))} />
          {ledger.data.slice(-5).reverse().map((r, i) => (
            <Row key={i} style={{ paddingVertical: 4 }}>
              <Txt muted size={13} style={{ flex: 1 }}>{formatDate(r.voucher_date)}, {r.voucher_number}</Txt>
              <Txt size={13}>{r.debit > 0 ? `${formatCurrency(r.debit)} Dr` : `${formatCurrency(r.credit)} Cr`}</Txt>
            </Row>
          ))}
        </Card>
      ) : null}
    </Sheet>
  );
}
