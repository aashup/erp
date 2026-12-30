import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { Button, Card, DateField, Input, KeyValue, NumberInput, Row, Select, Sheet, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { newId, saveDocument } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, formatCurrency, formatDate, todayLocalDate } from '@/lib/utils';
import type { PaymentReceipt, SalesInvoice } from '@/types';

const MODES = [
  { value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cheque', label: 'Cheque' },
  { value: 'upi', label: 'UPI' }, { value: 'other', label: 'Other' },
];
const REFERENCE: Record<string, string> = { bank: 'Transaction reference', cheque: 'Cheque number', upi: 'UPI reference' };

/** Money received against one invoice. Mount it only while open, so each receipt gets its own id. */
export function ReceiptSheet({ invoice, due, onClose }: { invoice: SalesInvoice; due: number; onClose: () => void }) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [id] = useState(newId);
  const [mode, setMode] = useState('cash');
  const [amount, setAmount] = useState(String(due));
  const [date, setDate] = useState(todayLocalDate());
  const [reference, setReference] = useState('');
  const [bank, setBank] = useState('');
  const [notes, setNotes] = useState(`Receipt for invoice ${invoice.invoice_number}`);
  const [error, setError] = useState<string>();
  const value = toNumber(amount);
  const hasBank = mode === 'bank' || mode === 'cheque';

  const { data: account } = useQuery({
    queryKey: ['party-ledger-balance', invoice.party_id],
    queryFn: async () => (await reportsApi.partyLedger({ party_id: invoice.party_id })).data,
  });
  const closing = Number(account?.closing_balance ?? 0);

  const save = useMutation({
    mutationFn: () => saveDocument<PaymentReceipt>('payment-receipt', id, {
      party_id: invoice.party_id, type: 'receipt', sales_invoice_id: invoice.id,
      // Taken from the id, so pressing Save again sends the same number
      receipt_number: `REC-${todayLocalDate().replace(/-/g, '')}-${id.slice(0, 6).toUpperCase()}`,
      receipt_date: dateToUtcIso(date), amount: value, payment_mode: mode,
      reference_number: (REFERENCE[mode] && reference.trim()) || null, bank_name: (hasBank && bank.trim()) || null, notes: notes.trim() || null,
    }, { title: `${invoice.party?.name ?? 'Customer'}, ${invoice.invoice_number}`, amount: value, date }),
    onSuccess: ({ queued }) => {
      if (queued) toast.info("Saved on this phone. It will be sent when you're back online.");
      else toast.success('Payment received');
      queryClient.invalidateQueries();
      onClose();
    },
  });

  const submit = () => {
    const problem = value < 0.01 ? 'Enter an amount' : value > due ? `Amount cannot be more than ${formatCurrency(due)}` : undefined;
    setError(problem);
    if (!problem) save.mutate();
  };

  return (
    <Sheet visible title="Receive payment" onClose={onClose}
      footer={<>
        {save.error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title="Save receipt" loading={save.isPending} onPress={submit} />
      </>}>
      <Card>
        <KeyValue label={invoice.invoice_number} value={invoice.party?.name} />
        <KeyValue bold label="Balance due" value={formatCurrency(due)} />
      </Card>
      <NumberInput label="Amount (₹)" required value={amount} onChangeText={setAmount} error={error} />
      {value > 0 && value < due ? <Txt muted size={13} style={{ marginBottom: 12 }}>{formatCurrency(due - value)} will remain due.</Txt> : null}
      <Select label="Payment mode" required value={mode} onChange={setMode} options={MODES} />
      <DateField label="Receipt date" required value={date} onChange={setDate} />
      {hasBank ? <Input label="Bank name" value={bank} onChangeText={setBank} /> : null}
      {REFERENCE[mode] ? <Input label={REFERENCE[mode]} value={reference} onChangeText={setReference} autoCorrect={false} /> : null}
      <Input label="Notes" value={notes} onChangeText={setNotes} />
      {account ? (
        <Card title="Customer account">
          <KeyValue bold label="Balance" value={closing ? `${formatCurrency(Math.abs(closing))} ${closing > 0 ? 'receivable' : 'advance'}` : 'Nil'} />
          {(account.data ?? []).slice(-5).reverse().map((t, i) => (
            <Row key={i} style={{ paddingVertical: 4 }}>
              <Txt muted size={13} style={{ flex: 1 }}>{formatDate(t.voucher_date)}, {t.voucher_number}</Txt>
              <Txt size={13}>{Number(t.debit) > 0 ? `${formatCurrency(Number(t.debit))} Dr` : `${formatCurrency(Number(t.credit))} Cr`}</Txt>
            </Row>
          ))}
        </Card>
      ) : null}
    </Sheet>
  );
}
