import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as Print from 'expo-print';
import { buildTree, escapeHtml, flatten, inFinancialYear, readAmount, receiptNumber, reportHtml, rowDate, voucherLines, type EntryLine } from '@/components/accounting/logic';
import { discardEntry, useOutboxStore } from '@/lib/outbox';
import { dateToUtcIso, localDateToUtcRange, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, reply, testUser } from '@/testing/server';

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));

const year = new Date().getFullYear();
const FY = { id: 'fy-1', label: `${year}`, start_date: `${year}-01-01T00:00:00.000000Z`, end_date: `${year}-12-31T00:00:00.000000Z`, is_current: true };
const group = (code: string, name: string) => ({ id: `g-${code}`, code, name });
const LEDGERS = [
  { id: 'cash', name: 'Cash', group: group('1220', 'Cash-in-hand') },
  { id: 'bank', name: 'HDFC Bank', group: group('1210', 'Bank Accounts') },
  { id: 'rent', name: 'Rent', group: group('5200', 'Indirect Expenses') },
  { id: 'power', name: 'Electricity', group: group('5200', 'Indirect Expenses') },
];
const PARTIES = [
  { id: 'p-1', name: 'Asha Stores', type: 'customer', is_active: true, debtor_ledger_id: 'l-1', creditor_ledger_id: null },
  { id: 'p-2', name: 'Bharat Supply', type: 'vendor', is_active: true, debtor_ledger_id: null, creditor_ledger_id: 'l-2' },
];
const page = (data: unknown[]) => ({ data, current_page: 1, last_page: 1, total: data.length });
const base = {
  'GET /sync/pull': () => ({ data: { parties: PARTIES }, synced_at: 't1', has_more: false, next_cursor: null }),
  'GET /financial-years': () => page([FY]),
  'GET /ledgers': () => page(LEDGERS),
  'GET /ledgers/*': () => ({ data: { balance: 500, balance_type: 'dr' } }),
};

async function open(url: string, routes: Record<string, (call: any) => unknown> = {}, role = 'admin') {
  const server = fakeServer({ ...base, ...routes });
  await useAuthStore.getState().setAuth(testUser(role), 'tok');
  renderRouter('./app', { initialUrl: url });
  return server;
}
const tap = async (find: Promise<any>) => { const el = await find; await act(async () => { fireEvent.press(el); }); };
const press = (label: string | RegExp) => tap(screen.findByLabelText(label));
const pick = async (field: RegExp, option: string) => { await press(field); await tap(screen.findByText(option)); };
const type = async (label: string, value: string) => fireEvent.changeText(await screen.findByLabelText(label), value);
const posts = (server: ReturnType<typeof fakeServer>, url: string) => server.calls.filter((c) => c.method === 'POST' && c.url === url).map((c) => c.body);

beforeEach(() => jest.useRealTimers());
afterEach(async () => {
  await act(async () => {
    for (const e of useOutboxStore.getState().entries) await discardEntry(e.id);
    await useAuthStore.getState().logout();
  });
  jest.clearAllMocks();
});

const line = (over: Partial<EntryLine>): EntryLine => ({ key: 'k', ledger_id: 'x', side: 'dr', amount: '1', narration: '', ...over });

