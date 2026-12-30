import { msg } from '@/i18n';

/** The app's colours, taken from the web app's palettes. Screens read them with useColors(). */
const LIGHT = {
  bg: '#f3f4f6', card: '#ffffff', border: '#e5e7eb',
  text: '#111827', muted: '#6b7280', placeholder: '#9ca3af',
  success: '#15803d', successLight: '#dcfce7',
  danger: '#b91c1c', dangerLight: '#fee2e2',
  warning: '#b45309', warningLight: '#fef3c7',
  /** Text and icons on a button filled with primary, danger, success or text. */
  onFill: '#ffffff',
  // Checked for colour blindness and for contrast on the card
  chartSales: '#2563eb', chartPurchase: '#ea580c',
};

const DARK: typeof LIGHT = {
  bg: '#111827', card: '#1f2937', border: '#374151',
  text: '#f3f4f6', muted: '#9ca3af', placeholder: '#6b7280',
  success: '#4ade80', successLight: '#14432a',
  danger: '#f87171', dangerLight: '#4c1d1d',
  warning: '#fbbf24', warningLight: '#451f08',
  onFill: '#111827',
  chartSales: '#60a5fa', chartPurchase: '#f97316',
};

/** Each accent as [main, stronger, pale background]. Bright ones start darker, so white text on them can be read. */
const ACCENTS = {
  blue: { label: msg('Blue'), light: ['#2563eb', '#1d4ed8', '#eff6ff'], dark: ['#60a5fa', '#93c5fd', '#1e3a5f'] },
  indigo: { label: msg('Indigo'), light: ['#4f46e5', '#4338ca', '#eef2ff'], dark: ['#818cf8', '#a5b4fc', '#2a2850'] },
  violet: { label: msg('Violet'), light: ['#7c3aed', '#6d28d9', '#f5f3ff'], dark: ['#a78bfa', '#c4b5fd', '#3b2a63'] },
  pink: { label: msg('Pink'), light: ['#be185d', '#9d174d', '#fdf2f8'], dark: ['#f472b6', '#f9a8d4', '#57203f'] },
  rose: { label: msg('Rose'), light: ['#be123c', '#9f1239', '#fff1f2'], dark: ['#fb7185', '#fda4af', '#571d2c'] },
  amber: { label: msg('Amber'), light: ['#b45309', '#92400e', '#fffbeb'], dark: ['#fbbf24', '#fcd34d', '#4a2f0c'] },
  emerald: { label: msg('Emerald'), light: ['#047857', '#065f46', '#ecfdf5'], dark: ['#34d399', '#6ee7b7', '#0f4334'] },
  teal: { label: msg('Teal'), light: ['#0f766e', '#115e59', '#f0fdfa'], dark: ['#2dd4bf', '#5eead4', '#12423f'] },
} as const;

export type Accent = keyof typeof ACCENTS;
export const accents = Object.entries(ACCENTS).map(([value, { label }]) => ({ value: value as Accent, label }));
export const isAccent = (value: unknown): value is Accent => typeof value === 'string' && Object.hasOwn(ACCENTS, value);

export function themeColors(dark: boolean, accent: Accent) {
  const [primary, primaryDark, primaryLight] = ACCENTS[accent][dark ? 'dark' : 'light'];
  return { ...(dark ? DARK : LIGHT), primary, primaryDark, primaryLight } as Colors;
}
export type Colors = typeof LIGHT & { primary: string; primaryDark: string; primaryLight: string };
