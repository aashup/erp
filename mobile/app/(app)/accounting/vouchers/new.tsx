import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { drCr, inFinancialYear, paise, readAmount, sum, VOUCHER_LABEL, voucherLines, type EntryLine, type EntryType } from '@/components/accounting/logic';
import { useAllLedgers, useLedgerBalance } from '@/components/accounting/queries';
import { Badge, Button, Card, DateField, IconButton, Input, NumberInput, Row, Screen, Segmented, Select, Txt } from '@/components/ui';
import api, { errorMessage, isOffline } from '@/lib/axios';
import { newId } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, formatCurrency, todayLocalDate } from '@/lib/utils';
import { useFYStore } from '@/store/fyStore';
import type { ApiResponse, Ledger, Voucher } from '@/types';
import { useT } from '@/hooks/useT';

const TYPES = (['contra', 'payment', 'receipt', 'journal'] as const).map((value) => ({ value, label: VOUCHER_LABEL[value] }));
const blank = (side: 'dr' | 'cr'): EntryLine => ({ key: newId(), ledger_id: '', side, amount: '', narration: '' });
const blankLines = (type: EntryType) => (type === 'payment' || type === 'receipt' ? [blank('dr')] : [blank('dr'), blank('cr')]);
/** Bank Accounts and Cash-in-hand, as on the web. */
const isBankOrCash = (l: Ledger) => l.group?.code === '1210' || l.group?.code === '1220';
const option = (l: Ledger) => ({ value: l.id, label: l.name, subtitle: l.group?.name });

function Balance({ ledgerId }: { ledgerId: string }) {
  const tr = useT();
  const { data } = useLedgerBalance(ledgerId);
  return data === undefined ? null : <Txt muted size={13} style={{ marginTop: -8, marginBottom: 10 }}>{tr('Balance {balance}', { balance: drCr(data) })}</Txt>;
}

