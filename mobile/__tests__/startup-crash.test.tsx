import { screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import Storage from 'expo-sqlite/kv-store';
import { fakeServer } from '@/testing/server';

const waiting = () => JSON.parse(Storage.getItemSync('crashReports') ?? '[]');
beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => undefined); Storage.setItemSync('crashReports', '[]'); });

jest.mock('expo-router/entry', () => { throw new Error('module broke while loading'); });
let mockLayoutBroken = false;
jest.mock('../hooks/useOnlineStatus', () => ({ useOnlineStatus: () => {
  if (mockLayoutBroken) throw new Error('outermost layout broke');
  return true;
} }));

test('a crash while the app loads is caught, because reporting starts first', () => {
  fakeServer().online = false;
  const g = globalThis as any;
  const original = g.ErrorUtils;
  let handler: any;
  g.ErrorUtils = { getGlobalHandler: () => () => undefined, setGlobalHandler: (h: any) => { handler = h; } };
  try { require('../index'); } catch (e) { handler(e, true); } // React Native passes loading errors to the handler
  g.ErrorUtils = original;
  expect(waiting()).toMatchObject([{ kind: 'fatal', message: 'Error: module broke while loading' }]);
});

test('a crash in the outermost layout shows the message and is reported', async () => {
  jest.useRealTimers();
  const server = fakeServer({ 'POST /crash-reports': () => ({}) });
  mockLayoutBroken = true;
  renderRouter('./app');
  expect(await screen.findByText('This screen crashed')).toBeTruthy();
  await waitFor(() => expect(server.calls.map((c) => c.body?.message)).toContain('Error: outermost layout broke'));
});
