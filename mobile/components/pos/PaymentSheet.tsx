import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Input, KeyValue, NumberInput, Row, Segmented, Sheet, Txt } from '@/components/ui';
import { buildPayment, isRegistered, quickAmounts, splitTotal, type PaymentBody, type PaymentForm, type PayTab } from '@/lib/pos';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import type { Party } from '@/types';

const TABS: { value: PayTab; label: string }[] = [
  { value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'split', label: 'Split' }, { value: 'post', label: 'Credit' },
];

export function PaymentSheet({ total, roundOff, net, customer, saving, error, onConfirm, onClose }: {
  total: number; roundOff: number; net: number; customer: Party | null; saving: boolean; error: string | null;
  onConfirm: (body: PaymentBody) => void; onClose: () => void;
}) {
  const colors = useColors();
  const [form, setForm] = useState<PaymentForm>({
    tab: 'cash', tendered: String(net), references: { upi: '', card: '' }, split: { cash: String(net), upi: '', card: '', lend: '' },
  });
  const { tab, references, split } = form;
  const set = (patch: Partial<PaymentForm>) => setForm((f) => ({ ...f, ...patch }));
  const registered = isRegistered(customer);
  const result = buildPayment(form, net, customer);
  const body = 'body' in result ? result.body : null;

  const reference = (mode: 'upi' | 'card') => (
    <Input label={mode === 'upi' ? 'UPI reference (optional)' : 'Card reference (optional)'} value={references[mode]} autoCapitalize="characters" autoCorrect={false}
      onChangeText={(v) => set({ references: { ...references, [mode]: v } })} />
  );
  const amount = (mode: keyof typeof split, label: string) => (
    <NumberInput label={label} value={split[mode]} placeholder="0" onChangeText={(v) => set({ split: { ...split, [mode]: v } })} />
  );

  return (
    <Sheet visible title="Payment" onClose={() => { if (!saving) onClose(); }} footer={(
      <>
        {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
        <Button title={tab === 'post' ? 'Save on credit' : 'Confirm payment'} icon="check" loading={saving} disabled={!body} onPress={() => { if (body) onConfirm(body); }} />
      </>
    )}>
      <Card>
        <KeyValue label="Total" value={formatCurrency(total)} />
        <KeyValue label="Round off" value={formatCurrency(roundOff)} />
        <Row><Txt bold>To pay</Txt><Txt bold size={24}>{formatCurrency(net)}</Txt></Row>
      </Card>
      <Segmented options={registered ? TABS : TABS.filter((t) => t.value !== 'post')} value={tab} onChange={(t) => set({ tab: t })} />

      {tab === 'cash' ? (
        <>
          <NumberInput label="Cash received (₹)" value={form.tendered} onChangeText={(tendered) => set({ tendered })} />
          <Row style={{ marginBottom: 12, flexWrap: 'wrap', justifyContent: 'flex-start' }}>
            {quickAmounts(net).map((a) => <Button key={a} small variant="secondary" title={`₹${a.toLocaleString('en-IN')}`} onPress={() => set({ tendered: String(a) })} />)}
          </Row>
          <KeyValue bold label="Change to return" value={formatCurrency(body && 'change_amount' in body ? body.change_amount : 0)} />
        </>
      ) : null}
      {tab === 'upi' || tab === 'card' ? <>{reference(tab)}<Txt muted>Collect {formatCurrency(net)} by {tab === 'upi' ? 'UPI' : 'card'}, then confirm.</Txt></> : null}
      {tab === 'split' ? (
        <View>
          {amount('cash', 'Cash (₹)')}
          {amount('upi', 'UPI (₹)')}
          {split.upi ? reference('upi') : null}
          {amount('card', 'Card (₹)')}
          {split.card ? reference('card') : null}
          {registered ? amount('lend', `Lend to ${customer!.name} (₹)`) : <Txt muted size={13}>Choose a customer on the bill to lend part of the amount.</Txt>}
          <KeyValue label="Entered" value={formatCurrency(splitTotal(split))} />
        </View>
      ) : null}
      {tab === 'post' ? <Txt>Nothing is collected now. {formatCurrency(net)} is added to what {customer?.name} owes.</Txt> : null}
      {'error' in result ? <Txt bold color={colors.warning} style={{ marginTop: 12 }}>{result.error}</Txt> : null}
    </Sheet>
  );
}
