import { chooseLanguage, currentLanguage, tr, type Language } from '@/i18n';
import { useAuthStore } from '@/store/authStore';

const LANGUAGES: { value: Language; name: string }[] = [
  { value: 'en', name: 'English' },
  { value: 'hi', name: 'हिंदी' },
];

export function LanguageSwitch() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  return (
    <select
      aria-label={tr('Language')}
      title={tr('Language')}
      value={currentLanguage()}
      onChange={(e) => {
        const language = e.target.value as Language;
        if (isAuthenticated && !confirm(tr('The app will reload to change the language. Anything not saved on this page will be lost.'))) return;
        chooseLanguage(language);
      }}
      className="rounded-lg border border-gray-200 bg-transparent px-2 py-1 text-xs font-medium text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
    >
      {LANGUAGES.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
    </select>
  );
}
