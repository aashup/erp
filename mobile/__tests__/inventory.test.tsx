import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expiryStatus } from '@/components/inventory/batches';
import { buildGroupTree, withDescendants } from '@/components/inventory/groupTree';
import type { Movement } from '@/components/inventory/movements';
import { runningBalance } from '@/components/inventory/runningBalance';
import { halfRate } from '@/components/inventory/useItemForm';
import { PartyFormSheet } from '@/components/parties/PartyFormSheet';
import { useParties } from '@/hooks/useMasters';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, lostAnswer, reply, testUser } from '@/testing/server';

jest.setTimeout(20000);

const item = { id: 'i1', name: 'Soap', sku: 'SP1', unit: 'PCS', is_active: true, is_batch_tracked: false, igst: '18.00', sgst: '9.00', cgst: '9.00', reorder_level: 5, selling_price: '40.00' };
const syrup = { ...item, id: 'i2', name: 'Syrup', sku: 'SY1', is_batch_tracked: true };
const masters = {
  items: [item, syrup],
  godowns: [{ id: 'g1', name: 'Main', is_active: true }, { id: 'g2', name: 'Shop', is_active: true }],
  units: [{ id: 'u1', value: 'PCS', label: 'Pieces', status: 'active' }, { id: 'u2', value: 'BOX', label: 'Boxes', status: 'active' }, { id: 'u3', value: 'OLD', label: 'Old unit', status: 'inactive' }],
  batches: [{ id: 'b1', item_id: 'i2', batch_number: 'B-1', expiry_date: null }],
  stock_balances: [{ id: 'i1:g1:none', item_id: 'i1', godown_id: 'g1', batch_id: null, quantity: 12 }],
};
const pull = (data: object) => ({ data, synced_at: '2026-04-01T00:00:00Z', has_more: false, next_cursor: null });

type Server = ReturnType<typeof fakeServer>;
async function open(url: string, { role = 'admin', routes = {} }: { role?: string; routes?: Server['routes'] } = {}) {
  const server = fakeServer({ 'GET /sync/pull': () => pull(masters), ...routes });
  await act(async () => { await useAuthStore.getState().setAuth(testUser(role), 'tok'); });
  renderRouter('./app', { initialUrl: url });
  // Pickers read what this first sync brings
  await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));
  return server;
}
const press = async (label: string) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.press(el); }); };
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const pick = async (field: string, option: string) => {
  await press(`${field}: not selected`);
  const el = await screen.findByText(option);
  await act(async () => { fireEvent.press(el); });
};
const sent = (server: Server, method: string, url: string) => server.calls.filter((c) => c.method === method && c.url === url).map((c) => c.body);

beforeEach(() => jest.useRealTimers());
afterEach(async () => { await act(async () => { await useAuthStore.getState().logout(); }); });

test('creates an item with an alternate unit and halves GST', async () => {
  const server = await open('/inventory/items/new');
  await type('Name', ' Tea ');
  await pick('Base unit', 'Pieces');
  await type('GST (IGST) %', '5');
  await type('Selling price (₹)', '1,250.5');
  await press('Add alternate unit');
  await pick('Alternate unit', 'Boxes');
  await type('Conversion', '12');
  await press('Default for selling');
  await press('Save item');
  await waitFor(() => expect(sent(server, 'POST', '/items')).toEqual([{
    name: 'Tea', sku: null, hsn_code: null, item_group_id: null, unit: 'PCS', igst: 5, sgst: 2.5, cgst: 2.5,
    mrp: null, purchase_price: null, selling_price: 1250.5, reorder_level: 0, is_batch_tracked: false,
    alternate_units: [{ unit: 'BOX', conversion_factor: 12, selling_price: null, is_default_purchase: false, is_default_sale: true }],
  }]));
});

test('an item needs a name and unit, and shows why the server refused it', async () => {
  const server = await open('/inventory/items/new', { routes: { 'POST /items': () => { throw reply(422, { errors: { name: ['Name is too odd.'] } }); } } });
  await press('Save item');
  expect(await screen.findByText('Name is required')).toBeTruthy();
  expect(sent(server, 'POST', '/items')).toEqual([]);
  await type('Name', 'Tea');
  await pick('Base unit', 'Pieces');
  await press('Save item');
  expect((await screen.findAllByText('Name is too odd.')).length).toBeGreaterThan(0);
});

