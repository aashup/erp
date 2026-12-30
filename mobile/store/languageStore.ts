import { getLocales } from 'expo-localization';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { currentLanguage, setCurrentLanguage, tr, type Language, type Vars } from '@/i18n';

export type LanguageChoice = Language | 'system';

interface LanguageState {
  choice: LanguageChoice;
  /** A new function for each language, so components that use it are drawn again. */
  t: (text: string, vars?: Vars) => string;
  /** Reads the choice saved on this phone. It is kept when the user signs out. */
  load: () => Promise<void>;
  choose: (choice: LanguageChoice) => void;
  /** Looks again at the phone's language, when that is the choice. */
  follow: () => void;
}

const phoneLanguage = (): Language => (getLocales()[0]?.languageCode === 'hi' ? 'hi' : 'en');

export const useLanguageStore = create<LanguageState>((set, get) => {
  const show = (choice: LanguageChoice) => {
    setCurrentLanguage(choice === 'system' ? phoneLanguage() : choice);
    set({ choice, t: (text, vars) => tr(text, vars) });
  };
  return {
    choice: 'system',
    t: tr,
    load: async () => {
      const saved = await AsyncStorage.getItem('language').catch(() => null);
      show(saved === 'en' || saved === 'hi' ? saved : 'system');
    },
    follow: () => { if (get().choice === 'system' && phoneLanguage() !== currentLanguage()) show('system'); },
    choose: (choice) => {
      show(choice);
      AsyncStorage.setItem('language', choice).catch(() => undefined);
    },
  };
});
