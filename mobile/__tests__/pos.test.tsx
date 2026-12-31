import { Alert } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as Print from 'expo-print';
import { usePosCart } from '@/components/pos/usePosCart';
import { discardEntry, refreshOutbox, saveDocument, useOutboxStore } from '@/lib/outbox';
import {
  addToCart, billPayload, buildPayment, cartFromHeld, cartTotals, provisionalSlipHtml, quickAmounts, round2, saleUnits, searchItems,
  shortage, stockInGodown, whatsAppUrl, type CartLine, type PaymentForm,
} from '@/lib/pos';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, reply, testUser, type Call } from '@/testing/server';

const mockCamera = { granted: true, canAskAgain: true, request: jest.fn(async () => ({})), scan: (_: string) => {} };
jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [{ granted: mockCamera.granted, canAskAgain: mockCamera.canAskAgain }, mockCamera.request],
  CameraView: ({ onBarcodeScanned }: any) => { mockCamera.scan = (data) => onBarcodeScanned({ data }); return null; },
}));
jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));

const soap = { id: 'soap', name: 'Soap', sku: '8901234567890', hsn_code: '3401', unit: 'pcs', igst: '18.00', cgst: '9.00', sgst: '9.00', selling_price: '50.30', is_active: true, item_group_id: 'g1' } as any;
const rice = { id: 'rice', name: 'Rice', sku: 'RICE', hsn_code: '1006', unit: 'kg', igst: 0, cgst: 0, sgst: 0, selling_price: 60, is_active: true, item_group_id: null } as any;
const asha = { id: 'asha', name: 'Asha', type: 'customer', phone: '98200 11111', state_code: '29', is_active: true } as any;
const line = (over: Partial<CartLine> = {}): CartLine =>
  ({ key: 'k', item_id: 'soap', name: 'Soap', batch_id: null, quantity: 1, unit: 'pcs', conversion_factor: 1, rate: 100, discount_percent: 0, gst_rate: 18, ...over });
const form = (over: Partial<PaymentForm> = {}): PaymentForm =>
  ({ tab: 'cash', tendered: '', references: { upi: '', card: '' }, split: { cash: '', upi: '', card: '', lend: '' }, ...over });

