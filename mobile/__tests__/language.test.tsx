import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import { act, fireEvent, screen } from '@testing-library/react-native';
import ts from 'typescript';
import { renderRouter } from 'expo-router/testing-library';
import LanguagePage from '../app/(app)/settings/language';
import { Badge } from '@/components/ui';
import { MENU_CONFIG } from '@/config/menuConfig';
import { stateName, stateOptions } from '@/components/parties/states';
import { currentLanguage, setCurrentLanguage, tr } from '@/i18n';
import hi from '@/i18n/hi';
import { errorMessage } from '@/lib/axios';
import { searchMenu } from '@/lib/menuSearch';
import { whatsAppUrl } from '@/lib/pos';
import { formatDate } from '@/lib/utils';
import { useLanguageStore } from '@/store/languageStore';

const root = join(__dirname, '..');
const vars = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

/** Every text given to tr() or msg(), read from the source files. */
function textsInApp(): string[] {
  const texts = new Set<string>();
  const files = ['app', 'components', 'hooks', 'lib'].flatMap((dir) => (readdirSync(join(root, dir), { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f)).map((f) => join(root, dir, f)));
  for (const file of files) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ['tr', 'msg'].includes(node.expression.getText()) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) texts.add(node.arguments[0].text);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  }
  return [...texts];
}

const phoneIn = (languageCode: string) => jest.spyOn(Localization, 'getLocales').mockReturnValue([{ languageCode }] as never);

afterEach(async () => {
  jest.restoreAllMocks();
  setCurrentLanguage('en');
  useLanguageStore.setState({ choice: 'system' });
  await AsyncStorage.clear();
});

test('every text in the app has a Hindi one, with the same values in it', () => {
  const texts = textsInApp();
  expect(texts.length).toBeGreaterThan(1300);
  expect(texts.filter((t) => !hi[t])).toEqual([]);
  // {s} is the English plural ending
  expect(Object.keys(hi).filter((t) => vars(t).filter((v) => v !== '{s}').join() !== vars(hi[t]).join())).toEqual([]);
});

test('every menu name and server status has a Hindi one', () => {
  const names = MENU_CONFIG.flatMap((g) => [g.label, ...(g.children ?? []).map((c) => c.label)]);
  const words = ['draft', 'confirmed', 'cancelled', 'partially_delivered', 'delivered', 'approved', 'paid', 'admin', 'manager', 'accountant', 'salesman', 'customer', 'vendor', 'both'];
  expect([...names, ...words].filter((n) => !hi[n])).toEqual([]);
});

test('open screens follow a choice of language, and the phone remembers it', async () => {
  phoneIn('en');
  await act(() => useLanguageStore.getState().load());
  renderRouter({ index: () => <><LanguagePage /><Badge label="confirmed" /></> });
  expect(screen.getByText('confirmed')).toBeTruthy();
  fireEvent.press(screen.getByText('हिंदी'));
  expect(screen.getByText('पक्का')).toBeTruthy();
  expect(screen.getByText('फ़ोन के अनुसार')).toBeTruthy();

  setCurrentLanguage('en'); // as after a restart
  await act(() => useLanguageStore.getState().load());
  expect(currentLanguage()).toBe('hi');
  fireEvent.press(screen.getByText('English'));
  expect(screen.getByText('confirmed')).toBeTruthy();
});

test('without a choice the app follows the phone, also when that changes while it is open', async () => {
  phoneIn('hi');
  await act(() => useLanguageStore.getState().load());
  expect(tr('Delete {name}?', { name: 'Ghee' })).toBe('Ghee हटाएँ?');
  phoneIn('ta');
  act(() => useLanguageStore.getState().follow());
  expect(tr('Delete {name}?', { name: 'Ghee' })).toBe('Delete Ghee?');
  act(() => useLanguageStore.getState().choose('en'));
  phoneIn('hi');
  act(() => useLanguageStore.getState().follow());
  expect(currentLanguage()).toBe('en');
});

test('a word with two meanings gets the right one, and English never shows the hint', () => {
  expect(tr('Credit##pos')).toBe('Credit');
  setCurrentLanguage('hi');
  expect([tr('Credit##pos'), tr('Credit')]).toEqual(['उधार', 'क्रेडिट']);
});

test('in Hindi the menu is found by Hindi and English words', () => {
  setCurrentLanguage('hi');
  const found = (text: string) => searchMenu(MENU_CONFIG, text).flatMap((g) => (g.children ?? [g]).map((c) => c.id));
  expect(found('गोदाम')).toContain('godowns');
  expect(found('godown')).toContain('godowns');
  expect(found('hindi')).toEqual(['language']);
});

test('dates follow the language, but what a customer gets and what is saved stay in English', () => {
  setCurrentLanguage('hi');
  expect(formatDate('2026-04-01T06:00:00Z')).toMatch(/अप्रैल/);
  const bill = { invoice_number: 'INV-1', grand_total: '100', invoice_date: '2026-04-01T06:00:00Z', share_token: 't', party: { name: 'Ravi' } };
  expect(decodeURIComponent(whatsAppUrl(bill as never, 'https://erp.test'))).toMatch(/Invoice INV-1[\s\S]*Apr/);
  expect(stateOptions().find((s) => s.value === '27')).toEqual({ value: '27', label: 'महाराष्ट्र (27)', subtitle: 'Maharashtra' });
  expect(stateName('27')).toBe('Maharashtra');
  expect(errorMessage(new Error('x'))).not.toMatch(/[A-Za-z]{3}/);
});
