/** Saving while offline and sending later (src/lib/sync.ts), against a pretend server. */
import 'fake-indexeddb/auto';
import 'react-hot-toast'; // before `window` exists below, or it looks for a real page
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { join } from 'node:path';
import { createServer } from 'vite';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window = Object.assign(new EventTarget(), {
  desktop: { serverUrl: 'https://erp.example', setTheme() {} }, location: { origin: 'app://erp', pathname: '/' }, localStorage,
});
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: {} });

const vite = await createServer({
  configFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
  resolve: { alias: { '@': join(import.meta.dirname, '../src') } },
});
const load = (file) => vite.ssrLoadModule(join(import.meta.dirname, '../src/lib', file));
const { default: api } = await load('axios.ts');
const { db } = await load('db.ts');
const sync = await load('sync.ts');
const connection = await load('connection.ts');
after(() => { connection.reportReached(true); db.close(); return vite.close(); });

/** `respond(method, path, body)` returns the answer's data, or throws a status number; null = unreachable. */
let respond;
const calls = [];
api.defaults.adapter = async (config) => {
  const path = config.url;
  const body = config.data ? JSON.parse(config.data) : undefined;
  const fail = (status, data) => Object.assign(new Error(`status ${status}`), {
    isAxiosError: true, config, response: status ? { status, data, config, headers: {} } : undefined,
  });
  if (!respond) throw fail(0);
  calls.push({ method: config.method, path, body });
  const answer = respond(config.method, path, body);
  if (typeof answer === 'number') throw fail(answer, { message: 'Refused' });
  return { status: 200, statusText: '', headers: { 'content-type': 'application/json' }, config, data: answer };
};
const emptyServer = (method, path, body) => {
  if (path === '/sync/pull') return { data: {}, synced_at: 'now', has_more: false, next_cursor: null };
  if (path === '/sync/push') return { synced_count: body.changes.length, failed: [] };
  return { data: method === 'get' ? [] : { ...body, invoice_number: 'INV-1' } };
};
const posts = (path) => calls.filter((c) => c.method === 'post' && c.path === path);

const line = { item_id: 'i', quantity: 2, rate: 100, gst_rate: 18 };
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  store.clear();
  store.set('user', JSON.stringify({ id: 'u', company_id: 'A' }));
  calls.length = 0;
  respond = emptyServer;
  connection.reportReached(true);
});

test('a waiting sale shows whole rupees as the server will save it, a purchase keeps its paise', async () => {
  respond = null;
  const lines = [{ item_id: 'i', quantity: 1, rate: 785.08, gst_rate: 12 }];
  await sync.saveDocument('sales', 'create', 's1', { party_id: 'p', lines });
  await sync.saveDocument('purchase', 'create', 'p1', { party_id: 'p', invoice_number: 'V-1', lines });
  assert.equal((await db.salesInvoices.get('s1')).grand_total, 879);
  assert.equal((await db.purchaseInvoices.get('p1')).grand_total, 879.28);
});

test('an invoice saved offline is sent once, under the same id', async () => {
  respond = null;
  assert.equal(await sync.saveDocument('sales', 'create', 'inv', { party_id: 'p', lines: [line] }), 'queued');
  assert.equal((await db.salesInvoices.get('inv')).grand_total, 236);
  assert.equal(await sync.getPendingCount(), 1);

  respond = emptyServer;
  connection.reportReached(true);
  await Promise.all([sync.syncAll(), sync.syncAll()]);
  await sync.syncAll();
  assert.deepEqual(posts('/sales-invoices').map((c) => c.body.id), ['inv']);
  assert.equal((await db.salesInvoices.get('inv')).invoice_number, 'INV-1');
  assert.equal(await sync.getPendingCount(), 0);
});

test('editing an invoice that was never sent still creates it', async () => {
  respond = null;
  await sync.saveDocument('purchase', 'create', 'inv', { lines: [line] });
  respond = emptyServer;
  connection.reportReached(true);
  assert.equal(await sync.saveDocument('purchase', 'update', 'inv', { lines: [{ ...line, quantity: 5 }] }), 'queued');
  await sync.syncAll();
  assert.equal(posts('/purchase-invoices')[0].body.lines[0].quantity, 5);
});

