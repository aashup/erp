import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import * as Print from 'expo-print';
import { renderRouter } from 'expo-router/testing-library';
import { salaryTotals, evenPercentages, percentTotal, splitSalary } from '@/components/payroll/shared';
import { scaleTop, shortRupees } from '@/components/dashboard/SalesChart';
import { buildCodes, checkDigit, encodeBarcode, labelsHtml } from '@/components/settings/barcodes';
import { readTallyXml } from '@/components/settings/tallyFile';
import { previewTemplate, starterTemplate } from '@/components/settings/thermal';
import { clearDownloadedData } from '@/lib/db';
import { todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import { fakeServer, reply, testUser } from '@/testing/server';

jest.setTimeout(30000);
jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));

type Server = ReturnType<typeof fakeServer>;
const page = (data: unknown[]) => ({ data, current_page: 1, last_page: 1, total: data.length });
const pull = () => ({ data: {}, synced_at: '2026-01-01T00:00:00Z', has_more: false, next_cursor: null });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 100)); });
const start = async (url: string, routes: Parameters<typeof fakeServer>[0] = {}, role: string | null = 'admin') => {
  const server = fakeServer({ 'GET /sync/pull': pull, ...routes });
  if (role) await act(async () => { await useAuthStore.getState().setAuth(testUser(role), 'tok'); });
  renderRouter('./app', { initialUrl: url });
  jest.useRealTimers(); // renderRouter turns fake ones on
  if (role) await waitFor(() => expect(server.calls.some((c) => c.url === '/sync/pull')).toBe(true));
  await settle();
  return server;
};
const press = async (label: string) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.press(el); }); await settle(); };
const pick = async (label: string, option: string) => {
  await press(label);
  const search = screen.queryByPlaceholderText('Search'); // long lists draw only their first rows
  if (search) await act(async () => { fireEvent.changeText(search, option); });
  const all = await screen.findAllByText(option); await act(async () => { fireEvent.press(all[all.length - 1]); });
  await settle();
};
const type = async (label: string, text: string) => { const el = await screen.findByLabelText(label); await act(async () => { fireEvent.changeText(el, text); }); };
const sent = (server: Server, method: string, url: string) => server.calls.filter((c) => c.method === method && c.url === url).map((c) => c.body);

let alert: jest.SpyInstance;
beforeEach(() => {
  jest.useRealTimers();
  // Press the action button of every confirmation
  alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
});
afterEach(async () => {
  await act(async () => {
    await useAuthStore.getState().logout();
    await clearDownloadedData();
    useFYStore.setState({ selectedFY: null, allFYs: [] });
  });
});

const stats = {
  total_sales: 1180, sales_taxable: 1000, sales_cgst: 90, sales_sgst: 90, sales_igst: 0, net_revenue: 1000,
  total_purchase: 2360, purchase_taxable: 2000, purchase_cgst: 180, purchase_sgst: 180, purchase_igst: 0,
  gst_output: 180, gst_output_cgst: 90, gst_output_sgst: 90, gst_output_igst: 0, gst_input_credit: 360, gst_input_cgst: 180, gst_input_sgst: 180, gst_input_igst: 0, payable_tax: -180,
};
const dashboard = {
  'GET /dashboard/stats': () => ({ data: stats }),
  'GET /dashboard/chart': () => ({ data: { labels: ['Nov 2026', 'Dec 2026'], sales: [500, 1000], purchase: [2000, 0], revenue: [450, 900] } }),
  'GET /dashboard/collection': () => ({ data: { total: 700, cash: 200, account: 500, need_to_collect: 480 } }),
  'GET /reports/profit-and-loss': () => ({ data: [], summary: { total_income: 1000, total_expense: 2000, opening_stock: 0, closing_stock: 1500, net_profit_loss: 500, is_profit: true } }),
};

