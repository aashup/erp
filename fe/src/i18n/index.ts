import hi from './hi';

export type Language = 'en' | 'hi';

const TEXTS: Record<Language, Record<string, string>> = { en: {}, hi };
const KEY = 'language';

function startLanguage(): Language {
  const saved = localStorage.getItem(KEY);
  if (saved === 'en' || saved === 'hi') return saved;
  return navigator.language.toLowerCase().startsWith('hi') ? 'hi' : 'en';
}

const current = startLanguage();

export const currentLanguage = () => current;

/** Reloads the app, so that texts in constants are read again too. */
export function chooseLanguage(language: Language): void {
  localStorage.setItem(KEY, language);
  window.location.reload();
}

/** For dates. Hindi here writes the usual digits 0-9. */
export const locale = () => (current === 'hi' ? 'hi-IN' : 'en-IN');

/**
 * A text in the app's language. The key is the English text itself, with {name} where a value goes:
 * tr('Delete {name}?', { name }). A text without Hindi is shown in English; `npm run i18n:check`
 * lists those. Never translate what is saved, or what a customer receives.
 */
export function tr(text: string, vars?: Record<string, string | number | null | undefined>): string {
  const found = TEXTS[current][text] ?? text;
  return vars ? found.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name] ?? '') : all)) : found;
}