export default function NewVoucher() {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const fy = useFYStore((s) => s.selectedFY);
  const { data: ledgers = [], isPending, isError } = useAllLedgers();
  const [type, setType] = useState<EntryType>('payment');
  const [date, setDate] = useState(todayLocalDate);
  const [narration, setNarration] = useState('');
  const [accountId, setAccountId] = useState('');
  const [lines, setLines] = useState(() => blankLines('payment'));
  const [checked, setChecked] = useState(false);

  const single = type === 'payment' || type === 'receipt';
  const changeType = (next: EntryType) => { setType(next); setLines(blankLines(next)); setAccountId(''); setChecked(false); };
  const setLine = (key: string, patch: Partial<EntryLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const entries = voucherLines(type, accountId, lines);
  const debit = sum(entries, (e) => e.debit);
  const credit = sum(entries, (e) => e.credit);
  const difference = paise(debit) - paise(credit);
  const dateError = !fy ? tr('Select a financial year first') : inFinancialYear(date, fy) ? '' : tr('Date must be within FY {year}', { year: fy.label });
  const valid = !dateError && (!single || !!accountId) && lines.every((l) => l.ledger_id && readAmount(l.amount) !== null) && difference === 0;

  const allowed = ledgers.filter((l) => type === 'journal' || isBankOrCash(l) === (type === 'contra'));
  const optionsFor = (line: EntryLine) => {
    const used = new Set(type === 'journal' ? [] : lines.filter((l) => l.key !== line.key).map((l) => l.ledger_id));
    return allowed.filter((l) => !used.has(l.id)).map(option);
  };

  const save = useMutation({
    mutationFn: async () => (await api.post<ApiResponse<Voucher>>('/vouchers', {
      voucher_type: type, voucher_date: dateToUtcIso(date), financial_year_id: fy?.id, narration: narration.trim() || null, lines: entries,
    }, { silent: true })).data.data,
    onSuccess: (v) => { toast.success(tr('{type} voucher {voucher_number} created', { type: tr(VOUCHER_LABEL[type]), voucher_number: v.voucher_number })); router.dismissTo('/accounting/vouchers'); },
    onSettled: () => queryClient.invalidateQueries(),
  });
  // Vouchers cannot be resent safely: the API would save a second one
  const failure = save.isError ? (isOffline(save.error)
    ? tr('The server did not answer. The voucher may have been saved, so check the voucher list before you try again.') : errorMessage(save.error)) : '';

  return (
    <Screen title={tr('New voucher')} footer={(
      <>
        {failure ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{failure}</Txt> : null}
        <Row style={{ marginBottom: 8 }}>
          <Txt bold>{single ? tr('Total') : tr('Dr {amount}', { amount: formatCurrency(debit) })}</Txt>
          <Txt bold>{single ? formatCurrency(debit) : tr('Cr {amount}', { amount: formatCurrency(credit) })}</Txt>
          {single ? null : <Badge label={difference ? tr('Difference {amount}', { amount: formatCurrency(Math.abs(difference) / 100) }) : tr('Balanced')} tone={difference ? 'danger' : 'success'} />}
        </Row>
        <Button title={tr('Create {type}', { type: tr(VOUCHER_LABEL[type]).toLowerCase() })} loading={save.isPending} disabled={difference !== 0} onPress={() => { setChecked(true); if (valid) save.mutate(); }} />
      </>
    )}>
      <Segmented options={TYPES} value={type} onChange={changeType} />
      <DateField label={tr('Voucher date')} required value={date} error={dateError} onChange={setDate} />
      {isError && !ledgers.length ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{tr('Could not load ledgers. Check your connection and open this page again.')}</Txt> : null}
      {single ? (
        <>
          <Select label={type === 'payment' ? tr('Payment from') : tr('Received into')} required value={accountId} onChange={setAccountId} placeholder={isPending ? tr('Loading ledgers…') : tr('Select bank or cash')}
            error={checked && !accountId ? tr('Select an account') : ''} options={ledgers.filter(isBankOrCash).map(option)} />
          <Balance ledgerId={accountId} />
        </>
      ) : null}
      <Txt bold style={{ marginBottom: 8 }}>{type === 'payment' ? tr('Pay to') : type === 'receipt' ? tr('Received from') : tr('Entries')}</Txt>
      {lines.map((l, i) => (
        <Card key={l.key}>
          <Row style={{ minHeight: 44 }}>
            <Txt muted>{tr('Line {i}', { i: i + 1 })}</Txt>
            {lines.length > (single ? 1 : 2) ? <IconButton icon="trash-2" label={tr('Remove line {i}', { i: i + 1 })} onPress={() => setLines((all) => all.filter((x) => x.key !== l.key))} /> : null}
          </Row>
          {single ? null : (
            <Segmented value={l.side} onChange={(side) => setLine(l.key, { side })}
              options={type === 'contra' ? [{ value: 'dr', label: tr('Money in (Dr)') }, { value: 'cr', label: tr('Money out (Cr)') }] : [{ value: 'dr', label: tr('Debit') }, { value: 'cr', label: tr('Credit') }]} />
          )}
          <Select label={tr('Ledger {i}', { i: i + 1 })} required value={l.ledger_id} options={optionsFor(l)} onChange={(ledger_id) => setLine(l.key, { ledger_id })}
            placeholder={isPending ? tr('Loading ledgers…') : tr('Select ledger')} error={checked && !l.ledger_id ? tr('Select a ledger') : ''} />
          <Balance ledgerId={l.ledger_id} />
          <NumberInput label={tr('Amount {i} (₹)', { i: i + 1 })} required value={l.amount} onChangeText={(amount) => setLine(l.key, { amount })}
            error={(checked || l.amount) && readAmount(l.amount) === null ? tr('Enter an amount above 0 with at most 2 decimals') : ''} />
          <Input label={tr('Note {i}', { i: i + 1 })} value={l.narration} onChangeText={(narration) => setLine(l.key, { narration })} />
        </Card>
      ))}
      <Button title={tr('Add line')} icon="plus" variant="secondary" style={{ marginBottom: 12 }}
        onPress={() => setLines((all) => [...all, blank(difference > 0 ? 'cr' : 'dr')])} />
      <Input label={tr('Narration')} value={narration} onChangeText={setNarration} multiline />
    </Screen>
  );
}