describe('dashboard', () => {
  test('shows an admin all figures, and draws bars to scale', async () => {
    await start('/', dashboard);
    expect((await screen.findAllByText('₹1,180.00')).length).toBeGreaterThan(0); // sales, and cash + account + due
    expect(screen.getByText('₹2,360.00')).toBeTruthy();
    expect(screen.getByText(/Input credit is more than output tax/)).toBeTruthy();
    expect(screen.getByText('Net profit')).toBeTruthy();
    const height = (id: string) => [screen.getByTestId(id).props.style].flat()[0].height;
    expect(height('bar-purchase-0')).toBe(150); // 2000 is the top of the scale
    expect(height('bar-sales-1')).toBe(75);
  });

  test('a salesman sees sales only, and refused figures do not break the page', async () => {
    const server = await start('/', { ...dashboard, 'GET /dashboard/collection': () => { throw reply(403, { message: 'Not allowed' }); } }, 'salesman');
    expect(await screen.findByText('₹1,180.00')).toBeTruthy();
    expect(screen.queryByText('₹2,360.00')).toBeNull();
    expect(screen.queryByText('GST payable')).toBeNull();
    expect(screen.queryByTestId('bar-purchase-0')).toBeNull();
    expect(screen.getByText('Not allowed')).toBeTruthy();
    expect(server.calls.some((c) => c.url === '/reports/profit-and-loss')).toBe(false);
  });

  test('chart scale', () => {
    expect([0, 7, 1000, 1100, 2100, 6000].map(scaleTop)).toEqual([1, 10, 1000, 2000, 2500, 10000]);
    expect([0, 950, 1500, 120000, 25000000].map(shortRupees)).toEqual(['₹0', '₹950', '₹1.5K', '₹1.2L', '₹2.5Cr']);
  });
});

test('registers a company and signs in, without keeping the password', async () => {
  const { permissions, company, ...user } = testUser('admin');
  const server = await start('/register', { 'POST /register': () => ({ data: { user, company, permissions, token: 'new-token' } }) }, null);
  await type('Company name', 'Asha Stores');
  await type('GSTIN', '27abcde1234f1z5');
  await type('Your name', 'Asha');
  await type('Email', 'asha@example.com');
  await type('Password', 'test-pass-1');
  await type('Repeat the password', 'test-pass-2');
  await press('Create company');
  expect(screen.getByText('The two passwords are not the same')).toBeTruthy();
  await type('Repeat the password', 'test-pass-1');
  await press('Create company');
  expect(sent(server, 'POST', '/register')).toEqual([{
    company_name: 'Asha Stores', gstin: '27ABCDE1234F1Z5', state: 'Maharashtra', state_code: '27', name: 'Asha', email: 'asha@example.com',
    password: 'test-pass-1', password_confirmation: 'test-pass-1',
  }]);
  expect(useAuthStore.getState().user).toMatchObject({ company: { name: 'Demo Traders' }, permissions });
  expect(JSON.stringify(useAuthStore.getState())).not.toContain('test-pass');
});

test('changes the password, and keeps permissions when the profile is saved', async () => {
  const { permissions, ...user } = testUser('accountant');
  const server = await start('/profile', { 'PUT /auth/profile': (c) => ({ data: { ...user, ...c.body } }) }, 'accountant');
  await type('Phone', '98765');
  await press('Save details');
  expect(sent(server, 'PUT', '/auth/profile')).toEqual([{ name: 'accountant user', email: 'accountant@demo.com', phone: '98765' }]);
  expect(useAuthStore.getState().user).toMatchObject({ phone: '98765', permissions });
  await type('Current password', 'old-pass-1'); await type('New password', 'new-pass-1'); await type('Repeat new password', 'new-pass-1');
  await press('Change password');
  expect(sent(server, 'PUT', '/auth/password')).toEqual([{ current_password: 'old-pass-1', password: 'new-pass-1', password_confirmation: 'new-pass-1' }]);
  expect(screen.getByLabelText('New password').props.value).toBe('');
  await press('Sign out on all devices');
  expect(sent(server, 'POST', '/logout-all')).toHaveLength(1);
  expect(useAuthStore.getState().isAuthenticated).toBe(false);
});

