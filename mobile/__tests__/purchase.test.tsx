import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as ImagePicker from 'expo-image-picker';
import { bestMatch, fuzzyScore, orderLinesPayload } from '@/components/purchase/shared';
import { clearDownloadedData } from '@/lib/db';
import { emptyLine } from '@/lib/invoice';
import { useOutboxStore, discardEntry } from '@/lib/outbox';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import { dateToUtcIso, todayLocalDate } from '@/lib/utils';
import { fakeServer, reply, testUser } from '@/testing/server';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(), launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.setTimeout(30000);

const vendor = { id: 'v1', name: 'Sharma Traders', type: 'vendor', is_active: true, state_code: '29', gstin: '29ABCDE1234F1Z5' };
const soap = { id: 'i1', name: 'Neem Soap', unit: 'PCS', igst: 18, cgst: 9, sgst: 9, purchase_price: '20.00', selling_price: '30.00', is_active: true, is_batch_tracked: false };
const syrup = { ...soap, id: 'i2', name: 'Cough Syrup', igst: 12, cgst: 6, sgst: 6, purchase_price: '50.00', is_batch_tracked: true };
const pull = () => ({
  data: {
    parties: [vendor], items: [soap, syrup], godowns: [{ id: 'g1', name: 'Main', is_default: true, is_active: true }],
    item_alternate_units: [{ id: 'u1', item_id: 'i1', unit: 'BOX', conversion_factor: '10.0000', is_default_purchase: true, is_default_sale: false }],
    units: [{ id: 'n1', value: 'PCS', label: 'Pieces', status: 'active' }], batches: [],
  },
  synced_at: '2026-01-01T00:00:00Z', has_more: false, next_cursor: null,
});
const invoice = {
  id: 'inv1', invoice_number: 'PI-00001', party_id: 'v1', party: vendor, status: 'confirmed', invoice_date: '2026-12-01T00:00:00.000000Z', due_date: null,
  is_inter_state: true, taxable_amount: '100.00', igst_total: '18.00', cgst_total: '0.00', sgst_total: '0.00', grand_total: '118.00', amount_paid: '18.00', balance_due: '100.00',
  branch_id: 'b1', purchase_order_id: 'po1',
  lines: [{ id: 'l1', item_id: 'i1', item: soap, godown_id: 'g1', batch_id: null, quantity: '5.000', unit: 'PCS', conversion_factor: '1.0000', rate: '20.00', discount_percent: '0.00', gst_rate: '18.00', taxable_amount: '100.00' }],
};
const order = {
  id: 'po1', po_number: 'PO-00001', party_id: 'v1', party: vendor, status: 'confirmed', po_date: '2026-12-01T00:00:00.000000Z', expected_delivery_date: null, notes: null,
  total_amount: '200.00', gst_amount: '36.00', grand_total: '236.00',
  lines: [{ id: 'pl1', item_id: 'i1', item: soap, quantity: '10.000', received_quantity: '4.000', rate: '20.00', discount_percent: '0.00', gst_rate: '18.00', taxable_amount: '200.00' }],
};

type Server = ReturnType<typeof fakeServer>;
const start = async (url: string, routes: Parameters<typeof fakeServer>[0] = {}, role = 'admin') => {
  const server = fakeServer({ 'GET /sync/pull': pull, ...routes });
  await act(async () => { await useAuthStore.getState().setAuth(testUser(role), 'tok'); });
  renderRouter('./app', { initialUrl: url });
  jest.useRealTimers(); // renderRouter turns fake ones on
  await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));
  await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  return server;
};
const press = async (label: string) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.press(el); }); };
const pressText = async (text: string) => { const all = await screen.findAllByText(text); await act(async () => { fireEvent.press(all[all.length - 1]); }); };
const type = async (label: string, text: string) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.changeText(el, text); }); };
const sent = (server: Server, method: string, url: string) => server.calls.filter((c) => c.method === method && c.url === url).map((c) => c.body);
const today = () => dateToUtcIso(todayLocalDate());

beforeEach(() => {
  // Press the action button of every confirmation
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
});
afterEach(async () => {
  await act(async () => {
    for (const e of useOutboxStore.getState().entries) await discardEntry(e.id);
    await useAuthStore.getState().logout();
    await clearDownloadedData();
    useFYStore.setState({ selectedFY: null, allFYs: [] });
  });
});

const addItem = async (name: string) => {
  await press('Add item');
  await press('Item: not selected');
  await pressText(name);
};

