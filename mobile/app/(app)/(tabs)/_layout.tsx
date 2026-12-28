import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { crashSafeScreen } from '@/components/CrashBoundary';
import { FYSelector } from '@/components/FYSelector';
import type { IconName } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { colors } from '@/lib/theme';

export default function TabsLayout() {
  const { hasPermission } = usePermissions();
  const options = (title: string, icon: IconName) => ({
    title, tabBarIcon: ({ color, size }: { color: string; size: number }) => <Feather name={icon} color={color} size={size} />,
  });
  return (
    <Tabs screenLayout={crashSafeScreen} screenOptions={{ tabBarActiveTintColor: colors.primary, headerRight: () => <FYSelector /> }}>
      <Tabs.Screen name="index" options={options('Dashboard', 'grid')} />
      <Tabs.Screen name="pos" options={{ ...options('POS', 'shopping-cart'), href: hasPermission('pos.view') ? undefined : null }} />
      <Tabs.Screen name="menu" options={options('Menu', 'menu')} />
    </Tabs>
  );
}