const entry = (id: string, name: string, net: string, extra = {}) => ({
  id, employee_id: `emp-${id}`, employee: { id: `emp-${id}`, name }, present_days: 26, basic: net, hra: '0', da: '0', conveyance: '0', medical: '0', special_allowance: '0',
  gross_salary: net, pf_employee: '0', esi_employee: '0', professional_tax: '0', tds: '0', total_deductions: '0', net_salary: net, is_paid: false, ...extra,
});
const run = (status: string) => ({ id: 'r1', month: 11, year: 2026, working_days: 26, status, total_gross: '30000.50', total_deductions: '0', total_net: '30000.50', total_pf_employer: '0', total_esi_employer: '0', entries: [entry('e1', 'Ravi', '10000.50'), entry('e2', 'Sita', '20000.00')] });
const banks = { 'GET /ledgers': () => page([{ id: 'cash', name: 'Cash' }, { id: 'bank', name: 'SBI' }]) };

describe('payroll', () => {
  test('generates a run and opens it', async () => {
    const server = await start('/payroll/runs/new', { 'POST /payroll-runs/generate': () => ({ data: { id: 'r1' } }), 'GET /payroll-runs/r1': () => ({ data: run('draft') }) });
    await pick(`Month: ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][new Date().getMonth()]}`, 'November');
    await type('Year', '2026');
    await type('Working days', '25');
    await press('Generate');
    expect(sent(server, 'POST', '/payroll-runs/generate')).toEqual([{ month: 11, year: 2026, working_days: 25 }]);
    expect(await screen.findByText('Ravi')).toBeTruthy();
  });

  test('edits days and approves with the amount in the question', async () => {
    const server = await start('/payroll/runs/r1', { 'GET /payroll-runs/r1': () => ({ data: run('draft') }), 'PATCH /payroll-runs/r1/approve': () => ({ data: { ...run('approved'), entries: undefined, voucher_id: 'v1' } }) });
    await act(async () => { fireEvent.press((await screen.findAllByLabelText('Days'))[0]); });
    await type('Days present', '27');
    await press('Save');
    expect(sent(server, 'PATCH', '/payroll-runs/r1/entries/e1')).toEqual([]);
    await type('Days present', '20');
    await press('Save');
    expect(sent(server, 'PATCH', '/payroll-runs/r1/entries/e1')).toEqual([{ present_days: 20 }]);
    await press('Approve');
    expect(alert.mock.calls.at(-1)[1]).toContain('₹30,000.50');
    expect(sent(server, 'PATCH', '/payroll-runs/r1/approve')).toHaveLength(1);
  });

  test('pays only the chosen employees, from the chosen account', async () => {
    const server = await start('/payroll/runs/r1', { ...banks, 'GET /payroll-runs/r1': () => ({ data: run('approved') }) });
    await press('Pay Sita');
    await press('Pay 1');
    await pick('Pay from: Cash', 'SBI');
    await press('Pay ₹20,000.00');
    expect(alert.mock.calls.at(-1)[1]).toContain('₹20,000.00 to 1 employee');
    expect(sent(server, 'PATCH', '/payroll-runs/r1/mark-paid')).toEqual([{ entry_ids: ['e2'], payment_ledger_id: 'bank' }]);
  });

  test('hides approving and paying without payroll.edit', async () => {
    await start('/payroll/runs/r1', { 'GET /payroll-runs/r1': () => ({ data: run('draft') }) }, 'accountant');
    expect(await screen.findByText('Ravi')).toBeTruthy();
    for (const label of ['Approve', 'Days', 'Delete']) expect(screen.queryByLabelText(label)).toBeNull();
  });

  test('creates an employee, then sets a salary split by percentage', async () => {
    const employee = { id: 'emp1', name: 'Ravi', joining_date: '2026-04-01', employment_type: 'permanent', is_active: true, is_pf_applicable: true, is_esi_applicable: true };
    const server = await start('/payroll/employees/new', {
      ...banks, 'POST /employees': () => ({ data: employee }), 'GET /employees/emp1': () => ({ data: employee }),
      'GET /employees/emp1/salary-structure': () => ({ data: null }), 'GET /employees/emp1/advance-balance': () => ({ outstanding: 0, vouchers: [] }),
      'GET /company-settings': () => ({ data: { salary_distribution_percentages: '{"basic":60,"hra":30,"bonus":10}' } }),
      'GET /salary-component-definitions': () => ({ data: [{ id: 'bonus', name: 'Bonus', type: 'earning', is_active: true }, { id: 'loan', name: 'Loan', type: 'deduction', is_active: true }] }),
    });
    await type('Name', 'Ravi');
    await press('Save');
    expect(sent(server, 'POST', '/employees')).toEqual([{
      name: 'Ravi', gender: null, date_of_birth: null, phone: null, email: null, address: null, city: null, state: null, department_id: null, designation_id: null,
      joining_date: todayLocalDate(), employment_type: 'permanent', bank_account_name: null, bank_account_no: null, bank_ifsc: null, bank_name: null, pan: null, pf_number: null, esi_number: null,
      is_pf_applicable: true, is_esi_applicable: true,
    }]);
    await press('Set salary');
    await type('Total monthly salary', '25000');
    await type('Loan', '500');
    await press('Save salary');
    expect(sent(server, 'POST', '/employees/emp1/salary-structure')).toEqual([{
      effective_from: todayLocalDate(), basic: 15000, hra: 7500, da: 0, conveyance: 0, medical: 0, special_allowance: 0, professional_tax: 0, tds_amount: 0,
      custom_components: [{ definition_id: 'bonus', name: 'Bonus', type: 'earning', amount: 2500 }, { definition_id: 'loan', name: 'Loan', type: 'deduction', amount: 500 }],
    }]);
    await press('Pay an advance');
    await type('Amount', '1000');
    await press('Pay');
    expect(alert.mock.calls.at(-1)[1]).toContain('₹1,000.00 to Ravi');
    expect(sent(server, 'POST', '/employees/emp1/advance')).toEqual([{ payment_ledger_id: 'cash', amount: 1000, advance_date: todayLocalDate() }]);
  });

  test('salary arithmetic', () => {
    expect(salaryTotals({ basic: '10000.10', hra: '0.20', professional_tax: '200', custom_components: [{ type: 'earning', amount: 99.7 }, { type: 'deduction', amount: 50 }] }))
      .toEqual({ gross: 10100, deductions: 250, net: 9850 });
    expect(splitSalary(9999, ['a', 'b'], { a: 33.33 })).toEqual({ a: 3332.67, b: 0 });
    for (const n of [1, 3, 6, 7, 11]) expect(percentTotal(Object.values(evenPercentages(Array.from({ length: n }, (_, i) => `k${i}`))))).toBe(100);
  });
});

