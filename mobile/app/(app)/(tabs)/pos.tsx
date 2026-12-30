import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, Tabs } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { posApi } from '@/api/pos';
import { CustomerField } from '@/components/pos/CustomerField';
import { ItemPicker } from '@/components/pos/ItemPicker';
import { LineSheet } from '@/components/pos/LineSheet';
import { PaymentSheet } from '@/components/pos/PaymentSheet';
import { SavedBillView } from '@/components/pos/SavedBillView';
import { Scanner } from '@/components/pos/Scanner';
import { usePosCart } from '@/components/pos/usePosCart';
import { usePosStock, useSlipWidth } from '@/components/pos/usePosData';
import { Button, CanAccess, Card, IconButton, Input, KeyboardArea, KeyValue, Message, Row, Segmented, Toggle, Txt, confirm } from '@/components/ui';
import { useItems } from '@/hooks/useMasters';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { usePermissions } from '@/hooks/usePermissions';
import { useSync } from '@/hooks/useSync';
import { errorMessage, isOffline } from '@/lib/axios';
import { isInterState } from '@/lib/invoice';
import { newId, saveDocument } from '@/lib/outbox';
import { addToCart, billPayload, cartTotals, findByCode, lineAmounts, shortage, WALK_IN, type CartLine, type PaymentBody } from '@/lib/pos';
import { makeStyles, useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatCurrency, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import type { Item, Party, SalesInvoice } from '@/types';
import { useT } from '@/hooks/useT';

export default function PosPage() {
  const tr = useT();
  const colors = useColors();
  const { hasPermission } = usePermissions();
  const saved = usePosCart((s) => s.saved);
  const clear = usePosCart((s) => s.clear);
  const online = useOnlineStatus();
  const canSee = hasPermission('pos.view');
  const { data: held = 0 } = useQuery({
    queryKey: ['pos', 'held'], queryFn: async () => (await posApi.getHeld()).data.data, enabled: canSee && online, select: (bills) => bills.length,
  });
  useSlipWidth();

  if (!canSee) return <Message title={tr('You do not have access to POS')} />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs.Screen options={{ headerRight: () => (
        <Row style={{ gap: 0, paddingRight: 8 }}>
          <Button small variant="secondary" title={online && held ? tr('Held ({held})', { held }) : tr('Held')} onPress={() => router.push('/pos/held')} />
          <CanAccess permission="sales.view"><IconButton icon="printer" label={tr('Recent bills')} onPress={() => router.push('/pos/recent')} /></CanAccess>
        </Row>
      ) }} />
      {saved ? <SavedBillView bill={saved} onNext={clear} /> : <Billing />}
    </View>
  );
}

