import hi from './hi';

export type Language = 'en' | 'hi';
export type Vars = Record<string, string | number | null | undefined>;

const TEXTS: Record<Language, Record<string, string>> = { en: {}, hi };
const plain = (text: string) => text.replace(/##.*$/, '');
let current: Language = 'en';

export const currentLanguage = () => current;
/** Use the language store to change it, so that screens are drawn again. */
export const setCurrentLanguage = (language: Language) => { current = language; };
/** For dates. Hindi here writes the usual digits 0-9. */
export const locale = () => (current === 'hi' ? 'hi-IN' : 'en-IN');

/**
 * A text in the app's language. The key is the English text itself, with {name} where a value goes:
 * tr('Delete {name}?', { name }). In components take it from useT(), so they follow a change of language.
 * Where one English word needs two Hindi ones, add what it is about: 'Credit##pos'. That part is never shown.
 */
export function tr(text: string, vars?: Vars): string {
  const found = TEXTS[current][text] ?? TEXTS[current][plain(text)] ?? plain(text);
  return vars ? found.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name] ?? '') : all)) : found;
}

/** Marks a text in a constant for translation. Give it to tr() where it is shown. */
export const msg = (text: string) => text;

/** Options from a constant, with their labels and subtitles in the app's language. */
export const trOptions = <T extends { label: string; subtitle?: string }>(options: readonly T[]): T[] =>
  options.map((o) => ({ ...o, label: tr(o.label), ...(o.subtitle ? { subtitle: tr(o.subtitle) } : {}) }));
