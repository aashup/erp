import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import Storage from 'expo-sqlite/kv-store';
import { reportCrash, sendCrashReports, startCrashReporting } from '@/lib/crashReport';
import { session } from '@/lib/session';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, reply, testUser } from '@/testing/server';

let mockBroken = '';
jest.mock('../app/(app)/profile', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: () => {
    if (mockBroken) throw new Error(mockBroken);
    return <Text>Profile works</Text>;
  } };
});

const REPORT = 'POST /crash-reports';
const sent = (server: ReturnType<typeof fakeServer>) => server.calls.filter((c) => c.url === '/crash-reports').map((c) => c.body);
const waiting = () => JSON.parse(Storage.getItemSync('crashReports') ?? '[]');

beforeEach(() => {
  jest.useRealTimers();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  Storage.setItemSync('crashReports', '[]');
});
afterEach(async () => { await act(async () => { await useAuthStore.getState().logout(); }); });

test('a crashed screen is reported, leaves the rest of the app working, and can be tried again', async () => {
  const { permissions, ...user } = testUser('admin');
  const server = fakeServer({ 'POST /login': () => ({ data: { user, permissions, token: 'tok' } }), [REPORT]: () => ({}) });
  renderRouter('./app');
  fireEvent.changeText(await screen.findByLabelText('Email'), 'a@demo.com');
  fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
  await act(async () => { fireEvent.press(screen.getByLabelText('Sign in')); });
  await waitFor(() => expect(session.token).toBe('tok'));
  await screen.findByText('Menu');

  mockBroken = 'profile broke';
  await act(async () => { router.push('/profile'); });
  expect(await screen.findByText('This screen crashed')).toBeTruthy();
  await waitFor(() => expect(sent(server)).toHaveLength(1));
  expect(sent(server)[0]).toMatchObject({ app: 'mobile', kind: 'render', message: 'Error: profile broke', page: 'profile' });
  expect(server.calls.find((c) => c.url === '/crash-reports')?.token).toBe('Bearer tok');
  expect(waiting()).toEqual([]);

  // Leaving works, and so does coming back once the cause is gone
  await act(async () => { router.back(); });
  await waitFor(() => expect(screen.queryByText('This screen crashed')).toBeNull());
  await act(async () => { router.push('/profile'); });
  mockBroken = '';
  fireEvent.press(await screen.findByText('Try again'));
  expect(await screen.findByText('Profile works')).toBeTruthy();
});

test('a crash without a connection is kept and sent later, once', async () => {
  const server = fakeServer({ [REPORT]: () => ({}) });
  server.online = false;
  reportCrash(new Error('offline crash'), 'render');
  reportCrash(new Error('offline crash'), 'render');
  await waitFor(() => expect(waiting()).toHaveLength(1));
  await sendCrashReports();
  expect(waiting()).toHaveLength(1);

  server.online = true;
  await waitFor(async () => { await sendCrashReports(); expect(waiting()).toEqual([]); });
  expect(sent(server)).toHaveLength(1);
});

test('a busy server keeps the report; a refused one is dropped', async () => {
  const server = fakeServer({ [REPORT]: () => { throw reply(429); } });
  reportCrash('plain text', 'error');
  await waitFor(() => expect(sent(server).length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 10));
  expect(waiting()).toMatchObject([{ message: 'Error: plain text' }]);

  server.routes[REPORT] = () => { throw reply(422); };
  await sendCrashReports();
  expect(waiting()).toEqual([]);
});

test('a released app sends a fatal crash before it closes, and closes anyway if that takes too long', async () => {
  const server = fakeServer({ [REPORT]: () => ({}) });
  const g = globalThis as any;
  const original = g.ErrorUtils;
  let handler: any; const closed = jest.fn(() => sent(server).length);
  g.ErrorUtils = { getGlobalHandler: () => closed, setGlobalHandler: (h: any) => { handler = h; } };
  startCrashReporting();
  g.ErrorUtils = original;
  g.__DEV__ = false;
  try {
    handler(new Error('crash on every start'), true);
    expect(closed).not.toHaveBeenCalled();
    await waitFor(() => expect(closed).toHaveReturnedWith(1));

    jest.useFakeTimers();
    server.routes[REPORT] = () => new Promise(() => undefined); // the server never answers
    handler(new Error('second'), true);
    await jest.advanceTimersByTimeAsync(3100);
    expect(closed).toHaveBeenCalledTimes(2);
    expect(waiting()).toMatchObject([{ message: 'Error: second' }]); // still saved for the next start
  } finally {
    g.__DEV__ = true;
  }
});

test('an error outside a screen is saved before the usual handler runs', () => {
  const server = fakeServer();
  server.online = false;
  const g = globalThis as any;
  const original = g.ErrorUtils;
  let handler: any; let savedFirst = 0;
  g.ErrorUtils = { getGlobalHandler: () => () => { savedFirst = waiting().length; }, setGlobalHandler: (h: any) => { handler = h; } };
  startCrashReporting();
  handler(new Error('tap broke'), true);
  g.ErrorUtils = original;
  expect(savedFirst).toBe(1);
  expect(waiting()[0]).toMatchObject({ kind: 'fatal', message: 'Error: tap broke' });
});
