import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Toast } from '@/components/Toast';
import { isOffline } from '@/lib/axios';
import { session } from '@/lib/session';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/store/authStore';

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
  toast.error('Your session has ended. Please sign in again.');
};

export default function RootLayout() {
  const { ready, isAuthenticated, user, loadAuth } = useAuthStore();

  useEffect(() => { loadAuth(); }, [loadAuth]);
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  // Never show one user's data to the next
  useEffect(() => () => queryClient.clear(), [user?.id]);

  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={isAuthenticated}><Stack.Screen name="(app)" /></Stack.Protected>
          <Stack.Protected guard={!isAuthenticated}><Stack.Screen name="(auth)" /></Stack.Protected>
        </Stack>
        <Toast />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