test('editing an item that uses an inactive unit does not send that unit', async () => {
  const server = await open('/inventory/items/i9/edit', { routes: { 'GET /items/i9': () => ({ data: { ...item, id: 'i9', unit: 'OLD', alternate_units: [] } }) } });
  await type('Name', 'Soap bar');
  await press('Save changes');
  await waitFor(() => expect(sent(server, 'PUT', '/items/i9')).toHaveLength(1));
  const [body] = sent(server, 'PUT', '/items/i9');
  expect(body).toMatchObject({ name: 'Soap bar', igst: 18, sgst: 9, cgst: 9, is_active: true });
  expect(body).not.toHaveProperty('unit');
});

test('a salesman can see an item but not change it', async () => {
  await open('/inventory/items/i1', { role: 'salesman', routes: { 'GET /items/i1': () => ({ data: item }) } });
  expect(await screen.findByLabelText('Movements')).toBeTruthy();
  expect(screen.queryByLabelText('Edit')).toBeNull();
  expect(screen.queryByLabelText('Delete')).toBeNull();
});

test('deleting an item asks first', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const server = await open('/inventory/items/i1', { routes: { 'GET /items/i1': () => ({ data: item }) } });
  await press('Delete');
  expect(sent(server, 'DELETE', '/items/i1')).toHaveLength(0);
  await act(async () => { alert.mock.calls[0][2]![1].onPress!(); });
  await waitFor(() => expect(sent(server, 'DELETE', '/items/i1')).toHaveLength(1));
  alert.mockRestore();
});

test('reducing stock sends a negative quantity', async () => {
  const server = await open('/inventory/stock-adjustment');
  fireEvent.press(await screen.findByText('Reduce / write off'));
  await pick('Item', 'Soap');
  await pick('Godown', 'Main');
  expect(await screen.findByText(/last sync: 12 PCS/)).toBeTruthy();
  await type('Quantity', '2.5');
  await type('Rate (₹)', '30');
  await type('Reason', 'Damaged');
  await press('Record adjustment');
  await waitFor(() => expect(sent(server, 'POST', '/stock-ledger/adjustment')).toEqual([
    { item_id: 'i1', godown_id: 'g1', quantity: -2.5, rate: 30, narration: 'Damaged' },
  ]));
});

test('a salesman sees recent adjustments without the form', async () => {
  await open('/inventory/stock-adjustment', { role: 'salesman' });
  expect(await screen.findByText('Recent adjustments')).toBeTruthy();
  expect(screen.queryByLabelText('Record adjustment')).toBeNull();
});

test('transfers a batch and warns when the answer was lost', async () => {
  const server = await open('/inventory/stock-transfer', { routes: { 'POST /stock-ledger/transfer': () => { throw lostAnswer(); } } });
  await pick('Item', 'Syrup');
  await pick('Batch', 'B-1');
  await pick('From godown', 'Main');
  await pick('To godown', 'Shop');
  await type('Quantity', '3');
  await type('Rate (₹)', '0');
  await press('Transfer stock');
  await waitFor(() => expect(sent(server, 'POST', '/stock-ledger/transfer')).toEqual([
    { item_id: 'i2', from_godown_id: 'g1', to_godown_id: 'g2', batch_id: 'b1', quantity: 3, rate: 0 },
  ]));
  expect(await screen.findByText(/may already be saved/)).toBeTruthy();
});

test('opening stock keeps only the entries that failed', async () => {
  let n = 0;
  const server = await open('/inventory/opening-stock', { routes: { 'POST /stock-ledger/opening': () => { if (++n === 2) throw reply(422, { message: 'Bad entry' }); return { data: { id: 's1' } }; } } });
  await pick('Item', 'Soap');
  await pick('Godown', 'Main');
  await type('Quantity', '10');
  await type('Rate (₹)', '25');
  await press('Add another');
  await pick('Item', 'Syrup'); // the first entry's field now reads "Item: Soap"
  fireEvent.changeText(screen.getAllByLabelText('Quantity')[1], '4');
  fireEvent.changeText(screen.getAllByLabelText('Rate (₹)')[1], '80');
  await press('Save opening stock');
  await waitFor(() => expect(sent(server, 'POST', '/stock-ledger/opening')).toEqual([
    { item_id: 'i1', godown_id: 'g1', quantity: 10, rate: 25 }, { item_id: 'i2', godown_id: 'g1', quantity: 4, rate: 80 },
  ]));
  expect((await screen.findAllByText('Bad entry')).length).toBeGreaterThan(0);
  expect(screen.queryByLabelText('Item: Soap')).toBeNull();
  expect(screen.getByLabelText('Item: Syrup')).toBeTruthy();
});

