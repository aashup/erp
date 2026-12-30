import { Appearance, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { session } from '@/lib/session';
import { accents, themeColors, type Accent } from '@/lib/theme';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';
import { fakeServer, testUser } from '@/testing/server';

/** WCAG contrast between two #rrggbb colours. */
function contrast(a: string, b: string) {
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const looks = accents.flatMap((a) => [false, true].map((dark) => [`${a.label} ${dark ? 'dark' : 'light'}`, a.value, dark] as [string, Accent, boolean]));
test.each(looks)('text can be read in %s', (_name, accent, dark) => {
  const c = themeColors(dark, accent);
  const pairs = {
    text: [c.text, c.bg], card: [c.text, c.card], mutedCard: [c.muted, c.card], link: [c.primary, c.card], picked: [c.primaryDark, c.primaryLight], pickedPrice: [c.primary, c.primaryLight],
    textOnPicked: [c.text, c.primaryLight], button: [c.onFill, c.primary], delete: [c.onFill, c.danger], saved: [c.onFill, c.success], info: [c.onFill, c.text], neutral: [c.text, c.border],
    dangerCard: [c.danger, c.card], dangerPale: [c.danger, c.dangerLight], successPale: [c.success, c.successLight], warningCard: [c.warning, c.card], warningPale: [c.warning, c.warningLight],
  };
  const bad = Object.entries(pairs).map(([name, [a, b]]) => [name, +contrast(a, b).toFixed(2)] as const).filter(([, ratio]) => ratio < 4.5);
  expect(bad).toEqual([]);
  // Bars in the chart need less than text
  expect(Math.min(contrast(c.chartSales, c.card), contrast(c.chartPurchase, c.card))).toBeGreaterThan(3);
});

afterEach(async () => {
  await act(async () => { useThemeStore.getState().setAccent('blue'); useThemeStore.getState().setMode('system'); await useAuthStore.getState().logout(); });
});

test('any user can choose a theme, open screens follow at once, and the phone remembers it', async () => {
  fakeServer({ 'POST /login': () => { const { permissions, ...user } = testUser('salesman'); return { message: 'ok', data: { user, permissions, token: 'tok' } }; } });
  renderRouter('./app');
  fireEvent.changeText(await screen.findByLabelText('Email'), 'a@demo.com');
  fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
  await act(async () => { fireEvent.press(screen.getByLabelText('Sign in')); });
  await waitFor(() => expect(session.token).toBe('tok'));
  fireEvent.press(await screen.findByText('Menu'));
  fireEvent.press(await screen.findByText('Theme'));

  const colorOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;
  await screen.findByText('Appearance');
  expect(colorOf('Appearance')).toBe(themeColors(false, 'blue').text);
  fireEvent.press(screen.getByLabelText('Dark'));
  expect(colorOf('Appearance')).toBe(themeColors(true, 'blue').text);
  fireEvent.press(screen.getByLabelText('Emerald'));
  expect(useThemeStore.getState().colors).toEqual(themeColors(true, 'emerald'));

  // Signing out keeps it, and the next start reads it back
  await act(async () => { await useAuthStore.getState().logout(); });
  useThemeStore.setState({ mode: 'system', accent: 'blue', dark: false, colors: themeColors(false, 'blue') });
  await act(async () => { await useThemeStore.getState().load(); });
  expect(useThemeStore.getState()).toMatchObject({ mode: 'dark', accent: 'emerald', dark: true });
});

test('"same as phone" follows the phone, and a damaged saved choice falls back to it', async () => {
  await AsyncStorage.setItem('theme', '{"mode":"purple","accent":"toString"}');
  const phone = jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
  await useThemeStore.getState().load();
  expect(useThemeStore.getState()).toMatchObject({ mode: 'system', accent: 'blue', dark: true });
  phone.mockReturnValue('light');
  await useThemeStore.getState().load();
  expect(useThemeStore.getState().dark).toBe(false);
  phone.mockRestore();
});
