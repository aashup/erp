import { View } from 'react-native';
import { Stack } from 'expo-router';
import { crashSafeScreen } from '@/components/CrashBoundary';
import { SyncBanner } from '@/components/SyncBanner';
import { useAutoSync } from '@/hooks/useSync';
import { useLoadFinancialYears } from '@/hooks/useFinancialYear';
import { useColors } from '@/hooks/useColors';

export default function AppLayout() {
  const colors = useColors();
  useLoadFinancialYears();
  useAutoSync();
  return (
    <View style={{ flex: 1 }}>
      <Stack screenLayout={crashSafeScreen} screenOptions={{ headerStyle: { backgroundColor: colors.card }, contentStyle: { backgroundColor: colors.bg }, headerTintColor: colors.primary, headerTitleStyle: { color: colors.text }, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
      <SyncBanner />
    </View>
  );
}
