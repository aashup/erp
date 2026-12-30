import { AppRegistry } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';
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

test('a crash while the app loads is reported and shows a message', async () => {
  const server = fakeServer({ 'POST /crash-reports': () => ({}) });
  const g = globalThis as any;
  g.__DEV__ = false; // while developing, the error goes to React Native's own error screen instead
  const register = jest.spyOn(AppRegistry, 'registerComponent').mockReturnValue('main');
  try { require('../index'); } finally { g.__DEV__ = true; }
  const [name, screenOf] = register.mock.calls.at(-1)!;
  expect(name).toBe('main');
  const FirstScreen = screenOf();
  render(<FirstScreen />);
  expect(screen.getByText('The app could not start')).toBeTruthy();
  await waitFor(() => expect(server.calls.map((c) => c.body)).toMatchObject([{ kind: 'fatal', message: 'Error: module broke while loading' }]));
  expect(waiting()).toEqual([]);
});

test('a crash in the outermost layout shows the message and is reported', async () => {
  jest.useRealTimers();
  const server = fakeServer({ 'POST /crash-reports': () => ({}) });
  mockLayoutBroken = true;
  renderRouter('./app');
  expect(await screen.findByText('This screen crashed')).toBeTruthy();
  await waitFor(() => expect(server.calls.map((c) => c.body?.message)).toContain('Error: outermost layout broke'));
});
