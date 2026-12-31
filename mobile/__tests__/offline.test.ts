import { getAll, getKv } from '@/lib/db';
import api from '@/lib/axios';
import { discardEntry, refreshOutbox, retryRejected, saveDocument, sendOutbox } from '@/lib/outbox';
import { pullChanges, syncNow, useSyncStore } from '@/lib/sync';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, lostAnswer, reply, testUser } from '@/testing/server';

const summary = { title: 'Walk-in', amount: 100, date: '2026-12-28' };
const auth = () => useAuthStore.getState();
const item = (id: string, extra = {}) => ({ id, name: id, is_active: true, ...extra });
const page = (data: object, extra = {}) => ({ data, synced_at: 'T1', has_more: false, next_cursor: null, ...extra });

beforeEach(async () => { fakeServer(); await auth().setAuth(testUser('admin'), 'token-a'); });
afterEach(async () => { for (const e of await refreshOutbox()) await discardEntry(e.id); });

test('a bill whose answer was lost is queued and resent with the same id', async () => {
  const saved = new Set<string>();
  let lose = true;
  const server = fakeServer({ 'POST /pos/checkout': (c) => { saved.add(c.body.id); if (lose) throw lostAnswer(); return { data: { id: c.body.id } }; } });
  expect(await saveDocument('pos-checkout', 'bill-1', { lines: [] }, summary)).toEqual({ queued: true, id: 'bill-1' });
  lose = false;
  expect(await sendOutbox()).toBe(1);
  expect([...saved]).toEqual(['bill-1']);
  expect(server.calls).toHaveLength(2);
  expect(await refreshOutbox()).toHaveLength(0);
});

test('pressing save again after queuing leaves nothing behind', async () => {
  const server = fakeServer({ 'POST /sales-invoices': (c) => ({ data: { id: c.body.id } }) });
  server.online = false;
  await saveDocument('sales-invoice', 'inv-1', {}, summary);
  server.online = true;
  expect((await saveDocument('sales-invoice', 'inv-1', {}, summary)).queued).toBe(false);
  expect(await refreshOutbox()).toHaveLength(0);
});

test('a refused bill is kept with the reason and does not block the others', async () => {
  let accept = false;
  const server = fakeServer({ 'POST /pos/checkout': (c) => {
    if (c.body.id === 'bad' && !accept) throw reply(422, { message: 'x', errors: { lines: ['Not enough stock'] } });
    return { data: { id: c.body.id } };
  } });
  server.online = false;
  await saveDocument('pos-checkout', 'bad', {}, summary);
  await saveDocument('pos-checkout', 'good', {}, summary);
  server.online = true;
  expect(await sendOutbox()).toBe(1);
  expect(await refreshOutbox()).toMatchObject([{ id: 'bad', status: 'rejected', error: 'Not enough stock' }]);
  expect(await sendOutbox()).toBe(0);
  accept = true;
  await retryRejected('bad');
  expect(await sendOutbox()).toBe(1);
});

test('a server fault keeps bills waiting, and a direct refusal is thrown to the form', async () => {
  const server = fakeServer({ 'POST /pos/checkout': () => { throw reply(500); } });
  server.online = false;
  await saveDocument('pos-checkout', 'b', {}, summary);
  server.online = true;
  expect(await sendOutbox()).toBe(0);
  expect(await refreshOutbox()).toMatchObject([{ status: 'pending' }]);
  await expect(saveDocument('pos-checkout', 'c', {}, summary)).rejects.toMatchObject({ response: { status: 500 } });
});

test('unsent bills survive sign-out and are sent only by the user who made them', async () => {
  const server = fakeServer();
  server.online = false;
  await saveDocument('pos-checkout', 'mine', {}, summary);
  await auth().logout();
  server.online = true;
  await auth().setAuth(testUser('salesman', 'other'), 'token-b');
  expect(await sendOutbox()).toBe(0);
  await auth().logout();
  await auth().setAuth(testUser('admin'), 'token-c');
  expect(await sendOutbox()).toBe(1);
  expect(server.calls.at(-1)).toMatchObject({ url: '/pos/checkout', token: 'Bearer token-c' });
});

test('signing out removes downloaded data', async () => {
  fakeServer({ 'GET /sync/pull': () => page({ items: [item('a')] }) });
  await pullChanges(['inventory.view']);
  expect(await getAll('items')).toHaveLength(1);
  await auth().logout();
  expect(await getAll('items')).toHaveLength(0);
  expect(await getKv('last_synced_at')).toBeNull();
});

test('sync follows pages, applies deletions and restarts after an interrupted download', async () => {
  let fail = true;
  const server = fakeServer({ 'GET /sync/pull': (c) => {
    if (!c.params.cursor) return page({ items: [item('a'), item('b')] }, { has_more: true, next_cursor: 'p2' });
    if (fail) throw reply(500);
    return page({ items: [item('c'), item('a', { deleted_at: 'now' })] });
  } });
  await expect(pullChanges(['inventory.view'])).rejects.toBeTruthy();
  expect(await getKv('last_synced_at')).toBeNull();
  fail = false;
  await pullChanges(['inventory.view']);
  expect((await getAll<{ id: string }>('items')).map((i) => i.id).sort()).toEqual(['b', 'c']);
  await pullChanges(['inventory.view']);
  expect(server.calls.at(-2)!.params.last_synced_at).toBe('T1');
});

test('data a role may not see is not stored, and new access downloads from the start', async () => {
  const server = fakeServer({ 'GET /sync/pull': () => page({ items: [item('a')], parties: [item('p')], vouchers: [item('v')], ledgers: [item('l')] }) });
  await pullChanges(['party.view']);
  expect(await getAll('items')).toHaveLength(0);
  expect(await getAll('vouchers')).toHaveLength(0);
  expect(await getAll('parties')).toHaveLength(1);
  await pullChanges(['party.view', 'inventory.view']);
  expect(server.calls.at(-1)!.params.last_synced_at).toBeUndefined();
  expect(await getAll('items')).toHaveLength(1);
});

test('a page opened before is readable offline, but only by the same user', async () => {
  const server = fakeServer({ 'GET /items': () => ({ data: [item('a')] }) });
  await api.get('/items', { params: { page: '1' } });
  await new Promise((r) => setTimeout(r, 20));
  server.online = false;
  expect((await api.get('/items', { params: { page: '1' } })).data.data).toHaveLength(1);
  await expect(api.get('/items', { params: { page: '2' } })).rejects.toBeTruthy();
  await auth().logout();
  await auth().setAuth(testUser('salesman', 'other'), 'token-b');
  await expect(api.get('/items', { params: { page: '1' } })).rejects.toBeTruthy();
});

test('a sync that cannot reach the server says so, until one works', async () => {
  const server = fakeServer({ 'GET /sync/pull': () => page({}) });
  server.online = false;
  expect(await syncNow([])).toBe(false);
  expect(useSyncStore.getState().error).toBe('Cannot reach the server. You may be offline.');
  server.online = true;
  expect(await syncNow([])).toBe(true);
  expect(useSyncStore.getState().error).toBeNull();
});
