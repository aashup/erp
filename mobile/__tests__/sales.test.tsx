import { Alert } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { discardEntry, refreshOutbox, saveDocument, useOutboxStore } from '@/lib/outbox';
import { dateToUtcIso, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import { fakeServer, reply, testUser } from '@/testing/server';

const today = todayLocalDate();
const pull = () => ({
  synced_at: 'T1', has_more: false, next_cursor: null,
  data: {
    parties: [
      { id: 'p-far', name: 'Far Traders', type: 'customer', state_code: '29', is_active: true },
      { id: 'p-near', name: 'Near Traders', type: 'customer', state_code: '27', is_active: true },
    ],
    godowns: [{ id: 'g1', name: 'Main', is_default: true, is_active: true }],
    items: [{ id: 'i1', name: 'Soap', unit: 'PCS', selling_price: '50.00', cgst: '9.00', sgst: '9.00', igst: '18.00', is_active: true, is_batch_tracked: false }],
    item_alternate_units: [{ id: 'u1', item_id: 'i1', unit: 'BOX', conversion_factor: '10.0000', selling_price: null, is_default_sale: true }],
    stock_balances: [{ id: 'i1:g1:none', item_id: 'i1', godown_id: 'g1', batch_id: null, quantity: 15 }],
  },
});
const line = { id: 'l1', item_id: 'i1', godown_id: null, batch_id: 'b1', quantity: '2.000', unit: 'PCS', conversion_factor: '1.0000', rate: '50.00', discount_percent: '0.00', gst_rate: '18.00', taxable_amount: '100.00', item: { id: 'i1', name: 'Soap', unit: 'PCS' } };
const invoice = (extra = {}) => ({
  id: 'inv1', invoice_number: 'INV-1', party_id: 'p-near', party: pull().data.parties[1], branch_id: 'br1', sales_order_id: 'so1', invoice_date: dateToUtcIso(today), due_date: null,
  status: 'confirmed', is_inter_state: false, taxable_amount: '100.00', cgst_total: '9.00', sgst_total: '9.00', igst_total: '0.00', grand_total: '118.00', amount_paid: '18.00', balance_due: '100.00', lines: [line], ...extra,
});
const order = (extra = {}) => ({
  id: 'so1', so_number: 'SO-1', party_id: 'p-near', party: pull().data.parties[1], so_date: dateToUtcIso(today), expected_delivery_date: null, status: 'draft',
  total_amount: '100.00', gst_amount: '18.00', grand_total: '118.00', notes: null, lines: [line], ...extra,
});

const open = async (initialUrl: string, routes = {}, role = 'admin') => {
  const server = fakeServer({ 'GET /sync/pull': pull, ...routes });
  await useAuthStore.getState().setAuth(testUser(role), 'tok');
  renderRouter('./app', { initialUrl });
  jest.useRealTimers();
  return server;
};
const press = async (label: string) => { await act(async () => { fireEvent.press(await screen.findByLabelText(label)); }); };
const pick = async (field: string, option: string) => {
  await press(`${field}: not selected`);
  const found = await screen.findAllByText(option);
  await act(async () => { fireEvent.press(found[found.length - 1]); });
};
const accept = () => jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons?.[1].onPress?.(); });
const sent = (server: ReturnType<typeof fakeServer>, method: string) => server.calls.filter((c) => c.method === method);
const addSoap = async (quantity: string) => {
  await press('Add item');
  await pick('Item', 'Soap');
  fireEvent.changeText(screen.getByLabelText('Quantity'), quantity);
  await press('Done');
};

afterEach(async () => {
  jest.restoreAllMocks();
  for (const e of await refreshOutbox()) await discardEntry(e.id);
  await act(async () => { await useAuthStore.getState().logout(); await useFYStore.getState().clearFY(); });
});

test('creates an invoice, using IGST for a customer in another state', async () => {
  const server = await open('/sales/invoices/new', { 'GET /sales-invoices/*': () => ({ data: invoice() }) });
  await press('Save invoice');
  expect(await screen.findByText('Customer is required')).toBeTruthy();
  expect(await screen.findByText('Add at least one item')).toBeTruthy();
  await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));

  await addSoap('2');
  await pick('Customer', 'Far Traders');
  expect(await screen.findByText('IGST')).toBeTruthy();
  expect(await screen.findByText('Soap, Main')).toBeTruthy(); // 15 in stock, 20 needed
  await press('Save invoice');
  await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
  expect(sent(server, 'POST')[0]).toMatchObject({ url: '/sales-invoices' });
  expect(sent(server, 'POST')[0].body).toEqual({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/), party_id: 'p-far', invoice_number: null, invoice_date: dateToUtcIso(today), due_date: today, is_inter_state: true, notes: null,
    lines: [{ item_id: 'i1', godown_id: 'g1', batch_id: null, quantity: 2, unit: 'BOX', conversion_factor: 10, rate: 50, discount_percent: 0, gst_rate: 18 }],
  });
  expect(await screen.findByText('Balance due')).toBeTruthy(); // the saved invoice
});

test('shows why the server refused an invoice', async () => {
  const server = await open('/sales/invoices/new', { 'POST /sales-invoices': () => { throw reply(422, { message: 'x', errors: { invoice_date: ['No financial year found for the selected date'] } }); } });
  await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));
  await addSoap('1');
  await pick('Customer', 'Near Traders');
  await press('Save invoice');
  expect(await screen.findByText('No financial year found for the selected date')).toBeTruthy();
  expect(await refreshOutbox()).toHaveLength(0);
});