test('creates a vendor, taking state and PAN from the GSTIN', async () => {
  const server = await open('/parties/new');
  fireEvent.press(await screen.findByText('Vendor'));
  await type('Name', 'Acme');
  await type('GSTIN', '27abcde1234f1z5');
  await type('Opening balance (₹)', '500');
  await press('Save party');
  await waitFor(() => expect(sent(server, 'POST', '/parties')).toEqual([{
    type: 'vendor', name: 'Acme', gstin: '27ABCDE1234F1Z5', pan: 'ABCDE1234F', state: 'Maharashtra', state_code: '27',
    phone: null, email: null, address: null, city: null, pincode: null, contact_person: null, credit_limit: 0, opening_balance: 500, balance_type: 'cr',
  }]));
});

test('searching customers ignores the vendors the API returns', async () => {
  const party = (id: string, name: string, t: string) => ({ id, name, type: t, is_active: true, credit_limit: '0.00' });
  const server = await open('/parties', { routes: { 'GET /parties': () => ({ data: [party('p1', 'Ann Stores', 'customer'), party('p2', 'Ann Supplies', 'vendor')], current_page: 1, last_page: 1 }) } });
  fireEvent.press(await screen.findByText('Customers'));
  fireEvent.changeText(screen.getByLabelText('Search'), 'ann');
  await waitFor(() => expect(server.calls.some((c) => c.url === '/parties' && c.params.search === 'ann' && !c.params.type)).toBe(true));
  await waitFor(() => expect(screen.queryByText('Ann Supplies')).toBeNull());
  expect(await screen.findByText('Ann Stores')).toBeTruthy();
});

test('PartyFormSheet reports the party only when pickers can see it', async () => {
  const created = { id: 'p9', name: 'New Shop', type: 'customer' };
  let saved = false;
  fakeServer({
    'POST /parties': () => { saved = true; return { data: created }; },
    'GET /sync/pull': () => pull(saved ? { parties: [{ ...created, is_active: true }] } : {}),
  });
  await act(async () => { await useAuthStore.getState().setAuth(testUser('admin'), 'tok'); });
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const Picker = () => { useParties('customer'); return null; };
  let known: { id: string }[] | undefined;
  const onCreated = jest.fn(() => { known = client.getQueryData(['local', 'parties']); });
  const onClose = jest.fn();
  render(<QueryClientProvider client={client}><Picker /><PartyFormSheet visible type="customer" onClose={onClose} onCreated={onCreated} /></QueryClientProvider>);
  await type('Name', 'New Shop');
  await press('Save party');
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onCreated).toHaveBeenCalledWith(created);
  expect(known?.map((p) => p.id)).toEqual(['p9']);
});

test('adds a batch from the item page', async () => {
  const server = await open('/inventory/items/i2/batches', { routes: { 'GET /items/i2': () => ({ data: syrup }), 'GET /items/i2/batches': () => ({ data: [] }) } });
  await press('Add batch');
  await type('Batch number', 'B-2');
  await type('Selling price (₹)', '90');
  await press('Save');
  await waitFor(() => expect(sent(server, 'POST', '/items/i2/batches')).toEqual([
    { batch_number: 'B-2', manufacturing_date: null, expiry_date: null, purchase_price: null, selling_price: 90 },
  ]));
});

test.each([
  ['/inventory/godowns', 'Add godown', 'Name', 'Depot', '/godowns', { name: 'Depot', code: null, address: null, is_default: false }],
  ['/inventory/item-groups', 'Add item group', 'Name', 'Medicine', '/item-groups', { name: 'Medicine', parent_id: null }],
])('%s creates a record', async (url, add, label, value, endpoint, body) => {
  const server = await open(url);
  await press(add);
  await type(label, value);
  await press('Save');
  await waitFor(() => expect(sent(server, 'POST', endpoint)).toEqual([body]));
});

test('creates a unit', async () => {
  const server = await open('/settings/units');
  await press('Add unit');
  await type('Code', 'KG');
  await type('Label', 'Kilograms');
  await press('Save');
  await waitFor(() => expect(sent(server, 'POST', '/units')).toEqual([{ value: 'KG', label: 'Kilograms', status: 'active' }]));
});

