import { Alert } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { usePosCart } from '@/components/pos/usePosCart';
import { clearDownloadedData } from '@/lib/db';
import { addScannedLine } from '@/lib/invoice';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, reply, testUser } from '@/testing/server';

const mockCamera = { scan: (_: string) => {}, text: [] as string[] };
jest.mock('expo-camera', () => {
  const { createElement, forwardRef, useImperativeHandle } = require('react');
  const { View } = require('react-native');
  return {
    useCameraPermissions: () => [{ granted: true, canAskAgain: true }, jest.fn()],
    CameraView: forwardRef(({ onBarcodeScanned }: any, ref: any) => {
      mockCamera.scan = (data) => onBarcodeScanned({ data });
      useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ uri: 'file:///p.jpg' }) }));
      return createElement(View, { testID: 'camera' });
    }),
  };
});
jest.mock('@/modules/text-reader', () => ({ canReadText: true, readText: async () => mockCamera.text }));
jest.setTimeout(30000);

const base = { unit: 'STRIP', igst: '12.00', cgst: '6.00', sgst: '6.00', selling_price: '30.00', purchase_price: '20.00', is_active: true, is_batch_tracked: false, sku: null };
const dolo650 = { ...base, id: 'd6', name: 'Dolo 650', is_batch_tracked: true };
const dolo500 = { ...base, id: 'd5', name: 'Dolo 500' };
const masters = {
  items: [dolo650, dolo500], godowns: [{ id: 'g1', name: 'Main', is_default: true, is_active: true }],
  item_alternate_units: [{ id: 'u1', item_id: 'd6', unit: 'BOX', conversion_factor: '10.0000', is_default_purchase: false, is_default_sale: false }],
  item_barcodes: [{ id: 'c1', item_id: 'd6', barcode: '8901234567890', unit: null }],
  units: [{ id: 'n1', value: 'STRIP', label: 'Strips', status: 'active' }],
  batches: [{ id: 'b1', item_id: 'd6', batch_number: 'AB12', expiry_date: '2099-12-31' }, { id: 'b2', item_id: 'd6', batch_number: 'OLD', expiry_date: '2020-01-31T00:00:00Z' }],
  stock_balances: [{ id: 's1', item_id: 'd6', godown_id: 'g1', batch_id: 'b1', quantity: 50 }, { id: 's2', item_id: 'd6', godown_id: 'g1', batch_id: 'b2', quantity: 50 }, { id: 's3', item_id: 'd5', godown_id: 'g1', batch_id: null, quantity: 50 }],
};
type Routes = NonNullable<Parameters<typeof fakeServer>[0]>;
async function open(url: string, routes: Routes = {}, role = 'admin') {
  const server = fakeServer({ 'GET /sync/pull': () => ({ data: masters, synced_at: '2026-01-01T00:00:00Z', has_more: false, next_cursor: null }), ...routes });
  await act(async () => { await useAuthStore.getState().setAuth(testUser(role), 'tok'); });
  renderRouter('./app', { initialUrl: url });
  jest.useRealTimers();
  await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));
  await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  return server;
}
const press = async (label: string) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.press(el); }); };
const pressText = async (text: string) => { const el = (await screen.findAllByText(text)).at(-1)!; await act(async () => { fireEvent.press(el); }); };
const scan = async (code: string) => { await screen.findByTestId('camera'); await act(async () => { mockCamera.scan(code); }); };
const sent = (server: ReturnType<typeof fakeServer>, url: string) => server.calls.filter((c) => c.method === 'POST' && c.url === url).map((c) => c.body);
const lines = () => usePosCart.getState().lines;

let alert: jest.SpyInstance;
beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
afterEach(async () => {
  usePosCart.getState().clear();
  await act(async () => { await useAuthStore.getState().logout(); });
  await clearDownloadedData();
  jest.restoreAllMocks();
});

