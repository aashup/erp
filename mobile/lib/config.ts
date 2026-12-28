import Constants from 'expo-constants';

/**
 * Where the Laravel API lives, without /api/v1.
 * Set EXPO_PUBLIC_API_URL for real builds. In development it falls back to port 8000 on the
 * computer running Expo, because "localhost" on a phone is the phone itself.
 */
export function apiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8000`;
}