describe('arithmetic', () => {
  test('totals, discount, split GST and round-off', () => {
    const lines = [line({ quantity: 3, rate: 50.3, discount_percent: 10 })];
    expect(cartTotals(lines, false)).toMatchObject({ taxable: 135.81, cgst: 12.22, sgst: 12.22, igst: 0, total: 160.25, netPayable: 160, roundOff: -0.25 });
    expect(cartTotals(lines, true)).toMatchObject({ igst: 24.45, cgst: 0, total: 160.26 });
    expect(cartTotals([line({ rate: 143.68, gst_rate: 0 })], false)).toMatchObject({ netPayable: 144, roundOff: 0.32 });
  });

  test('the total is the sum of the rounded taxes, or the accounts would be 1 paisa out', () => {
    expect(cartTotals([line({ rate: 785.08, gst_rate: 12 })], false)).toMatchObject({ taxable: 785.08, cgst: 47.1, sgst: 47.1, total: 879.28, netPayable: 879, roundOff: -0.28 });
  });

  test('lines are rounded one by one, as the server stores them', () => {
    expect(round2(1.005)).toBe(1.01);
    const lines = [line({ rate: 0.33, gst_rate: 5 }), line({ rate: 0.33, gst_rate: 5 }), line({ rate: 0.33, gst_rate: 5 })];
    const t = cartTotals(lines, false);
    expect(t.total).toBe(1.05); // 0.35 × 3, not 1.0395
    expect(round2(t.total + t.roundOff)).toBe(t.netPayable);
  });

  test('a box is priced per box and counted in base units', () => {
    const boxed = { ...rice, alternate_units: [{ unit: 'bag', conversion_factor: '25.0000', selling_price: '55.00' }, { unit: 'kg', conversion_factor: 1 }] };
    expect(saleUnits(boxed)).toEqual([{ unit: 'kg', conversion_factor: 1, rate: 60 }, { unit: 'bag', conversion_factor: 25, rate: 1375 }]);
    const bag = line({ item_id: 'rice', quantity: 2, unit: 'bag', conversion_factor: 25, rate: 1375, gst_rate: 0 });
    expect(cartTotals([bag], false).total).toBe(2750);
    expect(shortage(bag, [bag], new Map([['rice', 49]]))).toBe(49);
    expect(shortage(bag, [bag], new Map([['rice', 50]]))).toBeNull();
  });

  test('adding again raises the quantity, except on a line with a batch', () => {
    const one = addToCart([], soap, 'a');
    expect(one).toEqual([{ key: 'a', item_id: 'soap', name: 'Soap', batch_id: null, quantity: 1, unit: 'pcs', conversion_factor: 1, rate: 50.3, discount_percent: 0, gst_rate: 18 }]);
    expect(addToCart(one, soap, 'b')).toMatchObject([{ key: 'a', quantity: 2 }]);
    expect(addToCart([{ ...one[0], batch_id: 'b1' }], soap, 'b')).toHaveLength(2);
    const boxed = { ...soap, alternate_units: [{ unit: 'box', conversion_factor: '10' }] };
    const box = addToCart(one, boxed, 'b', { unit: 'box', batchId: 'b1' });
    expect(box[1]).toMatchObject({ key: 'b', unit: 'box', conversion_factor: 10, rate: 503, batch_id: 'b1' });
    expect(addToCart(box, boxed, 'c', { unit: 'box', batchId: 'b1' })).toMatchObject([{ quantity: 1 }, { quantity: 2 }]);
    expect(addToCart([], boxed, 'c', { unit: 'gone' })[0].unit).toBe('pcs');
  });

  test('stock is the synced figure less unsent sales from the same godown', () => {
    const balances = [
      { id: '1', item_id: 'soap', godown_id: 'g', batch_id: null, quantity: 10 }, { id: '2', item_id: 'soap', godown_id: 'g', batch_id: 'b1', quantity: 5 },
      { id: '3', item_id: 'soap', godown_id: 'other', batch_id: null, quantity: 99 },
    ];
    const entry = (kind: string, payload: object, status = 'pending') => ({ kind, payload, status }) as any;
    const stock = stockInGodown(balances, [
      entry('pos-checkout', { godown_id: 'g', lines: [{ item_id: 'soap', quantity: 1, conversion_factor: 4, batch_id: 'b1' }] }),
      entry('pos-checkout', { godown_id: 'g', lines: [{ item_id: 'soap', quantity: 1 }] }, 'rejected'),
      entry('sales-invoice', { lines: [{ item_id: 'soap', quantity: 2, conversion_factor: 1, godown_id: 'g' }, { item_id: 'soap', quantity: 7, godown_id: 'other' }] }),
      entry('purchase-invoice', { lines: [{ item_id: 'soap', quantity: 50, godown_id: 'g' }] }),
    ], 'g');
    expect(stock.get('soap')).toBe(8);
    expect(stock.get('soap:b1')).toBe(1);
  });

  test('search and codes', () => {
    expect(searchItems([soap, rice], '1006', '')).toEqual([rice]);
    expect(searchItems([soap, rice], 'soap', '')).toEqual([soap]);
    expect(searchItems([soap, rice], '', 'g1')).toEqual([soap]);
  });
});

describe('payment', () => {
  const pay = (over: Partial<PaymentForm>, customer: any = null, net = 500) => buildPayment(form(over), net, customer);

  test('cash gives change and refuses too little', () => {
    expect(pay({ tendered: '600' })).toEqual({ body: { payments: [{ mode: 'cash', amount: 500, reference: '' }], amount_tendered: 600, change_amount: 100 } });
    expect(pay({ tendered: '499' })).toHaveProperty('error');
    expect(quickAmounts(143)).toEqual([143, 150, 200]);
  });

  test('UPI and card collect the whole bill', () => {
    expect(pay({ tab: 'upi', references: { upi: ' U1 ', card: '' } })).toEqual({ body: { payments: [{ mode: 'upi', amount: 500, reference: 'U1' }], amount_tendered: 500, change_amount: 0 } });
  });

  test('split must match the bill, and lending needs a customer', () => {
    const split = { cash: '200', upi: '', card: '100.50', lend: '199.50' };
    expect(pay({ tab: 'split', split, references: { upi: 'x', card: 'C1' } }, asha)).toEqual({ body: {
      payments: [{ mode: 'cash', amount: 200, reference: '' }, { mode: 'card', amount: 100.5, reference: 'C1' }, { mode: 'lend', amount: 199.5, reference: '' }],
      amount_tendered: 200, change_amount: 0,
    } });
    expect(pay({ tab: 'split', split })).toEqual({ error: 'Choose a customer to lend to.' });
    expect(pay({ tab: 'split', split: { ...split, cash: '199.99' } }, asha)).toHaveProperty('error');
    expect(pay({ tab: 'split', split: { ...split, cash: '201' } }, asha)).toHaveProperty('error');
    expect(pay({ tab: 'split', split: { cash: '600', upi: '-100', card: '', lend: '' } })).toEqual({ error: 'Amounts cannot be negative.' });
  });

  test('credit sale needs a customer and sends no payments', () => {
    expect(pay({ tab: 'post' }, asha)).toEqual({ body: { post_payment: true } });
    expect(pay({ tab: 'post' })).toHaveProperty('error');
    expect(pay({ tab: 'post' }, { name: 'Walk-in Customer' })).toHaveProperty('error');
  });

  test('a bill that rounds to nothing is stopped: the server needs a payment of at least 0.01', () => {
    expect(pay({}, null, 0)).toHaveProperty('error');
  });
});