test('editing a draft keeps its branch, order, batch and number', async () => {
  const server = await open('/sales/invoices/inv1/edit', { 'GET /sales-invoices/inv1': () => ({ data: invoice({ status: 'draft' }) }), 'PUT /sales-invoices/inv1': () => ({ data: invoice() }) });
  await waitFor(() => expect(screen.getAllByText('Soap').length).toBeGreaterThan(0)); // items have arrived by sync
  await press('Update invoice');
  await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
  expect(sent(server, 'PUT')[0].body).toMatchObject({
    party_id: 'p-near', invoice_number: 'INV-1', branch_id: 'br1', sales_order_id: 'so1', is_inter_state: false,
    lines: [{ item_id: 'i1', batch_id: 'b1', godown_id: 'g1', quantity: 2, rate: 50, gst_rate: 18 }],
  });
});

test('receives part of the balance and never more than is due', async () => {
  const server = await open('/sales/invoices/inv1', { 'GET /sales-invoices/inv1': () => ({ data: invoice() }), 'GET /reports/party-ledger': () => ({ data: [], closing_balance: 100 }) });
  await press('Receive payment');
  fireEvent.changeText(screen.getByLabelText('Amount (₹)'), '100.01');
  await press('Save receipt');
  expect(await screen.findByText(/Amount cannot be more than/)).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Amount (₹)'), '40');
  expect(await screen.findByText(/60\.00 will remain due/)).toBeTruthy();
  server.online = false;
  await press('Save receipt');
  await waitFor(() => expect(useOutboxStore.getState().entries).toHaveLength(1));
  expect(useOutboxStore.getState().entries[0]).toMatchObject({ kind: 'payment-receipt', payload: {
    party_id: 'p-near', type: 'receipt', sales_invoice_id: 'inv1', receipt_date: dateToUtcIso(today), amount: 40, payment_mode: 'cash', reference_number: null, bank_name: null, notes: 'Receipt for invoice INV-1',
    receipt_number: expect.stringMatching(/^REC-\d{8}-[0-9A-F]{6}$/),
  } });
  // The unsent receipt already counts, so the same money cannot be taken twice
  expect(await screen.findByText('Received, not sent yet')).toBeTruthy();
  expect(await screen.findByText(/60\.00/)).toBeTruthy();
});

test('a salesman can cancel an invoice but not receive payment', async () => {
  accept();
  const server = await open('/sales/invoices/inv1', { 'GET /sales-invoices/inv1': () => ({ data: invoice() }) }, 'salesman');
  await screen.findByText('Balance due');
  expect(screen.queryByLabelText('Receive payment')).toBeNull();
  await press('Cancel invoice');
  await waitFor(() => expect(sent(server, 'POST').find((c) => c.url === '/sales-invoices/bulk-cancel')?.body).toEqual({ ids: ['inv1'] }));
});

test('the list shows unsent invoices and cancels only confirmed ones', async () => {
  accept();
  const server = await open('/sales/invoices', { 'GET /sales-invoices': () => ({ current_page: 1, last_page: 1, data: [invoice(), invoice({ id: 'inv2', invoice_number: 'INV-2', status: 'draft' })] }) });
  await screen.findByText('INV-1');
  server.online = false;
  await act(async () => { await saveDocument('sales-invoice', 'off1', {}, { title: 'Offline Buyer', amount: 10, date: today }); });
  server.online = true;
  expect(await screen.findByText('Offline Buyer')).toBeTruthy();
  expect(screen.getByText('Waiting')).toBeTruthy();
  await press('Select');
  await act(async () => { fireEvent.press(screen.getByText('INV-1')); });
  await act(async () => { fireEvent.press(screen.getByText('INV-2')); });
  await press('Cancel 1 selected');
  await waitFor(() => expect(sent(server, 'POST').find((c) => c.url === '/sales-invoices/bulk-cancel')?.body).toEqual({ ids: ['inv1'] }));
});

test('an accountant can look at orders but not create or change them', async () => {
  await open('/sales/orders', { 'GET /sales-orders': () => ({ current_page: 1, last_page: 1, data: [order()] }) }, 'accountant');
  await screen.findByText('SO-1');
  expect(screen.queryByLabelText('New order')).toBeNull();
});

test('creates an order in base units', async () => {
  const server = await open('/sales/orders/new', { 'POST /sales-orders': () => ({ data: order() }), 'GET /sales-orders/*': () => ({ data: order() }) });
  await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));
  await addSoap('2');
  await pick('Customer', 'Near Traders');
  await press('Save order');
  await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
  expect(sent(server, 'POST')[0]).toMatchObject({ url: '/sales-orders' });
  expect(sent(server, 'POST')[0].body).toEqual({
    party_id: 'p-near', so_date: dateToUtcIso(today), expected_delivery_date: today, notes: null,
    lines: [{ item_id: 'i1', quantity: 20, rate: 50, discount_percent: 0, gst_rate: 18 }],
  });
});

test('confirming an order opens the invoice it made', async () => {
  accept();
  const server = await open('/sales/orders/so1', {
    'GET /sales-orders/so1': () => ({ data: order() }), 'GET /sales-invoices/inv1': () => ({ data: invoice() }),
    'PATCH /sales-orders/so1/status': () => ({ data: order({ status: 'confirmed', sales_invoices: [{ id: 'inv1' }] }) }),
  });
  await press('Confirm and create invoice');
  await waitFor(() => expect(sent(server, 'PATCH')[0].body).toEqual({ status: 'confirmed' }));
  expect(await screen.findByText('Balance due')).toBeTruthy();
});
