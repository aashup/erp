import { Appearance } from 'react-native';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAccent, themeColors, type Accent, type Colors } from '@/lib/theme';

export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeState {
  mode: ThemeMode;
  accent: Accent;
  dark: boolean;
  colors: Colors;
  /** Reads the choice saved on this phone. It is kept when the user signs out. */
  load: () => Promise<void>;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: Accent) => void;
}

const phoneIsDark = () => Appearance.getColorScheme() === 'dark';

export const useThemeStore = create<ThemeState>((set, get) => {
  const show = (mode: ThemeMode, accent: Accent) => {
    // Also turns the phone's own dialogs, such as the date picker, light or dark
    Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode);
    const dark = mode === 'system' ? phoneIsDark() : mode === 'dark';
    set({ mode, accent, dark, colors: themeColors(dark, accent) });
  };
  const choose = (mode: ThemeMode, accent: Accent) => {
    show(mode, accent);
    AsyncStorage.setItem('theme', JSON.stringify({ mode, accent })).catch(() => undefined);
  };
  Appearance.addChangeListener(() => {
    const { mode, accent, dark } = get();
    if (mode === 'system' && phoneIsDark() !== dark) set({ dark: !dark, colors: themeColors(!dark, accent) });
  });
  const dark = phoneIsDark();
  return {
    mode: 'system', accent: 'blue', dark, colors: themeColors(dark, 'blue'),
    load: async () => {
      const saved = JSON.parse((await AsyncStorage.getItem('theme')) ?? '{}') as { mode?: unknown; accent?: unknown };
      show(saved.mode === 'light' || saved.mode === 'dark' ? saved.mode : 'system', isAccent(saved.accent) ? saved.accent : 'blue');
    },
    setMode: (mode) => choose(mode, get().accent),
    setAccent: (accent) => choose(get().mode, accent),
  };
});