describe('users, groups and branches', () => {
  test('creates a user', async () => {
    const server = await start('/users/new', { 'GET /branches': () => page([{ id: 'b1', name: 'Head office' }]) });
    await type('Name', 'Meena');
    await type('Email', 'meena@example.com');
    await pick('Role: Salesman', 'Accountant');
    await pick('Branch: not selected', 'Head office');
    await press('Save');
    expect(sent(server, 'POST', '/users')).toEqual([{ name: 'Meena', email: 'meena@example.com', phone: null, role: 'accountant', branch_id: 'b1', is_active: true }]);
  });

  test('shows a generated password until it is saved', async () => {
    await start('/users/new', {
      'GET /branches': () => page([]),
      'POST /users': (c) => ({ data: { id: 'u1', ...c.body }, temporary_password: 'Temp12345678' }),
    });
    await type('Name', 'Meena');
    await type('Email', 'meena@example.com');
    await press('Save');
    expect(await screen.findByText('Temp12345678')).toBeTruthy();
    await press("I've saved it");
    expect(screen.queryByText('Temp12345678')).toBeNull();
  });

  test('an admin sets a new password; a short one cannot be sent', async () => {
    const user = { id: 'u1', name: 'Meena', email: 'm@example.com', role: 'salesman', is_active: true };
    const server = await start('/users/u1/edit', { 'GET /users/u1': () => ({ data: user }), 'GET /branches': () => page([]), 'PUT /users/u1': () => ({ data: user }) });
    await type('New password', 'short');
    await press('Save');
    expect(sent(server, 'PUT', '/users/u1')).toEqual([]);
    await type('New password', 'long-enough-1');
    await press('Save');
    expect(sent(server, 'PUT', '/users/u1')).toEqual([expect.objectContaining({ role: 'salesman', password: 'long-enough-1' })]);
  });

  test('a manager can neither add users nor set passwords', async () => {
    const user = { id: 'u1', name: 'Meena', email: 'm@example.com', role: 'salesman', is_active: true };
    await start('/users', { 'GET /users': () => page([user]), 'GET /branches': () => page([]) }, 'manager');
    expect(await screen.findByText('Meena')).toBeTruthy();
    expect(screen.queryByLabelText('Add user')).toBeNull();
    screen.unmount();
    await start('/users/u1/edit', { 'GET /users/u1': () => ({ data: user }), 'GET /branches': () => page([]) }, 'manager');
    expect(await screen.findByLabelText('Phone')).toBeTruthy();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  test('a manager cannot delete a user', async () => {
    await start('/users/u1', { 'GET /users/u1': () => ({ data: { id: 'u1', name: 'Meena', email: 'm@example.com', role: 'salesman', is_active: true } }) }, 'manager');
    expect(await screen.findByLabelText('Edit')).toBeTruthy();
    expect(screen.queryByLabelText('Delete')).toBeNull();
  });

  test('a manager can see groups but not change them', async () => {
    const group = { uuid: 'g1', name: 'cashier', permissions: [{ uuid: 'p1', name: 'sales.view' }] };
    await start('/groups', { 'GET /roles': () => page([group]) }, 'manager');
    expect(await screen.findByText('cashier')).toBeTruthy();
    expect(screen.queryByLabelText('Add group')).toBeNull();
    screen.unmount();
    await start('/groups/g1', { 'GET /roles/g1': () => ({ data: group }) }, 'manager');
    expect(await screen.findByText('Permissions')).toBeTruthy();
    expect(screen.queryByLabelText('Edit')).toBeNull();
  });

  test('changes the permissions of a system group without renaming it', async () => {
    const view = { uuid: 'p1', name: 'sales.view' }; const create = { uuid: 'p2', name: 'sales.create' };
    const server = await start('/groups/g1', { 'GET /roles/g1': () => ({ data: { uuid: 'g1', name: 'salesman', permissions: [view] } }), 'GET /permissions': () => ({ data: { sales: { 0: view, 2: create } } }) });
    expect(screen.queryByLabelText('Delete')).toBeNull();
    await press('Edit');
    await press('Create');
    await press('Save');
    expect(sent(server, 'PUT', '/roles/g1')).toEqual([{ permissions: ['p1', 'p2'] }]);
  });

  test('creates a branch', async () => {
    const server = await start('/branches/new');
    await type('Name', 'Pune');
    await pick('State: not selected', 'Maharashtra (27)');
    await press('Save');
    expect(sent(server, 'POST', '/branches')).toEqual([{ name: 'Pune', code: null, address: null, city: null, state_code: '27', state: 'Maharashtra' }]);
  });
});

describe('settings', () => {
  test('saves the company, and never sends back the masked key', async () => {
    const company = { id: 'company-1', name: 'Demo Traders', state: 'Maharashtra', state_code: '27', gstin: null };
    const server = await start('/settings/base', {
      'GET /companies/company-1': () => ({ data: company }), 'PUT /companies/company-1': (c) => ({ data: { ...company, ...c.body } }),
      'GET /company-settings': () => ({ data: { ocr_api_key: '••••••••wxyz', ocr_model: 'gpt-4o', default_groups_loaded: '1' } }),
    });
    await press('Edit details');
    await pick('State: Maharashtra (27)', 'Karnataka (29)');
    await press('Save');
    expect(sent(server, 'PUT', '/companies/company-1')[0]).toMatchObject({ name: 'Demo Traders', state: 'Karnataka', state_code: '29', email: null });
    expect(useAuthStore.getState().user?.company?.state_code).toBe('29');
    await press('Change');
    await press('Save');
    expect(sent(server, 'PUT', '/company-settings')).toEqual([{ settings: { ocr_provider: 'openai', ocr_model: 'gpt-4o' } }]);
  });

  test('adds a financial year and saves only changed numbers', async () => {
    const counters = [{ id: 'c1', document_type: 'sales_invoice', prefix: 'SI', next_number: 5 }, { id: 'c2', document_type: 'receipt', prefix: null, next_number: 1 }];
    const now = new Date(); const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const label = (n: number) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
    const fy = { id: 'fy1', label: label(y), start_date: `${y}-04-01`, end_date: `${y + 1}-03-31`, is_current: true, is_locked: false };
    const server = await start('/settings/financial-years', { 'GET /financial-years': () => page([fy]), 'GET /document-counters': () => ({ data: counters, is_locked: false }) });
    await press('Add financial year');
    await press('Save');
    expect(sent(server, 'POST', '/financial-years')).toEqual([{ label: label(y + 1), start_date: `${y + 1}-04-01`, end_date: `${y + 2}-03-31`, is_current: false }]);
    await press('Numbers');
    await type('Receipt next number', '40');
    await press('Save');
    expect(server.calls.filter((c) => c.method === 'PUT').map((c) => [c.url, c.body])).toEqual([['/document-counters/c2', { prefix: null, next_number: 40 }]]);
  });

  test('previews and saves a thermal template', async () => {
    const server = await start('/settings/thermal-templates/new');
    await type('Template name', 'Counter');
    await press('Preview');
    const { html, width } = (Print.printAsync as jest.Mock).mock.calls.at(-1)[0];
    expect(html).toContain('Demo Traders');
    expect(html).not.toContain('{{');
    expect(width).toBe(164);
    await press('Save');
    expect(sent(server, 'POST', '/thermal-templates')).toEqual([{ name: 'Counter', html_content: starterTemplate('2inch'), paper_size: '2inch', is_default: false }]);
  });

  test('preview leaves out empty sections and prints unknown names as typed', () => {
    expect(previewTemplate('{{-- note --}}{{#if igst_total}}IGST{{/if}}{{#if cgst_total}}CGST {{cgst_total}}{{/if}} {{nope}}')).toBe('CGST 900.00 {{nope}}');
  });

  test('imports ledgers from Tally after asking', async () => {
    const server = await start('/settings/tally-import', { 'POST /tally/import-ledgers': () => ({ created: 3, skipped: 1, failed: 1, errors: [{ entity: 'ledger', name: 'Odd', reason: 'No group' }], created_names: ['A', 'B', 'C'] }) });
    await press('Import ledgers');
    expect(alert).toHaveBeenCalled();
    expect(sent(server, 'POST', '/tally/import-ledgers')).toEqual([{ mode: 'live', connection_method: 'xml' }]);
    expect(await screen.findByText('Odd: No group')).toBeTruthy();
  });

  test('reads Tally files in UTF-8 and UTF-16', () => {
    const xml = '<?xml version="1.0" encoding="UTF-16"?><ENVELOPE>₹</ENVELOPE>';
    const utf16 = (big: boolean) => new Uint8Array([0xfeff, ...[...xml].map((c) => c.charCodeAt(0))].flatMap((u) => (big ? [u >> 8, u & 255] : [u & 255, u >> 8])));
    for (const big of [true, false]) expect(readTallyXml(utf16(big))).toBe('<?xml version="1.0"?><ENVELOPE>₹</ENVELOPE>');
    expect(readTallyXml(new TextEncoder().encode('<ENVELOPE>₹</ENVELOPE>'))).toBe('<ENVELOPE>₹</ENVELOPE>');
    expect(() => readTallyXml(new TextEncoder().encode('PK zip'))).toThrow('not an XML file');
  });

  test('labels: numbering, check digits and printing', async () => {
    expect(buildCodes('A-', 98, '-Z', 3)).toEqual(['A-098-Z', 'A-099-Z', 'A-100-Z']);
    expect(['400638133393', '7351353', '03600029145'].map(checkDigit)).toEqual([1, 7, 2]);
    expect(() => encodeBarcode('EAN13', '123')).toThrow('exactly 12 digits');
    expect(labelsHtml({ format: 'CODE128', codes: ['<b>'], columns: 2, size: 100, height: 60, showText: true })).toContain('&lt;b&gt;');
    await start('/settings/utility');
    await type('How many (1 to 500)', '3');
    await press('Print 3 labels');
    expect((Print.printAsync as jest.Mock).mock.calls.at(-1)[0].html.match(/<svg/g)).toHaveLength(3);
  });
});