test('creates an invoice with a new batch', async () => {
  const server = await start('/purchase/invoices/new', {
    'POST /items/i2/batches': (c) => ({ data: { id: 'bt1', item_id: 'i2', ...c.body } }),
    'POST /purchase-invoices': (c) => ({ data: { ...invoice, id: c.body.id } }),
    'GET /purchase-invoices/*': () => ({ data: invoice }),
  });
  await press('Vendor: not selected');
  await pressText('Sharma Traders');
  await type('Vendor invoice number', 'ST/77');
  await addItem('Cough Syrup');
  await type('Quantity', '4');
  await press('Done');

  await press('Save invoice');
  expect((await screen.findAllByText('Item 1: choose a batch')).length).toBeGreaterThan(0);
  expect(sent(server, 'POST', '/purchase-invoices')).toEqual([]);

  await press('New batch for Cough Syrup');
  await type('Batch number', 'B-9');
  await press('Create batch');
  expect(sent(server, 'POST', '/items/i2/batches')).toEqual([{ batch_number: 'B-9', manufacturing_date: null, expiry_date: null, purchase_price: null, selling_price: null }]);
  const pulls = () => server.calls.filter((c) => c.url === '/sync/pull').length;
  const before = pulls();
  await press('Save invoice');
  await waitFor(() => expect(sent(server, 'POST', '/purchase-invoices')).toEqual([{
    id: expect.any(String), party_id: 'v1', invoice_date: today(), due_date: todayLocalDate(), vendor_invoice_number: 'ST/77', is_inter_state: true, notes: null,
    lines: [{ item_id: 'i2', godown_id: 'g1', batch_id: 'bt1', quantity: 4, unit: 'PCS', conversion_factor: 1, rate: 50, discount_percent: 0, gst_rate: 12 }],
  }]));
  await waitFor(() => expect(pulls()).toBeGreaterThan(before)); // POS sees the new stock at once
});

test('an invoice saved offline is kept and shown at the top of the list', async () => {
  const server = await start('/purchase/invoices/new');
  await press('Vendor: not selected');
  await pressText('Sharma Traders');
  await addItem('Neem Soap');
  await press('Done');
  server.online = false;
  await press('Save invoice');
  expect(await screen.findByText('Waiting to be sent')).toBeTruthy();
  // 1 box of 10 at ₹20 plus 18% IGST
  expect(useOutboxStore.getState().entries).toMatchObject([{ kind: 'purchase-invoice', summary: { title: 'Sharma Traders', amount: 236 } }]);
});

test('an update keeps the branch and order the API would otherwise clear', async () => {
  const server = await start('/purchase/invoices/inv1/edit', { 'GET /purchase-invoices/inv1': () => ({ data: { ...invoice, status: 'draft' } }) });
  await type('Notes', 'Checked');
  await press('Save changes');
  await waitFor(() => expect(sent(server, 'PUT', '/purchase-invoices/inv1')).toEqual([{
    party_id: 'v1', invoice_date: dateToUtcIso('2026-12-01'), due_date: null, vendor_invoice_number: null, is_inter_state: true, notes: 'Checked', branch_id: 'b1', purchase_order_id: 'po1',
    lines: [{ item_id: 'i1', godown_id: 'g1', batch_id: null, quantity: 5, unit: 'PCS', conversion_factor: 1, rate: 20, discount_percent: 0, gst_rate: 18 }],
  }]));
});

test('records a part payment and refuses more than is due', async () => {
  const server = await start('/purchase/invoices/inv1', { 'GET /purchase-invoices/inv1': () => ({ data: invoice }) });
  await press('Record payment');
  await type('Amount (₹)', '100.01');
  await press('Save payment');
  expect(await screen.findByText(/Amount cannot be more than/)).toBeTruthy();
  await type('Amount (₹)', '40');
  await press('Save payment');
  await waitFor(() => expect(sent(server, 'POST', '/payment-receipts')).toEqual([{
    id: expect.any(String), party_id: 'v1', type: 'payment', receipt_number: expect.stringMatching(/^PAY-\d{8}-\d{4}$/), receipt_date: today(), amount: 40,
    payment_mode: 'cash', reference_number: null, purchase_invoice_id: 'inv1', notes: 'Payment for invoice PI-00001',
  }]));
});

test('cancels only the chosen invoices', async () => {
  const server = await start('/purchase/invoices', {
    'GET /purchase-invoices': () => ({ data: [invoice, { ...invoice, id: 'inv2', invoice_number: 'PI-00002', status: 'cancelled' }], current_page: 1, last_page: 1 }),
    'POST /purchase-invoices/bulk-cancel': () => ({ message: '1 invoice(s) cancelled.', cancelled: 1, skipped: 0 }),
  });
  await press('Select');
  await press('Select PI-00002');
  await press('Select PI-00001');
  await press('Cancel invoices');
  await waitFor(() => expect(sent(server, 'POST', '/purchase-invoices/bulk-cancel')).toEqual([{ ids: ['inv1'] }]));
});

test('a user who may only view sees no actions', async () => {
  await start('/purchase/invoices/inv1', { 'GET /purchase-invoices/inv1': () => ({ data: invoice }) }, 'accountant');
  expect(await screen.findByText('Sharma Traders')).toBeTruthy();
  expect(screen.getByLabelText('Record payment')).toBeTruthy(); // accountants may record payments
  expect(screen.queryByLabelText('Cancel invoice')).toBeNull();
});

