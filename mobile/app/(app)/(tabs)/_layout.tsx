import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { crashSafeScreen } from '@/components/CrashBoundary';
import { FYSelector } from '@/components/FYSelector';
import type { IconName } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useColors } from '@/hooks/useColors';

export default function TabsLayout() {
  const colors = useColors();
  const { hasPermission } = usePermissions();
  const options = (title: string, icon: IconName) => ({
    title, tabBarIcon: ({ color, size }: { color: string; size: number }) => <Feather name={icon} color={color} size={size} />,
  });
  return (
    <Tabs screenLayout={crashSafeScreen} screenOptions={{
      tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
      headerStyle: { backgroundColor: colors.card }, headerTitleStyle: { color: colors.text }, sceneStyle: { backgroundColor: colors.bg }, headerRight: () => <FYSelector />,
    }}>
      <Tabs.Screen name="index" options={options('Dashboard', 'grid')} />
      <Tabs.Screen name="pos" options={{ ...options('POS', 'shopping-cart'), href: hasPermission('pos.view') ? undefined : null }} />
      <Tabs.Screen name="menu" options={options('Menu', 'menu')} />
    </Tabs>
  );
}
