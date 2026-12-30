import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import api from '@/lib/axios';
import { session } from '@/lib/session';
import { useAuthStore } from '@/store/authStore';
import { fakeServer, reply, testUser } from '@/testing/server';

const login = (role: string) => {
  const { permissions, ...user } = testUser(role);
  return { message: 'ok', data: { user, permissions, token: 'tok' } };
};
const signIn = async () => {
  fireEvent.changeText(await screen.findByLabelText('Email'), 'a@demo.com');
  fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
  await act(async () => { fireEvent.press(screen.getByLabelText('Sign in')); });
};
beforeEach(() => jest.useRealTimers());
afterEach(async () => { await act(async () => { await useAuthStore.getState().logout(); }); });

test('wrong password shows the reason and stays on the login page', async () => {
  fakeServer({ 'POST /login': () => { throw reply(422, { errors: { email: ['The provided credentials are incorrect.'] } }); } });
  renderRouter('./app');
  await signIn();
  expect(await screen.findByText('The provided credentials are incorrect.')).toBeTruthy();
  expect(session.token).toBeNull();
});

test.each([
  ['admin', ['Items', 'Audit Trail', 'Users'], []],
  ['manager', ['Audit Trail', 'Payroll Runs'], []],
  ['accountant', ['Trial Balance'], ['Audit Trail']],
  ['salesman', ['Items', 'Parties'], ['Trial Balance', 'Users', 'Payroll Runs', 'Company']],
])('%s sees the right menu', async (role, visible, hidden) => {
  fakeServer({ 'POST /login': () => login(role) });
  renderRouter('./app');
  await signIn();
  await waitFor(() => expect(session.token).toBe('tok'));
  fireEvent.press(await screen.findByText('Menu'));
  for (const label of visible) expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
  for (const label of hidden) expect(screen.queryByText(label)).toBeNull();
});

test('the menu search finds pages the user may open', async () => {
  fakeServer({ 'POST /login': () => login('salesman') });
  renderRouter('./app');
  await signIn();
  await waitFor(() => expect(session.token).toBe('tok'));
  fireEvent.press(await screen.findByText('Menu'));
  const box = await screen.findByLabelText('Search menu');

  fireEvent.changeText(box, 'customer'); // a keyword of Parties
  expect(screen.getByText('Parties')).toBeTruthy();
  expect(screen.queryByText('Items')).toBeNull();
  fireEvent.changeText(box, 'sales inv'); // group and page name together
  expect(screen.getByText('Invoices')).toBeTruthy();
  expect(screen.queryByText('Orders')).toBeNull();
  fireEvent.changeText(box, 'trial balance'); // not allowed for a salesman
  expect(screen.getByText('No page found for “trial balance”')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Clear search'));
  expect(screen.getByText('Items')).toBeTruthy();
  expect(screen.getByText('Sign out')).toBeTruthy();
});

test('an ended session returns to login', async () => {
  const server = fakeServer({ 'POST /login': () => login('admin') });
  renderRouter('./app');
  await signIn();
  await waitFor(() => expect(session.token).toBe('tok'));
  server.routes['GET /sync/pull'] = () => { throw reply(401); };
  await act(async () => { await api.get('/sync/pull').catch(() => undefined); });
  expect(await screen.findByLabelText('Email')).toBeTruthy();
});
