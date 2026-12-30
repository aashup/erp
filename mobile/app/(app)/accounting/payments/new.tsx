import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MODES, readAmount, receiptNumber } from '@/components/accounting/logic';
import { Button, DateField, Input, NumberInput, Screen, Segmented, Select, Txt } from '@/components/ui';
import { useParties } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { newId, saveDocument } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, todayLocalDate } from '@/lib/utils';
import type { PaymentReceipt } from '@/types';
import { useT } from '@/hooks/useT';
import { msg, trOptions } from '@/i18n';

type Type = PaymentReceipt['type'];

export default function NewPayment() {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const [id] = useState(newId);
  const { data: parties = [], isPending } = useParties();
  const [type, setType] = useState<Type>('receipt');
  const [number, setNumber] = useState(() => receiptNumber('receipt', id, todayLocalDate()));
  const [date, setDate] = useState(todayLocalDate);
  const [form, setForm] = useState({ party_id: '', amount: '', payment_mode: 'cash', reference_number: '', bank_name: '', notes: '' });
  const [checked, setChecked] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const changeType = (next: Type) => {
    // Keep a number the user typed
    if (number === receiptNumber(type, id, todayLocalDate())) setNumber(receiptNumber(next, id, todayLocalDate()));
    setType(next);
  };
  const party = parties.find((p) => p.id === form.party_id);
  const amount = readAmount(form.amount);
  // The API posts a payment to the party's creditor ledger and a receipt to its debtor ledger
  const noLedger = party && (type === 'payment' ? party.creditor_ledger_id : party.debtor_ledger_id) === null;

  const save = useMutation({
    mutationFn: () => saveDocument<PaymentReceipt>('payment-receipt', id, {
      party_id: form.party_id, type, receipt_number: number.trim(), receipt_date: dateToUtcIso(date), amount, payment_mode: form.payment_mode,
      reference_number: form.reference_number.trim() || null, bank_name: form.bank_name.trim() || null, notes: form.notes.trim() || null,
    }, { title: `${type === 'payment' ? tr('Payment to') : tr('Receipt from')} ${party?.name}`, amount: amount ?? 0, date: dateToUtcIso(date) }),
    onSuccess: (result) => {
      if (result.queued) toast.info(tr('Saved on this phone. It will be sent when you\'re back online.'));
      else toast.success(type === 'payment' ? tr('Payment saved') : tr('Receipt saved'));
      queryClient.invalidateQueries();
      router.dismissTo('/accounting/payments');
    },
  });

  return (
    <Screen title={type === 'payment' ? tr('New payment') : tr('New receipt')} footer={(
      <>
        {save.isError ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title={type === 'payment' ? tr('Save payment') : tr('Save receipt')} loading={save.isPending}
          onPress={() => { setChecked(true); if (form.party_id && amount !== null && number.trim()) save.mutate(); }} />
      </>
    )}>
      <Segmented value={type} onChange={changeType} options={[{ value: 'receipt', label: tr('Receipt (you receive)') }, { value: 'payment', label: tr('Payment (you pay)') }]} />
      <Select label={tr('Party')} required value={form.party_id} onChange={(party_id) => set({ party_id })} placeholder={isPending ? tr('Loading parties…') : tr('Select party')}
        error={checked && !form.party_id ? tr('Party is required') : ''} options={parties.map((p) => ({ value: p.id, label: p.name, subtitle: tr(p.type) }))} />
      {noLedger ? (
        <Txt color={colors.warning} style={{ marginBottom: 12 }}>{tr(type === 'payment'
          ? msg('{name} has no creditor ledger, so this payment will not reach the accounts. Set the party as both customer and vendor first.')
          : msg('{name} has no debtor ledger, so this receipt will not reach the accounts. Set the party as both customer and vendor first.'), { name: party.name })}</Txt>
      ) : null}
      <NumberInput label={tr('Amount (₹)')} required value={form.amount} onChangeText={(v) => set({ amount: v })}
        error={(checked || form.amount) && amount === null ? tr('Enter an amount above 0 with at most 2 decimals') : ''} />
      <DateField label={tr('Date')} required value={date} onChange={setDate} />
      <Input label={tr('Number')} required value={number} onChangeText={setNumber} autoCapitalize="characters" autoCorrect={false} error={checked && !number.trim() ? tr('Number is required') : ''} />
      <Select label={tr('Payment mode')} required value={form.payment_mode} onChange={(payment_mode) => set({ payment_mode })} options={trOptions(MODES)} />
      <Input label={tr('Reference number')} value={form.reference_number} onChangeText={(reference_number) => set({ reference_number })} />
      <Input label={tr('Bank name')} value={form.bank_name} onChangeText={(bank_name) => set({ bank_name })} />
      <Input label={tr('Notes')} value={form.notes} onChangeText={(notes) => set({ notes })} multiline />
    </Screen>
  );
}
