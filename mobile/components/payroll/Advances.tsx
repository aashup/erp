import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { employeesApi } from '@/api/payroll';
import { ErrorText, useSave } from '@/components/settings/form';
import { Button, CanAccess, Card, DateField, Input, KeyValue, Loading, NumberInput, Row, Sheet, Txt, confirm, toNumber } from '@/components/ui';
import { formatCurrency, formatDate, todayLocalDate } from '@/lib/utils';
import type { Employee } from '@/types';
import { PayFrom, usePayFrom } from './PayFrom';

export function Advances({ employee }: { employee: Employee }) {
  const [paying, setPaying] = useState(false);
  const query = useQuery({ queryKey: ['employees', employee.id, 'advances'], queryFn: async () => (await employeesApi.getAdvanceBalance(employee.id)).data });
  return (
    <Card title="Advances">
      {query.isPending ? <Loading /> : query.isError ? <ErrorText error={query.error} /> : <>
        <KeyValue bold label="Outstanding" value={formatCurrency(toNumber(query.data.outstanding))} />
        {query.data.vouchers?.map((v) => (
          <Row key={v.id} style={{ paddingVertical: 6 }}>
            <Txt size={13} style={{ flex: 1 }}>{v.voucher_number} · {formatDate(v.voucher_date)}{v.narration ? `\n${v.narration}` : ''}</Txt>
            <Txt size={14}>{formatCurrency(toNumber(v.amount))}</Txt>
          </Row>
        ))}
      </>}
      <CanAccess permission="payroll.edit"><Button small variant="secondary" title="Pay an advance" style={{ marginTop: 10 }} onPress={() => setPaying(true)} /></CanAccess>
      {paying ? <AdvanceSheet employee={employee} onClose={() => setPaying(false)} /> : null}
    </Card>
  );
}

function AdvanceSheet({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayLocalDate());
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState('');
  const ledger = usePayFrom(chosen);
  const pay = useSave(() => employeesApi.payAdvance(employee.id, { payment_ledger_id: ledger, amount: toNumber(amount), advance_date: date, description: note.trim() || undefined }),
    { keys: ['employees', 'vouchers', 'ledgers', 'dashboard'], message: 'Advance paid', onDone: onClose });
  return (
    <Sheet visible title="Pay an advance" onClose={onClose} footer={
      <Button title="Pay" loading={pay.isPending} disabled={toNumber(amount) <= 0 || !ledger || !date}
        onPress={() => confirm('Pay this advance?', `${formatCurrency(toNumber(amount))} to ${employee.name}. A payment voucher will be posted.`, 'Pay', () => pay.mutate())} />}>
      <ErrorText error={pay.error} />
      <NumberInput label="Amount" required value={amount} onChangeText={setAmount} />
      <PayFrom value={ledger} onChange={setChosen} />
      <DateField label="Date" required value={date} onChange={setDate} />
      <Input label="Note" value={note} onChangeText={setNote} />
    </Sheet>
  );
}
