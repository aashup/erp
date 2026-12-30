import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { crashSafeScreen } from '@/components/CrashBoundary';
import { FYSelector } from '@/components/FYSelector';
import type { IconName } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useColors } from '@/hooks/useColors';
import { useT } from '@/hooks/useT';

export default function TabsLayout() {
  const tr = useT();
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  const { hasPermission } = usePermissions();
  const options = (title: string, icon: IconName) => ({
    title, tabBarIcon: ({ color, size }: { color: string; size: number }) => <Feather name={icon} color={color} size={size} />,
  });
  return (
    <Tabs screenLayout={crashSafeScreen} screenOptions={{
      tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted,
      // Taller than the default, which cuts off the marks above and below Hindi letters
      tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border, height: 58 + bottom }, tabBarLabelStyle: { lineHeight: 17 },
      headerStyle: { backgroundColor: colors.card }, headerTitleStyle: { color: colors.text }, sceneStyle: { backgroundColor: colors.bg }, headerRight: () => <FYSelector />,
    }}>
      <Tabs.Screen name="index" options={options(tr('Dashboard'), 'grid')} />
      <Tabs.Screen name="pos" options={{ ...options(tr('POS'), 'shopping-cart'), href: hasPermission('pos.view') ? undefined : null }} />
      <Tabs.Screen name="menu" options={options(tr('Menu'), 'menu')} />
    </Tabs>
  );
}
