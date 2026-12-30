import { useLanguageStore } from '@/store/languageStore';

/** tr() for components: they are drawn again when the language changes. */
export const useT = () => useLanguageStore((s) => s.t);