test('POS: a pack brings its batch, and an expired one is added only after asking', async () => {
  await open('/pos');
  await press('Scan barcode');
  await scan('(01)08901234567890(17)991231(10)ab12');
  expect(lines()).toMatchObject([{ item_id: 'd6', batch_id: 'b1', quantity: 1 }]);

  await scan('(01)08901234567890(10)OLD');
  expect(lines()).toHaveLength(1);
  expect(alert).toHaveBeenCalledWith(expect.stringContaining('Expired on'), 'Dolo 650 should not be sold.', expect.any(Array));
  await scan('8901234567890'); // goes on behind the question
  await act(async () => { alert.mock.calls[0][2][1].onPress(); });
  expect(lines()).toMatchObject([{ batch_id: 'b1' }, { batch_id: null }, { batch_id: 'b2' }]);

  await scan('(01)08901234567890(10)NEW1');
  expect(screen.getByText('Added Dolo 650. Batch NEW1 is not saved for this item yet')).toBeTruthy();
});

test('POS: an unknown code is linked once, with its pack, then found at once', async () => {
  const server = await open('/pos', { 'POST /items/d6/barcodes': (c) => ({ data: { id: 'c9', item_id: 'd6', ...c.body } }) });
  await press('Scan barcode');
  await scan('BRAND NAME: Dolo 650\nUPIC: BX77\nBATCH NO: AB12\nEXP DATE: 12/2099');
  expect(screen.getByText('No item has this code yet')).toBeTruthy();
  await pressText('Dolo 650');
  await press('Pack with this barcode: not selected');
  await pressText('BOX');
  await press('Use this item');
  await waitFor(() => expect(lines()).toMatchObject([{ item_id: 'd6', unit: 'BOX', batch_id: 'b1', quantity: 1 }]));
  expect(sent(server, '/items/d6/barcodes')).toEqual([{ barcode: 'BX77', unit: 'BOX' }]);
  await scan('BX77');
  expect(lines()).toMatchObject([{ unit: 'BOX', batch_id: 'b1' }, { unit: 'BOX', batch_id: null }]);
});

test('POS: a code another item has is refused with the reason, and the item can still be used', async () => {
  await open('/pos', { 'POST /items/d5/barcodes': () => { throw reply(422, { message: 'The code X1 already belongs to Crocin.' }); } });
  await press('Scan barcode');
  await scan('X1');
  await press('Which item is it?: not selected');
  await pressText('Dolo 500');
  await press('Use this item');
  expect(await screen.findByText('The code X1 already belongs to Crocin.')).toBeTruthy();
  expect(lines()).toHaveLength(0);
  await press('Remember this code');
  await press('Use this item');
  expect(lines()).toMatchObject([{ item_id: 'd5' }]);
});

test('POS: a salesman chooses the item but cannot save the code or create items', async () => {
  const server = await open('/pos', {}, 'salesman');
  await press('Scan barcode');
  await scan('X1');
  expect(screen.getByText('Your role cannot save codes to items.')).toBeTruthy();
  expect(screen.queryByLabelText('Create a new item')).toBeNull();
  await press('Which item is it?: not selected');
  await pressText('Dolo 500');
  expect(lines()).toMatchObject([{ item_id: 'd5' }]);
  expect(sent(server, '/items/d5/barcodes')).toEqual([]);
});

test('POS: reading the name suggests items and never adds one by itself', async () => {
  await open('/pos');
  await press('Scan barcode');
  mockCamera.text = ['Paracetamol Tablets IP', 'DOLO-650', 'Micro Labs'];
  await press('Read the name instead');
  expect(await screen.findByText('Is it one of these?')).toBeTruthy();
  expect(lines()).toHaveLength(0);
  await pressText('Dolo 650');
  expect(lines()).toMatchObject([{ item_id: 'd6' }]);

  mockCamera.text = [];
  await press('Read the name instead');
  expect(await screen.findByText(/No words could be read/)).toBeTruthy();
});

test('a new item starts with what the code says', async () => {
  const server = await open('/pos', { 'POST /items': (c) => ({ data: { id: 'n1', ...c.body, barcodes: [{ id: 'c5', item_id: 'n1', ...c.body.barcodes[0] }], alternate_units: [] } }) });
  await press('Scan barcode');
  await scan('BRAND NAME: Azee 500|UPIC: AZ1|BATCH NO: Z1');
  await press('Create a new item');
  await press('Base unit: not selected');
  await pressText('Strips');
  await press('Save item');
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Not enough stock', expect.any(String), expect.any(Array)));
  await act(async () => { alert.mock.calls[0][2][1].onPress(); });
  expect(lines()).toMatchObject([{ item_id: 'n1', name: 'Azee 500' }]);
  expect(sent(server, '/items')[0]).toMatchObject({ name: 'Azee 500', is_batch_tracked: true, barcodes: [{ barcode: 'AZ1', unit: null }] });
});