describe('arithmetic', () => {
  test('amounts are positive with at most two decimals', () => {
    expect(readAmount('1,234.50')).toBe(1234.5);
    for (const bad of ['', '0', '-5', '1.005', 'abc', '1e3']) expect(readAmount(bad)).toBeNull();
  });

  test('payment and receipt vouchers balance to the paisa', () => {
    const lines = ['0.10', '0.20', '1005.01'].map((amount) => line({ amount }));
    const paid = voucherLines('payment', 'cash', lines);
    expect(paid[0]).toEqual({ ledger_id: 'cash', debit: 0, credit: 1005.31 });
    expect(paid[1]).toEqual({ ledger_id: 'x', debit: 0.1, credit: 0, narration: null });
    expect(voucherLines('receipt', 'cash', lines)[0]).toEqual({ ledger_id: 'cash', debit: 1005.31, credit: 0 });
  });

  test('groups add up their ledgers, and ledgers of a missing group stay visible', () => {
    const row = (account_id: string, parent_id: string | null, amount: number, is_group = false) => ({ account_id, name: account_id, parent_id, is_group, amount });
    const tree = buildTree([row('G', null, 0, true), row('H', 'G', 0, true), row('a', 'H', 0.1), row('b', 'G', 0.2), row('z', 'G', 0), row('lost', 'gone', 5)], (r) => [r.amount]);
    expect(tree.map((n) => [n.row.name, n.totals[0]])).toEqual([['G', 0.3], ['lost', 5]]);
    expect(flatten(tree, true).map((f) => [f.node.row.name, f.depth])).toEqual([['G', 0], ['H', 1], ['a', 2], ['b', 1], ['lost', 0]]);
    expect(flatten(tree, true, new Set()).map((f) => f.node.row.name)).toEqual(['G', 'lost']);
  });

  test('receipt numbers follow the web format and differ between documents', () => {
    expect(receiptNumber('receipt', '1a2b3c4d-0000-4000-8000-000000000000', '2026-04-01')).toBe('REC-20260401-1A2B3C4D');
    expect(receiptNumber('payment', 'ffffffff-0000-4000-8000-000000000000', '2026-04-01')).toBe('PAY-20260401-FFFFFFFF');
  });

  test('dates: raw database times and financial year limits', () => {
    expect(rowDate('2026-04-01 00:00:00')).toBe('2026-04-01T00:00:00Z');
    expect(rowDate('2026-04-01T00:00:00.000000Z')).toBe('2026-04-01T00:00:00.000000Z');
    const fy = { start_date: '2026-04-01T00:00:00Z', end_date: '2027-03-31T00:00:00Z' } as never;
    expect(['2026-04-01', '2027-03-31'].map((d) => inFinancialYear(d, fy))).toEqual([true, true]);
    expect(['2026-03-31', '2027-04-02'].map((d) => inFinancialYear(d, fy))).toEqual([false, false]);
  });

  test('printed text is escaped', () => {
    expect(escapeHtml(`<b>"A" & 'B'</b>`)).toBe('&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;');
    expect(reportHtml({ title: 'T', head: ['A'], textColumns: 1, rows: [{ cells: ['<script>'] }] }, 'X & Co')).not.toMatch(/<script>|X & Co/);
  });
});

test('a payment voucher is posted as credit cash, debit each line', async () => {
  const server = await open('/accounting/vouchers/new', { 'POST /vouchers': () => ({ data: { id: 'v1', voucher_number: 'PAY-00001' } }) });
  await screen.findByText('Total');
  await waitFor(() => expect(server.calls.some((c) => c.url === '/financial-years')).toBe(true));
  await waitFor(() => expect(screen.queryByText('Loading ledgers…')).toBeNull());
  await pick(/^Payment from:/, 'Cash');
  await pick(/^Ledger 1:/, 'Rent');
  await type('Amount 1 (₹)', '1200.50');
  await press('Add line');
  await pick(/^Ledger 2:/, 'Electricity');
  await type('Amount 2 (₹)', '300.25');
  await type('Narration', 'October');
  await press('Create payment');
  await waitFor(() => expect(posts(server, '/vouchers')).toHaveLength(1));
  expect(posts(server, '/vouchers')[0]).toEqual({
    voucher_type: 'payment', voucher_date: dateToUtcIso(todayLocalDate()), financial_year_id: 'fy-1', narration: 'October',
    lines: [
      { ledger_id: 'cash', debit: 0, credit: 1500.75 },
      { ledger_id: 'rent', debit: 1200.5, credit: 0, narration: null },
      { ledger_id: 'power', debit: 300.25, credit: 0, narration: null },
    ],
  });
});