test('a refused document is kept with the reason, and does not block the next', async () => {
  respond = null;
  await sync.saveDocument('receipt', 'create', 'bad', { amount: 1 });
  await sync.saveDocument('receipt', 'create', 'good', { amount: 2 });
  respond = (m, p, b) => (b?.id === 'bad' ? 422 : emptyServer(m, p, b));
  connection.reportReached(true);
  await sync.syncAll();
  const waiting = await sync.waitingDocuments();
  assert.deepEqual(waiting.map((d) => [d.id, d.error]), [['bad', 'Refused']]);

  respond = emptyServer;
  await sync.retryDocument(waiting[0]);
  await sync.syncAll();
  assert.equal(await sync.getPendingCount(), 0);
});

test('a refusal while online is shown to the user, not saved for later', async () => {
  respond = () => 422;
  await assert.rejects(sync.saveDocument('sales', 'create', 'inv', { lines: [line] }));
  assert.equal(await sync.getPendingCount(), 0);
});

test('a POS bill survives a lost connection', async () => {
  respond = null;
  const local = { id: 'bill', company_id: 'A', invoice_number: 'OFFLINE', sync_status: 'pending' };
  assert.equal((await sync.saveCheckout({ id: 'bill', lines: [line] }, local)).queued, true);
  respond = emptyServer;
  connection.reportReached(true);
  await sync.syncAll();
  assert.deepEqual(posts('/pos/checkout').map((c) => c.body.id), ['bill']);
});

test('a POS bill saved online counts as sent, whatever the server calls it', async () => {
  respond = (m, p, b) => (p === '/pos/checkout' ? { data: { ...b, sync_status: 'pending' } } : emptyServer(m, p, b));
  const { invoice, queued } = await sync.saveCheckout({ id: 'bill', lines: [line] }, {});
  assert.deepEqual([invoice.sync_status, queued], ['synced', false]);
});

test('a party created offline is pushed before the bills that use it', async () => {
  respond = null;
  const { record, queued } = await sync.saveMaster('parties', { name: 'Ram' }, () => api.post('/parties', { name: 'Ram' }));
  assert.equal(queued, true);
  await sync.saveDocument('sales', 'create', 'inv', { party_id: record.id, lines: [line] });
  respond = emptyServer;
  connection.reportReached(true);
  await sync.syncAll();
  const order = calls.filter((c) => c.method === 'post').map((c) => c.path);
  assert.deepEqual(order, ['/sync/push', '/sales-invoices']);
});

test('a party saved online leaves no second copy to push', async () => {
  await sync.saveMaster('parties', { name: 'Ram' }, () => api.post('/parties', { id: 'server-id', name: 'Ram' }));
  assert.deepEqual((await db.parties.toArray()).map((p) => [p.id, p.sync_status]), [['server-id', 'synced']]);
  await sync.syncAll();
  assert.equal(posts('/sync/push').length, 0);
});

test("logging out keeps unsent work, and another company's user does not send it", async () => {
  respond = null;
  await sync.saveDocument('sales', 'create', 'inv', { lines: [line] });
  await sync.saveMaster('parties', { name: 'Ram' }, () => api.post('/parties', {}));
  await sync.clearLocalData();
  respond = emptyServer;
  connection.reportReached(true);
  store.set('user', JSON.stringify({ id: 'x', company_id: 'B' }));
  await sync.syncAll();
  assert.equal(calls.filter((c) => c.method === 'post').length, 0);
  store.set('user', JSON.stringify({ id: 'u', company_id: 'A' }));
  assert.equal(await sync.getPendingCount(), 2);
  await sync.syncAll();
  assert.equal(await sync.getPendingCount(), 0);
});

test('a page opened before can be opened again offline, by the same user only', async () => {
  respond = (m, p) => (p === '/trial-balance' ? { data: ['row'] } : emptyServer(m, p));
  await api.get('/trial-balance', { params: { financial_year_id: 'f' } });
  await new Promise((r) => setTimeout(r, 50));
  respond = null;
  assert.deepEqual((await api.get('/trial-balance', { params: { financial_year_id: 'f' } })).data, { data: ['row'] });
  await assert.rejects(api.get('/trial-balance', { params: { financial_year_id: 'other' } }));
  store.set('user', JSON.stringify({ id: 'x', company_id: 'B' }));
  await assert.rejects(api.get('/trial-balance', { params: { financial_year_id: 'f' } }));
});