test('orders are sent in base units', async () => {
  const server = await start('/purchase/orders/new', { 'POST /purchase-orders': () => ({ data: order }), 'GET /purchase-orders/po1': () => ({ data: order }) });
  await press('Vendor: not selected');
  await pressText('Sharma Traders');
  await addItem('Neem Soap');
  await type('Quantity', '2');
  await press('Done');
  await press('Save order');
  await waitFor(() => expect(sent(server, 'POST', '/purchase-orders')).toEqual([{
    party_id: 'v1', po_date: today(), expected_delivery_date: null, notes: null,
    lines: [{ item_id: 'i1', quantity: 20, rate: 20, discount_percent: 0, gst_rate: 18 }],
  }]));
  expect(orderLinesPayload([{ ...emptyLine(), quantity: '0.1', conversion_factor: 3 }])[0].quantity).toBe(0.3);
});

test('receives part of an order, never more than is pending', async () => {
  const server = await start('/purchase/orders/po1', {
    'GET /purchase-orders/po1': () => ({ data: order }),
    'POST /purchase-orders/po1/receive': () => ({ data: order, invoice, message: 'Items received.' }),
  });
  await press('Receive items');
  await type('Receive now: Neem Soap', '7');
  await pressSheetButton('Receive items');
  expect(await screen.findByText('Neem Soap: only 6 pending')).toBeTruthy();
  await type('Receive now: Neem Soap', '2.5');
  await pressSheetButton('Receive items');
  await waitFor(() => expect(sent(server, 'POST', '/purchase-orders/po1/receive')).toEqual([{ lines: [{ po_line_id: 'pl1', quantity: 2.5 }] }]));
  expect(await screen.findByText(/PI-00001 was made/)).toBeTruthy();
});
/** The sheet's button has the same name as the one that opened it. */
const pressSheetButton = async (label: string) => { const all = screen.getAllByLabelText(label); await act(async () => { fireEvent.press(all[all.length - 1]); }); };

describe('scanning', () => {
  const photo = { uri: 'file:///a.jpg', mimeType: 'image/jpeg', fileSize: 1000 };
  const scanned = {
    log_id: 'log1', status: 'success', extracted_data: {
      vendor_name: 'M/s Sharma', vendor_gstin: '29ABCDE1234F1Z5', vendor_invoice_number: 'ST/78', invoice_date: '2026-12-05', due_date: 'soon', is_inter_state: true,
      items: [{ item_name: 'Neem Soap 100g', hsn_code: '3401', quantity: null, rate: 21, discount_percent: 0, gst_rate: 18 }],
      total_amount: 210, grand_total: 247.8, notes: null, warnings: ['Quantity is smudged'],
    },
  };

  test('matches the vendor and items, and saves only after the user completes and confirms it', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [photo] });
    const server = await start('/purchase/invoices/scan', { 'POST /ocr/scan-invoice': () => scanned, 'POST /purchase-invoices': () => ({ data: invoice }), 'GET /purchase-invoices/*': () => ({ data: invoice }) });
    await press('Choose photo');
    await press('Read invoice');
    expect(await screen.findByLabelText('Vendor: Sharma Traders')).toBeTruthy();
    expect(screen.getByLabelText('Item 1: Neem Soap')).toBeTruthy();
    expect(screen.getByText('Quantity is smudged')).toBeTruthy();
    await press('Save invoice');
    expect(await screen.findByText('Item 1: the quantity could not be read')).toBeTruthy();
    expect(sent(server, 'POST', '/purchase-invoices')).toEqual([]);
    await type('Quantity 1', '10');
    await press('Save invoice');
    await waitFor(() => expect(sent(server, 'POST', '/purchase-invoices')).toEqual([{
      id: expect.any(String), party_id: 'v1', invoice_date: dateToUtcIso('2026-12-05'), due_date: null, vendor_invoice_number: 'ST/78', is_inter_state: true, notes: null,
      lines: [{ item_id: 'i1', godown_id: 'g1', batch_id: null, quantity: 10, unit: 'PCS', conversion_factor: 1, rate: 21, discount_percent: 0, gst_rate: 18 }],
    }]));
  });

  test('explains a refused camera and a failed scan', async () => {
    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [photo] });
    await start('/purchase/invoices/scan', { 'POST /ocr/scan-invoice': () => { throw reply(422, { message: 'OCR API key not configured.' }); } });
    await press('Take photo');
    expect(await screen.findByLabelText('Open Settings')).toBeTruthy();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    await press('Choose photo');
    await press('Read invoice');
    expect((await screen.findAllByText('OCR API key not configured.')).length).toBeGreaterThan(0);
  });

  test('name matching follows the web rule', () => {
    expect(fuzzyScore('Neem Soap 100g', 'neem soap')).toBeCloseTo(2 / 3);
    expect(bestMatch('Blue Pen', [{ id: 'a', name: 'Red Pen Refill Pack' }])).toBe('');
  });
});