test('a journal that is out by one paisa cannot be saved, and the server reason is shown', async () => {
  const server = await open('/accounting/vouchers/new', { 'POST /vouchers': () => { throw reply(422, { message: 'Total debit must equal total credit' }); } });
  fireEvent.press(await screen.findByText('Journal'));
  await waitFor(() => expect(screen.queryByText('Loading ledgers…')).toBeNull());
  await pick(/^Ledger 1:/, 'Rent');
  await pick(/^Ledger 2:/, 'Cash');
  await type('Amount 1 (₹)', '100');
  await type('Amount 2 (₹)', '99.99');
  await press('Create journal');
  expect(posts(server, '/vouchers')).toHaveLength(0);
  await type('Amount 2 (₹)', '100');
  await press('Create journal');
  expect(await screen.findByText('Total debit must equal total credit')).toBeTruthy();
  expect(posts(server, '/vouchers')[0].lines).toEqual([
    { ledger_id: 'rent', debit: 100, credit: 0, narration: null }, { ledger_id: 'cash', debit: 0, credit: 100, narration: null },
  ]);
});

test('a receipt sends its own id and number; offline it waits in the list', async () => {
  const server = await open('/accounting/payments/new');
  await screen.findByText('Select party');
  await pick(/^Party:/, 'Asha Stores');
  await type('Amount (₹)', '250.5');
  server.online = false;
  await press('Save receipt');
  expect(await screen.findByText('Receipt from Asha Stores')).toBeTruthy();
  expect(screen.getByText('Waiting to be sent')).toBeTruthy();
  const [entry] = useOutboxStore.getState().entries;
  expect(entry.payload).toEqual({
    party_id: 'p-1', type: 'receipt', receipt_number: receiptNumber('receipt', entry.id, todayLocalDate()), receipt_date: dateToUtcIso(todayLocalDate()),
    amount: 250.5, payment_mode: 'cash', reference_number: null, bank_name: null, notes: null,
  });
});

test('a payment to a customer warns that nothing will be posted', async () => {
  await open('/accounting/payments/new');
  await screen.findByText('Select party');
  fireEvent.press(screen.getByText('Payment (you pay)'));
  await pick(/^Party:/, 'Asha Stores');
  expect(await screen.findByText(/has no creditor ledger/)).toBeTruthy();
});

const TB = {
  data: [
    { account_id: 'g', name: 'Current Assets', code: '1200', type: 'asset', parent_id: null, is_group: true, opening_debit: 0, opening_credit: 0, txn_debit: 0, txn_credit: 0, closing_debit: 0, closing_credit: 0 },
    { account_id: 'cash', name: 'Cash', code: '1220', type: 'asset', parent_id: 'g', is_group: false, opening_debit: 0, opening_credit: 0, txn_debit: 0, txn_credit: 0, closing_debit: 0, closing_credit: 0 },
  ],
  summary: { total_debit: 0, total_credit: 0, difference: 0 },
};

test('trial balance: zero message, then groups open to ledgers and prints', async () => {
  await open('/accounting/trial-balance', { 'GET /reports/trial-balance': () => TB });
  expect(await screen.findByText(`All accounts have zero balance for FY ${year}`)).toBeTruthy();
  await press('Show all accounts');
  expect(screen.queryByLabelText(/^Cash,/)).toBeNull();
  await press(/^Current Assets/);
  expect(await screen.findByLabelText(/^Cash,/)).toBeTruthy();
  await press('Print or share');
  expect((Print.printAsync as jest.Mock).mock.calls[0][0].html).toContain('Current Assets');
});

test('a ledger opened from a report keeps its dates and shows server balances', async () => {
  const server = await open('/reports/account-books/ledger?ledgerId=cash&from=2026-05-01&to=2026-05-31', {
    'GET /reports/ledger-transactions': () => ({
      ledger: { id: 'cash', name: 'Cash', group_name: 'Cash-in-hand', opening_debit: 100, opening_credit: 0 },
      data: [{ voucher_id: 'v1', voucher_number: 'PAY-00001', voucher_date: '2026-05-02 00:00:00', voucher_type: 'payment', narration: null, debit: 0, credit: 150, balance: -50 }],
      closing_balance: -50,
    }),
  });
  expect(await screen.findByText('₹100.00 Dr')).toBeTruthy();
  expect(screen.getByText('₹50.00 Cr')).toBeTruthy();
  expect(screen.getByText('₹150.00 Cr')).toBeTruthy();
  const { params } = server.calls.find((c) => c.url === '/reports/ledger-transactions')!;
  expect(params).toMatchObject({ ledger_id: 'cash', ...localDateToUtcRange('2026-05-01', '2026-05-31') });
});

