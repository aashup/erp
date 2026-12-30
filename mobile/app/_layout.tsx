import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CrashBoundary } from '@/components/CrashBoundary';
import { Toast } from '@/components/Toast';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { isOffline } from '@/lib/axios';
import { reportCrash, sendCrashReports, setCrashPage } from '@/lib/crashReport';
import { session } from '@/lib/session';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/store/authStore';
import { useLanguageStore } from '@/store/languageStore';
import { useThemeStore } from '@/store/themeStore';
import { tr } from '@/i18n';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    // 'always': offline requests must run, so the API client can answer from saved copies
    queries: { networkMode: 'always', staleTime: 30_000, retry: (n, e) => n < 1 && !(e as { response?: unknown }).response && !isOffline(e) },
    mutations: { networkMode: 'always' },
  },
});

session.onExpired = () => {
  if (!session.token) return; // several requests can fail at once
  queryClient.clear();
  useAuthStore.getState().logout();
  toast.error(tr('Your session has ended. Please sign in again.'));
};

export default function RootLayout() {
  return <CrashBoundary><Root /></CrashBoundary>;
}

function Root() {
  const { ready, isAuthenticated, user, loadAuth } = useAuthStore();

  const { dark, colors, load: loadTheme } = useThemeStore();
  const { load: loadLanguage, follow } = useLanguageStore();
  const [themeReady, setThemeReady] = useState(false);
  const [languageReady, setLanguageReady] = useState(false);
  const online = useOnlineStatus();
  const pathname = usePathname();

  useEffect(() => { setCrashPage(pathname); }, [pathname]);
  useEffect(() => { if (ready && online) sendCrashReports(); }, [ready, online]); // from the last run, or while offline
  useEffect(() => { loadAuth().catch((e) => reportCrash(e, 'error')); }, [loadAuth]);
  useEffect(() => { loadTheme().catch(() => undefined).finally(() => setThemeReady(true)); }, [loadTheme]);
  useEffect(() => { loadLanguage().catch(() => undefined).finally(() => setLanguageReady(true)); }, [loadLanguage]);
  // The phone's language may have been changed while the app was in the background
  useEffect(() => { const s = AppState.addEventListener('change', (state) => { if (state === 'active') follow(); }); return () => s.remove(); }, [follow]);
  // Behind the screens; the phone remembers it for the next start
  useEffect(() => { if (themeReady) SystemUI.setBackgroundColorAsync(colors.bg).catch(() => undefined); }, [themeReady, colors.bg]);
  useEffect(() => { if (ready && themeReady && languageReady) SplashScreen.hideAsync(); }, [ready, themeReady, languageReady]);
  // Never show one user's data to the next
  useEffect(() => () => queryClient.clear(), [user?.id]);

  if (!ready || !themeReady || !languageReady) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
          <Stack.Protected guard={isAuthenticated}><Stack.Screen name="(app)" /></Stack.Protected>
          <Stack.Protected guard={!isAuthenticated}><Stack.Screen name="(auth)" /></Stack.Protected>
        </Stack>
        <Toast />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