test('the provisional slip is marked and escapes what users typed', () => {
  const cart = { lines: [line({ unit: '<u>' })], customer: null, interState: false, notes: '' };
  const html = provisionalSlipHtml(
    { ...billPayload(cart, 'g'), round_off: 0, payments: [{ mode: 'cash', amount: 118, reference: '' }], amount_tendered: 200, change_amount: 82 },
    { company: { name: 'A & B' }, customer: '<script>x</script>', itemName: () => '"Soap" <b>', widthMm: 58 });
  expect(html).toContain('Provisional - invoice number pending');
  expect(html).toContain('A &#38; B');
  expect(html).toContain('118.00');
  expect(html).not.toMatch(/<script|<b>|<u>/);
});

test('WhatsApp message goes to the customer with the public link', () => {
  const url = whatsAppUrl({ invoice_number: 'INV-1', grand_total: '118.00', invoice_date: '2026-12-28T05:00:00Z', share_token: 'tok', party: asha } as any, 'https://api.test');
  expect(url).toMatch(/^https:\/\/wa\.me\/919820011111\?text=/);
  expect(decodeURIComponent(url)).toContain('https://api.test/api/v1/public/invoices/tok');
});

test('a held bill comes back whole', () => {
  const held = { party: asha, is_inter_state: true, notes: 'call', lines: [{ item_id: 'soap', item: soap, quantity: '2.000', unit: 'box', conversion_factor: '12.0000', rate: '600.00', discount_percent: '5.00', gst_rate: '18.00', batch_id: 'b1' }] } as any;
  expect(cartFromHeld(held, () => 'k')).toEqual({ customer: asha, interState: true, notes: 'call',
    lines: [line({ quantity: 2, unit: 'box', conversion_factor: 12, rate: 600, discount_percent: 5, batch_id: 'b1' })] });
});