test('balance sheet adds stock and a loss to the right sides', async () => {
  const row = (account_id: string, t: string, dr: number, cr: number) => ({ ...TB.data[1], account_id, name: account_id, type: t, parent_id: null, closing_debit: dr, closing_credit: cr });
  await open('/accounting/balance-sheet', { 'GET /reports/balance-sheet': () => ({
    data: [row('Bank', 'asset', 70, 0), row('Capital', 'equity', 0, 100), row('Input GST', 'liability', 10, 0)],
    summary: { total_assets: 70, total_liabilities_equity: 90, net_profit: 15, is_profit: false, closing_stock: 5, difference: 0 },
  }) });
  expect(await screen.findByLabelText('Input GST, (₹10.00)')).toBeTruthy();
  expect(screen.getByText('(₹15.00)')).toBeTruthy();
  expect(screen.getAllByText('₹75.00')).toHaveLength(4); // both sides, in the summary and as totals
  expect(screen.getByText('Balanced')).toBeTruthy();
});

test('a new ledger sends what the API expects', async () => {
  const server = await open('/accounting/ledgers/new', { 'GET /accounting-groups': () => page([{ ...group('5200', 'Indirect Expenses'), type: 'expense', ledgers: [] }]) });
  await type('Ledger name', 'Tea');
  await pick(/^Under group:/, 'Indirect Expenses');
  await type('Opening balance (₹)', '10.50');
  await press('Save ledger');
  await waitFor(() => expect(posts(server, '/ledgers')).toHaveLength(1));
  expect(posts(server, '/ledgers')[0]).toEqual({
    name: 'Tea', alias: null, group_id: 'g-5200', opening_balance: 10.5, opening_type: 'dr', opening_date: null,
    is_bill_wise: false, is_cost_center_applicable: false, allow_manual_entry: true,
  });
});

const PAYMENT = {
  'GET /payment-receipts/pay-1': () => ({ data: { id: 'pay-1', type: 'payment', receipt_number: 'PAY-1', receipt_date: '2026-05-02T00:00:00Z', amount: '10.00', payment_mode: 'cash', party: { name: 'Bharat Supply' } } }),
  'GET /payment-receipts/pay-1/journal': () => ({ data: null }),
};
test.each([['admin', true], ['manager', false]])('%s can delete a payment: %s', async (role, allowed) => {
  await open('/accounting/payments/pay-1', PAYMENT, role);
  expect(await screen.findByText('No journal entry was posted')).toBeTruthy();
  expect(!!screen.queryByLabelText('Delete')).toBe(allowed);
});

test('a voucher shows its lines and offers no edit or delete', async () => {
  await open('/accounting/vouchers/v1', { 'GET /vouchers/v1': () => ({ data: { id: 'v1', voucher_number: 'JOU-1', voucher_date: '2026-05-02T00:00:00Z', voucher_type: 'journal', is_posted: true, source: 'manual', lines: [
    { id: 'a', debit: '10.10', credit: '0.00', ledger: { name: 'Rent' } }, { id: 'b', debit: '0.00', credit: '10.10', ledger: { name: 'Cash' } }] } }) });
  expect(await screen.findByText('₹10.10 Cr')).toBeTruthy();
  expect(screen.getByText('Balanced')).toBeTruthy();
  expect(screen.queryByLabelText(/Edit|Delete/)).toBeNull();
});

