import { Pressable, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api/auth';
import { Button, Card, Row, Txt, confirm, type IconName } from '@/components/ui';
import { MENU_CONFIG, type MenuItem } from '@/config/menuConfig';
import { usePermissions } from '@/hooks/usePermissions';
import { useSync } from '@/hooks/useSync';
import { colors } from '@/lib/theme';
import { useAuthStore } from '@/store/authStore';

export default function Menu() {
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { getVisibleMenuItems } = usePermissions();
  const { pending, rejected } = useSync();
  const queryClient = useQueryClient();

  const signOut = async () => {
    // Revoke the token if we can; signing out must also work offline
    await Promise.race([authApi.logout().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
    await logout();
    queryClient.clear();
  };
  const unsent = pending + rejected;
  const askSignOut = () => confirm('Sign out?', unsent
    ? `${unsent} unsent document(s) will stay on this phone and be sent when you sign in here again.`
    : 'You will need a connection to sign in again.', 'Sign out', signOut);

  // Dashboard and POS have their own tabs
  const groups = getVisibleMenuItems(MENU_CONFIG).filter((m) => m.id !== 'dashboard' && m.id !== 'pos');
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card onPress={() => router.push('/profile')}>
        <Txt bold size={17}>{user?.name}</Txt>
        <Txt muted>{user?.company?.name}{user?.role ? ` · ${user.role}` : ''}</Txt>
      </Card>
      {groups.map((group) => (
        <Card key={group.id} style={{ paddingBottom: 4 }}>
          <Row style={{ justifyContent: 'flex-start', marginBottom: 4 }}>
            <Feather name={(group.icon === 'user-cog' ? 'user-check' : group.icon ?? 'circle') as IconName} size={18} color={colors.muted} />
            <Txt bold muted size={13}>{group.label.toUpperCase()}</Txt>
          </Row>
          {(group.children ?? [group]).map((item) => <MenuRow key={item.id} item={item} onPress={() => router.push(item.href as Href)} />)}
        </Card>
      ))}
      <Button title="Sync" icon="refresh-cw" variant="secondary" onPress={() => router.push('/sync')} style={{ marginBottom: 10 }} />
      <Button title="Sign out" icon="log-out" variant="secondary" onPress={askSignOut} />
    </ScrollView>
  );
}

function MenuRow({ item, onPress }: { item: MenuItem; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Txt style={{ flex: 1 }}>{item.label}</Txt><Feather name="chevron-right" size={18} color={colors.muted} />
      </View>
    </Pressable>
  );
}