describe('screens', () => {
  const masters = {
    items: [soap, rice], item_groups: [{ id: 'g1', name: 'Toiletries', is_active: true }], parties: [asha],
    godowns: [{ id: 'main', name: 'Main', is_default: true, is_active: true }],
    stock_balances: [{ id: 's1', item_id: 'soap', godown_id: 'main', batch_id: null, quantity: 5 }, { id: 's2', item_id: 'rice', godown_id: 'main', batch_id: null, quantity: 1 }],
  };
  const start = async (routes: Record<string, (c: Call) => unknown> = {}, role = 'salesman', initialUrl = '/pos') => {
    const server = fakeServer({ 'GET /sync/pull': () => ({ data: masters, synced_at: 'T', has_more: false, next_cursor: null }), ...routes });
    await useAuthStore.getState().setAuth(testUser(role), 'tok');
    renderRouter('./app', { initialUrl });
    return server;
  };
  const press = async (label: string | RegExp) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.press(el); }); };
  const posts = (server: ReturnType<typeof fakeServer>, url: string) => server.calls.filter((c) => c.method === 'POST' && c.url === url);
  const invoice = (c: Call) => ({ data: { id: c.body.id, invoice_number: 'INV-00001', invoice_date: c.body.invoice_date, grand_total: '119.00', party: null } });

  beforeEach(() => { jest.useRealTimers(); Object.assign(mockCamera, { granted: true, canAskAgain: true }); });
  afterEach(async () => {
    jest.restoreAllMocks();
    await act(async () => {
      for (const e of await refreshOutbox()) await discardEntry(e.id);
      await useAuthStore.getState().logout();
    });
  });

  test('cash bill: exact request, then the slip', async () => {
    const server = await start({ 'POST /pos/checkout': invoice, 'GET /company-settings': () => ({ data: { thermal_printer_paper_size: '3inch' } }), 'GET /sales-invoices/*': () => '<p>slip</p>' });
    await press('Add Soap');
    await press('Add Soap');
    await press('View bill');
    await press('Take payment');
    fireEvent.changeText(await screen.findByLabelText('Cash received (₹)'), '200');
    await press('Confirm payment');
    expect(await screen.findByText('Bill INV-00001 saved')).toBeTruthy();
    expect(posts(server, '/pos/checkout').map((c) => c.body)).toEqual([{
      id: expect.stringMatching(/^[0-9a-f-]{36}$/), party_id: null, godown_id: 'main', is_inter_state: false, invoice_date: expect.any(String), notes: '',
      lines: [{ item_id: 'soap', batch_id: null, quantity: 2, unit: 'pcs', conversion_factor: 1, rate: 50.3, discount_percent: 0, gst_rate: 18 }],
      round_off: 0.3, payments: [{ mode: 'cash', amount: 119, reference: '' }], amount_tendered: 200, change_amount: 81,
    }]);
    await press('Print slip');
    await waitFor(() => expect(Print.printAsync).toHaveBeenCalledWith(expect.objectContaining({ html: '<p>slip</p>' })));
  });

  test('an expired batch, or none chosen, is asked about before payment', async () => {
    const pill = { ...soap, id: 'pill', name: 'Pill', is_batch_tracked: true };
    await start({ 'GET /sync/pull': () => ({ data: { ...masters, items: [pill], batches: [{ id: 'b1', item_id: 'pill', batch_number: 'AX-1', expiry_date: '2020-05-31' }],
      stock_balances: [{ id: 's3', item_id: 'pill', godown_id: 'main', batch_id: 'b1', quantity: 9 }] }, synced_at: 'T', has_more: false, next_cursor: null }) });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await press('Add Pill');
    await press('View bill');
    await press('Take payment');
    expect(alert.mock.calls.at(-1)!.slice(0, 2)).toEqual(['Check the batches', 'Pill: no batch chosen.']);
    expect(screen.queryByLabelText('Confirm payment')).toBeNull();
    await act(async () => { usePosCart.setState((s) => ({ lines: s.lines.map((l) => ({ ...l, batch_id: 'b1' })) })); });
    await press('Take payment');
    expect(alert.mock.calls.at(-1)![1]).toBe('Pill: batch AX-1 expired on 31 May 2020.');
    await act(async () => { alert.mock.calls.at(-1)![2]!.find((b) => b.text === 'Sell anyway')!.onPress!(); });
    expect(await screen.findByLabelText('Confirm payment')).toBeTruthy();
  });

  test('a refused bill keeps its id and cart; the next bill gets a new id', async () => {
    let refuse = true;
    const server = await start({ 'POST /pos/checkout': (c) => { if (refuse) throw reply(422, { errors: { invoice_date: ['No financial year found for the selected date'] } }); return invoice(c); } });
    await press('Add Soap');
    await press('View bill');
    await press('Take payment');
    await press('Confirm payment');
    expect(await screen.findByText('No financial year found for the selected date')).toBeTruthy();
    refuse = false;
    await press('Confirm payment');
    await screen.findByText('Bill INV-00001 saved');
    const [first, second] = posts(server, '/pos/checkout').map((c) => c.body.id);
    expect(second).toBe(first);
    expect(usePosCart.getState()).toMatchObject({ lines: [] });
    expect(usePosCart.getState().billId).not.toBe(first);
  });

  test('without a connection the bill is kept, its stock is taken off and a provisional slip prints', async () => {
    const server = await start();
    await screen.findByText('5 pcs');
    server.online = false;
    await press('Add Soap');
    await press('View bill');
    await press('Take payment');
    await press('Confirm payment');
    expect(await screen.findByText('Saved on this phone')).toBeTruthy();
    expect(useOutboxStore.getState().entries).toMatchObject([{ kind: 'pos-checkout', status: 'pending', summary: { title: 'Walk-in Customer', amount: 59 } }]);
    await press('Print provisional slip');
    await waitFor(() => expect(Print.printAsync).toHaveBeenLastCalledWith(expect.objectContaining({ html: expect.stringContaining('Provisional - invoice number pending') })));
    await press('New bill');
    expect(await screen.findByText('4 pcs')).toBeTruthy();
  });

  test('a customer from another state is billed IGST, on credit', async () => {
    const server = await start({ 'POST /pos/checkout': invoice });
    await press('Add Soap');
    await press('View bill');
    await press('Customer: not selected');
    await act(async () => { fireEvent.press(await screen.findByText('Asha')); });
    await press('Take payment');
    await act(async () => { fireEvent.press(await screen.findByText('Credit')); });
    await press('Save on credit');
    await screen.findByText('Bill INV-00001 saved');
    const { body } = posts(server, '/pos/checkout')[0];
    expect(body).toMatchObject({ party_id: 'asha', is_inter_state: true, post_payment: true });
    expect(body).not.toHaveProperty('payments');
  });

  test('scanning adds items, asks before overselling and survives a refused camera', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await start();
    await screen.findByText('1 kg');
    await press('Scan barcode');
    await act(async () => { mockCamera.scan('RICE'); mockCamera.scan('RICE'); });
    expect(await screen.findByText('Added Rice')).toBeTruthy();
    expect(usePosCart.getState().lines).toMatchObject([{ item_id: 'rice', quantity: 1 }]);
    await act(async () => { mockCamera.scan('nope'); });
    expect(screen.getByText('No item has this code yet')).toBeTruthy();
    await press('Scan again');
    await act(async () => { mockCamera.scan('RICE'); });
    expect(alert).toHaveBeenCalledWith('Not enough stock', expect.any(String), expect.any(Array));
    await act(async () => { mockCamera.scan('8901234567890'); });
    await act(async () => { (alert.mock.calls[0][2] as any)[1].onPress(); });
    expect(usePosCart.getState().lines).toMatchObject([{ item_id: 'rice', quantity: 2 }, { item_id: 'soap', quantity: 1 }]);
    await press('Close');
    Object.assign(mockCamera, { granted: false, canAskAgain: false });
    await press('Scan barcode');
    expect(await screen.findByText('Camera access is off')).toBeTruthy();
    expect(screen.getByLabelText('Open settings')).toBeTruthy();
  });

  test('hold, then resume from the held list', async () => {
    const held = { id: 'h1', invoice_number: 'HOLD-1', invoice_date: '2026-12-28T05:00:00Z', grand_total: '59.35', party: { name: 'Walk-in Customer' }, notes: null, is_inter_state: false,
      lines: [{ item_id: 'soap', item: soap, quantity: '1.000', unit: 'pcs', conversion_factor: '1.0000', rate: '50.30', discount_percent: '0.00', gst_rate: '18.00', batch_id: null }] };
    const server = await start({ 'POST /pos/hold': () => ({ data: held }), 'GET /pos/held': () => ({ data: [held] }), 'DELETE /pos/held/h1': () => ({ message: 'ok' }) });
    await press('Add Soap');
    await press('View bill');
    await press('Hold');
    const { body } = posts(server, '/pos/hold')[0];
    expect(Object.keys(body).sort()).toEqual(['godown_id', 'invoice_date', 'is_inter_state', 'lines', 'notes', 'party_id']);
    expect(usePosCart.getState().lines).toHaveLength(0);
    await press('Held (1)');
    await press('Resume');
    await waitFor(() => expect(usePosCart.getState().lines).toMatchObject([{ item_id: 'soap', quantity: 1, rate: 50.3 }]));
    expect(usePosCart.getState().customer).toBeNull();
    expect(server.calls.some((c) => c.method === 'DELETE' && c.url === '/pos/held/h1')).toBe(true);
  });

  test('the bill survives a visit to another tab', async () => {
    await start();
    await press('Add Soap');
    await act(async () => { fireEvent.press(screen.getByText('Menu')); });
    await act(async () => { fireEvent.press(screen.getAllByText('POS')[0]); });
    expect(await screen.findByLabelText('View bill')).toBeTruthy();
    expect(usePosCart.getState().lines).toHaveLength(1);
  });

  test('recent bills list saved and unsent ones', async () => {
    const server = await start({ 'GET /sales-invoices': () => ({ data: [{ id: 'i1', invoice_number: 'INV-7', invoice_date: '2026-12-28T05:00:00Z', grand_total: '10.00', party: asha }], current_page: 1, last_page: 1 }) }, 'salesman', '/pos/recent');
    expect(await screen.findByText('INV-7')).toBeTruthy();
    server.online = false;
    await act(async () => { await saveDocument('pos-checkout', 'q1', { lines: [] }, { title: 'Walk-in Customer', amount: 5, date: '2026-12-28' }); });
    expect(await screen.findByLabelText('Print provisional slip')).toBeTruthy();
    expect(server.calls.find((c) => c.url === '/sales-invoices')!.params).toMatchObject({ status: 'confirmed' });
  });

  test('a role that may only view cannot hold, take payment or add customers', async () => {
    await start({}, 'accountant');
    await press('Add Soap');
    await press('View bill');
    expect(await screen.findByLabelText('Clear')).toBeTruthy();
    expect(screen.queryByLabelText('Take payment')).toBeNull();
    expect(screen.queryByLabelText('Hold')).toBeNull();
    await press('Customer: not selected');
    expect(screen.queryByLabelText('Add new customer')).toBeNull();
  });
});