const GROUPS = [
  { ...group('5200', 'Indirect Expenses'), type: 'expense', parent_id: null, balance_type: 'dr', is_system: true, is_active: true, ledgers: [{ id: 'rent', name: 'Rent' }] },
  { ...group('5201', 'Travel'), type: 'expense', parent_id: 'g-5200', balance_type: 'dr', is_system: false, is_active: true, ledgers: [] },
];
test('chart of accounts: search opens groups, only own groups can be deleted, a new group is saved', async () => {
  const server = await open('/accounting/accounts', { 'GET /accounting-groups': () => page(GROUPS) });
  await screen.findByLabelText(/^Indirect Expenses/);
  expect(screen.queryByLabelText(/^Travel/)).toBeNull();
  await type('Search', 'tra');
  expect(await screen.findByLabelText(/^Travel/)).toBeTruthy();
  expect(screen.getByLabelText('Delete Travel')).toBeTruthy();
  expect(screen.queryByLabelText('Delete Indirect Expenses')).toBeNull();
  expect(screen.queryByLabelText('Rent')).toBeNull();
  await press('New group');
  await type('Name', 'Fuel');
  await type('Code', '5300');
  await press('Save group');
  await waitFor(() => expect(posts(server, '/accounting-groups')).toEqual([{ name: 'Fuel', code: '5300', type: 'asset', parent_id: null, balance_type: 'dr' }]));
});

test('default groups can be loaded into an empty company', async () => {
  const server = await open('/accounting/accounts');
  await press('Load default groups');
  await waitFor(() => expect(posts(server, '/accounting-groups/load-defaults')).toHaveLength(1));
});

const BOOK = { id: 'cash', name: 'Cash', group_name: 'Cash-in-hand', opening_debit: 0, opening_credit: 0 };
test.each<[string, string, unknown, RegExp]>([
  ['/reports/account-books/cash-book', '/reports/cash-book', { ledger: BOOK, data: [], closing_balance: 0 }, /No transactions in this period/],
  ['/reports/account-books/bank-book', '/reports/bank-book', { banks: [], selected_ledger: null, data: [], closing_balance: 0 }, /No bank accounts found/],
  ['/reports/account-books/day-book', '/reports/day-book', { data: [{ voucher_id: 'v', voucher_number: 'CON-1', voucher_date: '2026-05-02T00:00:00Z', voucher_type: 'contra', narration: null, lines: [], total_debit: 5, total_credit: 5 }], summary: { total_debit: 5, total_credit: 5 } }, /CON-1/],
  ['/accounting/profit-and-loss', '/reports/profit-and-loss', { data: [{ account_id: 's', name: 'Sales', type: 'income', parent_id: null, is_group: false, amount: 100 }], summary: { total_income: 100, total_expense: 0, opening_stock: 0, closing_stock: 20, net_profit_loss: 120, is_profit: true } }, /Total income/],
  ['/accounting/vouchers', '/vouchers', page([{ id: 'v', voucher_number: 'CON-9', voucher_date: '2026-05-02T00:00:00Z', voucher_type: 'contra', is_posted: true, lines: [] }]), /CON-9/],
  ['/accounting/ledgers', '/ledgers', page(LEDGERS), /HDFC Bank/],
])('%s opens for the selected year', async (url, endpoint, body, text) => {
  const server = await open(url, { [`GET ${endpoint}`]: () => body });
  expect(await screen.findByText(text)).toBeTruthy();
  await waitFor(() => expect(server.calls.filter((c) => c.url === endpoint).at(-1)?.params.financial_year_id).toBe('fy-1'));
});

test('audit trail reads its page numbers from meta and shows what changed', async () => {
  const entry = { id: 7, created_at: '2026-05-02T10:00:00+00:00', event: 'updated', description: 'updated', subject_type: 'ledger', subject_id: 'l', subject_label: 'Rent', causer: null,
    properties: { old: { name: 'Rant' }, attributes: { name: 'Rent' } } };
  await open('/accounting/audit-trail', {
    'GET /reports/audit-trail/filters': () => ({ users: [], subject_types: [], events: ['updated'] }),
    'GET /reports/audit-trail': () => ({ data: [entry], meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 } }) });
  await tap(screen.findByText('Rent'));
  expect(await screen.findByText('Before: Rant')).toBeTruthy();
  expect(screen.getByText('After: Rent')).toBeTruthy();
});