test('purchase: a new batch is filled in from the pack', async () => {
  const server = await open('/purchase/invoices/new', { 'POST /items/d6/batches': (c) => ({ data: { id: 'b9', item_id: 'd6', ...c.body } }) });
  await press('Scan items');
  await scan('(01)08901234567890(11)260100(17)280200(10)NEW1');
  await press('Close');
  await press('New batch for Dolo 650');
  await press('Create batch');
  await waitFor(() => expect(sent(server, '/items/d6/batches')).toMatchObject([{ batch_number: 'NEW1', manufacturing_date: '2026-01-01', expiry_date: '2028-02-29' }]));
});

test('scanned lines: packs of one kind share a line, batches do not, and an order has one line per item', () => {
  const item = { ...dolo650, alternate_units: [{ unit: 'BOX', conversion_factor: '10.0000', selling_price: null }] } as any;
  const opts = { side: 'purchase', interState: false, godownId: 'g1', onePerItem: false } as const;
  const batch = (batch_number: string) => ({ batch_number, manufacturing_date: '', expiry_date: '' });
  let all = addScannedLine([], item, { unit: null, newBatch: batch('A') }, opts);
  all = addScannedLine(all, item, { unit: null, newBatch: batch('A') }, opts);
  all = addScannedLine(all, item, { unit: null, newBatch: batch('B') }, opts);
  all = addScannedLine(all, item, { unit: 'BOX', newBatch: batch('B') }, opts);
  expect(all).toMatchObject([{ quantity: '2', rate: '20' }, { quantity: '1' }, { quantity: '1', unit: 'BOX', conversion_factor: 10 }]);

  const order = { ...opts, onePerItem: true };
  expect(addScannedLine(addScannedLine([], item, { unit: null }, order), item, { unit: 'BOX' }, order)).toMatchObject([{ unit: 'STRIP', quantity: '11' }]);
});

test('stock entry takes the item and its batch from one scan', async () => {
  await open('/inventory/stock-adjustment');
  await press('Scan item');
  await scan('(01)08901234567890(10)AB12');
  expect(await screen.findByLabelText('Item: Dolo 650')).toBeTruthy();
  expect(screen.getByLabelText('Batch: AB12')).toBeTruthy();
  expect(screen.queryByText('Point the camera at a barcode or QR code')).toBeNull();
});

test('the items list opens the scanned item', async () => {
  await open('/inventory/items', { 'GET /items/d6': () => ({ data: { ...dolo650, barcodes: [{ id: 'c1', item_id: 'd6', barcode: '8901234567890', unit: 'BOX' }] } }) });
  await press('Scan item');
  await scan('8901234567890');
  expect(await screen.findByText('8901234567890 (BOX)')).toBeTruthy();
});

test('the item form adds, scans and removes barcodes, and leaves them alone otherwise', async () => {
  const server = await open('/inventory/items/d5/edit', {
    'GET /items/d5': () => ({ data: { ...dolo500, barcodes: [{ id: 'c1', item_id: 'd5', barcode: 'A1', unit: null }] } }), 'PUT /items/d5': (c) => ({ data: { ...dolo500, ...c.body } }),
  });
  await press('Scan barcode');
  await scan('https://verify.example.com/1');
  expect(screen.getByText('This code may differ between packs, so it cannot be saved')).toBeTruthy();
  await scan('(01)08901234567890(10)AB12');
  expect(await screen.findByText('8901234567890')).toBeTruthy();
  await press('Remove barcode A1');
  fireEvent.changeText(screen.getByLabelText('Add a barcode'), ' T9 ');
  await press('Save changes');
  const put = () => server.calls.filter((c) => c.method === 'PUT').map((c) => c.body);
  await waitFor(() => expect(put()[0]).toMatchObject({ barcodes: [{ barcode: '8901234567890', unit: null }, { barcode: 'T9', unit: null }] }));
});

test('saving an item without touching its barcodes does not send them', async () => {
  const server = await open('/inventory/items/d5/edit', { 'GET /items/d5': () => ({ data: dolo500 }), 'PUT /items/d5': () => ({ data: dolo500 }) });
  await press('Save changes');
  await waitFor(() => expect(server.calls.find((c) => c.method === 'PUT')!.body).not.toHaveProperty('barcodes'));
});
