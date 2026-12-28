import { View } from 'react-native';
import { Stack } from 'expo-router';
import { SyncBanner } from '@/components/SyncBanner';
import { useAutoSync } from '@/hooks/useSync';
import { useLoadFinancialYears } from '@/hooks/useFinancialYear';
import { colors } from '@/lib/theme';

export default function AppLayout() {
  useLoadFinancialYears();
  useAutoSync();
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerTintColor: colors.primary, headerTitleStyle: { color: colors.text }, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
      <SyncBanner />
    </View>
  );
}