test('stock summary shows low stock and reorder alerts', async () => {
  await open('/inventory/stock-summary', { routes: {
    'GET /stock-summary': () => ({ data: [{ item_id: 'i1', godown_id: 'g1', current_stock: '3.000', item, godown: { name: 'Main' } }], current_page: 1, last_page: 1 }),
    'GET /stock-ledger/reorder-alerts': () => ({ data: [{ item_id: 'i1', item_name: 'Soap', sku: 'SP1', unit: 'PCS', reorder_level: 5, current_stock: 3, deficit: 2 }] }),
  } });
  expect(await screen.findByText('Low stock')).toBeTruthy();
  fireEvent.press(await screen.findByText('Reorder (1)'));
  expect(await screen.findByText('Short by 2 PCS')).toBeTruthy();
});

test('item movements show stock before the period and the balance after each', () => {
  const m = (id: string, date: string, quantity: string, godown_id = 'g1') => ({ id, date: `${date}T12:00:00Z`, created_at: `${date}T12:00:00Z`, quantity, godown_id }) as unknown as Movement;
  const all = [m('c', '2026-04-10', '-0.200'), m('a', '2026-04-01', '10.300'), m('b', '2026-04-05', '-3.000'), m('d', '2026-04-20', '5'), m('x', '2026-04-06', '7', 'g2')];
  const r = runningBalance(all, { from: '2026-04-05', to: '2026-04-10', godownId: 'g1' });
  expect(r.rows.map((x) => [x.movement.id, x.balance])).toEqual([['b', 7.3], ['c', 7.1]]);
  expect(r).toMatchObject({ opening: 10.3, totalIn: 0, totalOut: 3.2, closing: 7.1 });
  expect(runningBalance(all).closing).toBe(19.1);
});

test('expiry, GST halves and group nesting', () => {
  expect(['2026-04-09T00:00:00.000000Z', '2026-04-10', '2026-05-10', '2026-05-11', null].map((d) => expiryStatus(d, '2026-04-10')))
    .toEqual(['expired', 'soon', 'soon', 'ok', 'none']);
  expect(halfRate(18)).toBe(9);
  const groups = [{ id: 'a', parent_id: null }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: 'b' }, { id: 'd', parent_id: 'gone' }] as any[];
  expect(buildGroupTree(groups).map((n) => n.group.id)).toEqual(['a', 'd']);
  expect([...withDescendants(groups, 'b')]).toEqual(['b', 'c']);
});

const move = (id: string, quantity: string, t = 'purchase') => ({ id, item_id: 'i1', godown_id: 'g1', type: t, date: '2026-04-05T00:00:00.000000Z', created_at: '2026-04-06T00:00:00.000000Z', quantity, rate: '10.00', value: '50.00', narration: null, item, godown: { name: 'Main' }, batch: null });
const page = (data: unknown[]) => () => ({ data, current_page: 1, last_page: 1 });

test.each<[string, Server['routes'], (string | RegExp)[]]>([
  ['/inventory/items', { 'GET /items': page([{ ...syrup, item_group: { name: 'Medicine' } }]) }, ['Syrup', 'Batch', /SY1 · Medicine/]],
  ['/inventory/items/i1/movements', { 'GET /items/i1': () => ({ data: item }), 'GET /items/i1/movements': page([move('m1', '5.000'), move('m2', '-2.000', 'sale')]) }, ['Balance 3', '3 PCS']],
  ['/inventory/stock-ledger', { 'GET /stock-ledger': page([move('m1', '-2.000', 'sale')]) }, ['Soap', 'Sale', /-2/]],
  ['/inventory/batches', { 'GET /batches': () => ({ data: [{ id: 'b1', item_id: 'i2', batch_number: 'B-1', manufacturing_date: null, expiry_date: '2020-01-01T00:00:00.000000Z', purchase_price: null, selling_price: '9.00', current_stock: 4, item: syrup }] }) }, ['1 expired', 'Stock: 4 PCS', /01 Jan 2020/]],
  ['/inventory/item-groups', { 'GET /item-groups': page([{ id: 'a', name: 'Medicine', parent_id: null, is_active: true }]) }, ['Medicine']],
  ['/parties/p1', { 'GET /parties/p1': () => ({ data: { id: 'p1', name: 'Ann', type: 'customer', is_active: true, state_code: '27', credit_limit: '0.00', opening_balance: '100.00', balance_type: 'dr' } }), 'GET /parties/p1/balance': () => ({ data: { balance: -250, balance_abs: 250, type: 'cr' } }) }, ['We owe them', 'Maharashtra', /250\.00 Cr/]],
])('%s shows its data', async (url, routes, texts) => {
  await open(url, { routes });
  for (const text of texts) expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
});
