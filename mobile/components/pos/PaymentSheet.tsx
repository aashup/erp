import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Input, KeyValue, NumberInput, Row, Segmented, Sheet, Txt } from '@/components/ui';
import { buildPayment, isRegistered, quickAmounts, splitTotal, type PaymentBody, type PaymentForm, type PayTab } from '@/lib/pos';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import type { Party } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const TABS: { value: PayTab; label: string }[] = [
  { value: 'cash', label: msg('Cash') }, { value: 'upi', label: msg('UPI') }, { value: 'card', label: msg('Card') }, { value: 'split', label: msg('Split') }, { value: 'post', label: msg('Credit##pos') },
];

export function PaymentSheet({ total, roundOff, net, customer, saving, error, onConfirm, onClose }: {
  total: number; roundOff: number; net: number; customer: Party | null; saving: boolean; error: string | null;
  onConfirm: (body: PaymentBody) => void; onClose: () => void;
}) {
  const tr = useT();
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
    <Input label={mode === 'upi' ? tr('UPI reference (optional)') : tr('Card reference (optional)')} value={references[mode]} autoCapitalize="characters" autoCorrect={false}
      onChangeText={(v) => set({ references: { ...references, [mode]: v } })} />
  );
  const amount = (mode: keyof typeof split, label: string) => (
    <NumberInput label={label} value={split[mode]} placeholder="0" onChangeText={(v) => set({ split: { ...split, [mode]: v } })} />
  );

  return (
    <Sheet visible title={tr('Payment')} onClose={() => { if (!saving) onClose(); }} footer={(
      <>
        {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
        <Button title={tab === 'post' ? tr('Save on credit') : tr('Confirm payment')} icon="check" loading={saving} disabled={!body} onPress={() => { if (body) onConfirm(body); }} />
      </>
    )}>
      <Card>
        <KeyValue label={tr('Total')} value={formatCurrency(total)} />
        <KeyValue label={tr('Round off')} value={formatCurrency(roundOff)} />
        <Row><Txt bold>{tr('To pay')}</Txt><Txt bold size={24}>{formatCurrency(net)}</Txt></Row>
      </Card>
      <Segmented options={registered ? TABS : TABS.filter((t) => t.value !== 'post')} value={tab} onChange={(t) => set({ tab: t })} />

      {tab === 'cash' ? (
        <>
          <NumberInput label={tr('Cash received (₹)')} value={form.tendered} onChangeText={(tendered) => set({ tendered })} />
          <Row style={{ marginBottom: 12, flexWrap: 'wrap', justifyContent: 'flex-start' }}>
            {quickAmounts(net).map((a) => <Button key={a} small variant="secondary" title={`₹${a.toLocaleString('en-IN')}`} onPress={() => set({ tendered: String(a) })} />)}
          </Row>
          <KeyValue bold label={tr('Change to return')} value={formatCurrency(body && 'change_amount' in body ? body.change_amount : 0)} />
        </>
      ) : null}
      {tab === 'upi' || tab === 'card' ? <>{reference(tab)}<Txt muted>{tr('Collect {amount} by {tab}, then confirm.', { amount: formatCurrency(net), tab: tab === 'upi' ? tr('UPI') : tr('card') })}</Txt></> : null}
      {tab === 'split' ? (
        <View>
          {amount('cash', tr('Cash (₹)'))}
          {amount('upi', tr('UPI (₹)'))}
          {split.upi ? reference('upi') : null}
          {amount('card', tr('Card (₹)'))}
          {split.card ? reference('card') : null}
          {registered ? amount('lend', tr('Lend to {name} (₹)', { name: customer!.name })) : <Txt muted size={13}>{tr('Choose a customer on the bill to lend part of the amount.')}</Txt>}
          <KeyValue label={tr('Entered')} value={formatCurrency(splitTotal(split))} />
        </View>
      ) : null}
      {tab === 'post' ? <Txt>{tr('Nothing is collected now. {amount} is added to what {name} owes.', { amount: formatCurrency(net), name: customer?.name })}</Txt> : null}
      {'error' in result ? <Txt bold color={colors.warning} style={{ marginTop: 12 }}>{result.error}</Txt> : null}
    </Sheet>
  );
}