function Billing() {
  const tr = useT();
  const colors = useColors();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { sync } = useSync();
  const { hasPermission } = usePermissions();
  const online = useOnlineStatus();
  const company = useAuthStore((s) => s.user?.company);
  const { data: items = [] } = useItems();
  const { godown, stock } = usePosStock();
  const cart = usePosCart();
  const { lines, customer, interState } = cart;
  const [view, setView] = useState<'items' | 'bill'>('items');
  const [open, setOpen] = useState<'scan' | 'pay' | null>(null);
  const [editing, setEditing] = useState<CartLine | null>(null);
  const [busy, setBusy] = useState<'save' | 'hold' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const totals = cartTotals(lines, interState);
  const canBill = hasPermission('pos.create');

  const setLines = (next: CartLine[]) => usePosCart.setState({ lines: next });

  /** Apply a change to one line, asking first when it takes an item past its stock. False while waiting for the answer. */
  const change = (update: (current: CartLine[]) => CartLine[]): boolean => {
    const before = usePosCart.getState().lines;
    const next = update(before);
    const line = next.find((l) => !before.includes(l))!;
    const old = before.find((l) => l.key === line.key);
    const left = shortage(line, next, stock);
    if (left === null || (old && shortage(old, before, stock) !== null)) {
      setLines(next);
      return true;
    }
    // Scanning goes on behind the question, so apply the answer to the bill as it is by then
    confirm(tr('Not enough stock'), tr('{name}: only {left} in stock.', { name: line.name, left: Number(left.toFixed(3)) }), tr('Sell anyway'), () => setLines(update(usePosCart.getState().lines)));
    return false;
  };

  const add = (item: Item) => change((current) => addToCart(current, item, newId()));
  const setQuantity = (line: CartLine, quantity: number) => change((current) => current.map((l) => (l.key === line.key ? { ...l, quantity } : l)));
  const scanned = (code: string) => {
    const item = findByCode(items, code);
    if (!item) return tr('No item has the SKU {code}', { code });
    return add(item) ? tr('Added {name}', { name: item.name }) : tr('{name}: not enough stock', { name: item.name });
  };
  const setCustomer = (party: Party | null) => usePosCart.setState({ customer: party, interState: !!company?.state_code && isInterState(company, party) });

  const hold = async () => {
    if (!godown) return toast.error(tr('No godown is set up.'));
    if (!online) return toast.info(tr('Holding a bill needs a connection. This bill stays here until you clear it.'));
    setBusy('hold');
    try {
      await posApi.hold(billPayload(cart, godown.id));
      cart.clear();
      setView('items');
      toast.success(tr('Bill held'));
      queryClient.invalidateQueries({ queryKey: ['pos', 'held'] });
    } catch (e) {
      if (isOffline(e)) toast.error(tr('No answer from the server. Look in Held bills before holding this again.'));
    } finally {
      setBusy(null);
    }
  };

  const checkout = async (payment: PaymentBody) => {
    if (!godown) return;
    setBusy('save');
    setError(null);
    const payload = { ...billPayload(cart, godown.id), round_off: totals.roundOff, ...payment };
    try {
      const result = await saveDocument<SalesInvoice>('pos-checkout', cart.billId, payload,
        { title: customer?.name ?? WALK_IN, amount: totals.netPayable, date: todayLocalDate() });
      setOpen(null);
      cart.finish({ id: cart.billId, payload, customer: customer?.name ?? null, net: totals.netPayable, invoice: result.queued ? null : result.data });
      if (result.queued) toast.info(tr('Saved on this phone. It will be sent when you\'re back online.'));
      else {
        for (const key of ['sales-invoices', 'parties', 'dashboard']) queryClient.invalidateQueries({ queryKey: [key] });
        sync(); // brings the new stock
      }
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  return (
    <KeyboardArea>
      <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
        <Segmented options={[{ value: 'items', label: tr('Items') }, { value: 'bill', label: tr('Bill ({count})', { count: lines.length }) }]} value={view} onChange={setView} />
      </View>

      {view === 'items' ? <ItemPicker stock={stock} onAdd={add} onScan={() => setOpen('scan')} /> : (
        <ScrollView contentContainerStyle={{ padding: 12, paddingTop: 0 }} keyboardShouldPersistTaps="handled">
          <CustomerField customer={customer} onChange={setCustomer} />
          {lines.map((line) => {
            const left = shortage(line, lines, stock);
            return (
              <Card key={line.key} onPress={() => setEditing(line)}>
                <Row>
                  <Txt bold style={{ flex: 1 }}>{line.name}</Txt>
                  <Txt bold>{formatCurrency(lineAmounts(line, interState).total)}</Txt>
                </Row>
                <Row>
                  <Txt muted size={13} style={{ flex: 1 }}>{tr('{amount} / {unit}{discount_percent}, GST {gst_rate}%', { amount: formatCurrency(line.rate), unit: line.unit, discount_percent: line.discount_percent ? tr(', {discount_percent}% off', { discount_percent: line.discount_percent }) : '', gst_rate: line.gst_rate })}</Txt>
                  <IconButton icon="minus" label={tr('Less {name}', { name: line.name })} disabled={line.quantity <= 1} onPress={() => setQuantity(line, line.quantity - 1)} />
                  <Txt bold>{line.quantity}</Txt>
                  <IconButton icon="plus" label={tr('More {name}', { name: line.name })} onPress={() => setQuantity(line, line.quantity + 1)} />
                </Row>
                {left !== null ? <Txt size={13} color={colors.warning}>{tr('Only {left} in stock', { left: Number(left.toFixed(3)) })}</Txt> : null}
              </Card>
            );
          })}
          {!lines.length ? <Message title={tr('The bill is empty')} action={tr('Add items')} onAction={() => setView('items')} /> : (
            <>
              <Card>
                <KeyValue label={tr('Subtotal')} value={formatCurrency(totals.subtotal)} />
                {totals.discount > 0.005 ? <KeyValue label={tr('Discount')} value={`-${formatCurrency(totals.discount)}`} /> : null}
                {interState ? <KeyValue label={tr('IGST')} value={formatCurrency(totals.igst)} />
                  : <><KeyValue label={tr('CGST')} value={formatCurrency(totals.cgst)} /><KeyValue label={tr('SGST')} value={formatCurrency(totals.sgst)} /></>}
                <KeyValue label={tr('Total')} value={formatCurrency(totals.total)} />
                <KeyValue label={tr('Round off')} value={formatCurrency(totals.roundOff)} />
              </Card>
              <Toggle label={tr('Inter-state sale')} hint={tr('Charges IGST. Set from the customer\'s state; change it if needed.')} value={interState} onChange={(v) => usePosCart.setState({ interState: v })} />
              <Input label={tr('Notes')} value={cart.notes} onChangeText={(notes) => usePosCart.setState({ notes })} multiline />
              <Row>
                <Button title={tr('Clear')} icon="trash-2" variant="secondary" style={{ flex: 1 }}
                  onPress={() => confirm(tr('Clear this bill?'), tr('All items on it will be removed.'), tr('Clear'), cart.clear)} />
                {canBill ? <Button title={tr('Hold')} icon="pause" variant="secondary" style={{ flex: 1 }} loading={busy === 'hold'} disabled={!!busy} onPress={hold} /> : null}
              </Row>
            </>
          )}
        </ScrollView>
      )}

      {lines.length ? (
        <View style={styles.footer}>
          <View style={{ flex: 1 }}><Txt muted size={13}>{tr('To pay')}</Txt><Txt bold size={20}>{formatCurrency(totals.netPayable)}</Txt></View>
          {view === 'items' ? <Button title={tr('View bill')} icon="shopping-cart" onPress={() => setView('bill')} />
            : canBill ? <Button title={tr('Take payment')} disabled={!!busy} onPress={() => { if (!godown) toast.error(tr('No godown is set up.')); else { setError(null); setOpen('pay'); } }} /> : null}
        </View>
      ) : null}

      {open === 'scan' ? <Scanner onCode={scanned} onClose={() => setOpen(null)} /> : null}
      {editing ? (
        <LineSheet line={editing} lines={lines} stock={stock} interState={interState} onClose={() => setEditing(null)}
          onSave={(line) => { setLines(lines.map((l) => (l.key === line.key ? line : l))); setEditing(null); }}
          onRemove={() => { setLines(lines.filter((l) => l.key !== editing.key)); setEditing(null); }} />
      ) : null}
      {open === 'pay' ? (
        <PaymentSheet total={totals.total} roundOff={totals.roundOff} net={totals.netPayable} customer={customer} saving={busy === 'save'} error={error}
          onConfirm={checkout} onClose={() => setOpen(null)} />
      ) : null}
    </KeyboardArea>
  );
}

const useStyles = makeStyles((colors) => ({
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
}));
