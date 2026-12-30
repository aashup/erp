import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api/auth';
import { Button, Card, IconButton, Input, KeyboardArea, Message, Row, Txt, confirm, type IconName } from '@/components/ui';
import { MENU_CONFIG, type MenuItem } from '@/config/menuConfig';
import { usePermissions } from '@/hooks/usePermissions';
import { useSync } from '@/hooks/useSync';
import { searchMenu } from '@/lib/menuSearch';
import { useColors } from '@/hooks/useColors';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

/** Pages that are not in the menu itself but can be searched for. */
const MORE: MenuItem[] = [
  { id: 'profile', label: msg('Profile'), href: '/profile', icon: 'user' },
  { id: 'sync', label: msg('Sync'), href: '/sync', icon: 'refresh-cw' },
];

/** For roles that may not open the company's settings: the theme and language are each user's own. */
const OWN_SETTINGS = MENU_CONFIG.filter((m) => m.id === 'settings').map((m) => ({ ...m, children: m.children?.filter((c) => c.id === 'theme' || c.id === 'language') }));

export default function Menu() {
  const tr = useT();
  const colors = useColors();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { getVisibleMenuItems } = usePermissions();
  const { pending, rejected } = useSync();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  const signOut = async () => {
    // Revoke the token if we can; signing out must also work offline
    await Promise.race([authApi.logout().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
    await logout();
    queryClient.clear();
  };
  const unsent = pending + rejected;
  const askSignOut = () => confirm(tr('Sign out?'), unsent
    ? tr('{unsent} unsent document(s) will stay on this phone and be sent when you sign in here again.', { unsent })
    : tr('You will need a connection to sign in again.'), tr('Sign out'), signOut);

  const searching = !!search.trim();
  const allowed = getVisibleMenuItems(MENU_CONFIG);
  const all = allowed.some((m) => m.id === 'settings') ? allowed : [...allowed, ...OWN_SETTINGS];
  // Dashboard and POS have their own tabs
  const groups = searching ? searchMenu([...all, ...MORE], search) : all.filter((m) => m.id !== 'dashboard' && m.id !== 'pos');
  return (
    <KeyboardArea>
      <Row style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Input value={search} onChangeText={setSearch} placeholder={tr('Search menu and settings')} accessibilityLabel={tr('Search menu')}
          autoCorrect={false} autoCapitalize="none" returnKeyType="search" containerStyle={{ flex: 1 }} />
        {search ? <IconButton icon="x" label={tr('Clear search')} onPress={() => setSearch('')} /> : null}
      </Row>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0 }} keyboardShouldPersistTaps="handled">
        {searching ? null : (
          <Card onPress={() => router.push('/profile')}>
            <Txt bold size={17}>{user?.name}</Txt>
            <Txt muted>{user?.company?.name}{user?.role ? ` · ${tr(user.role)}` : ''}</Txt>
          </Card>
        )}
        {groups.map((group) => (
          <Card key={group.id} style={{ paddingBottom: 4 }}>
            <Row style={{ justifyContent: 'flex-start', marginBottom: 4 }}>
              <Feather name={(group.icon === 'user-cog' ? 'user-check' : group.icon ?? 'circle') as IconName} size={18} color={colors.muted} />
              <Txt bold muted size={13}>{tr(group.label).toUpperCase()}</Txt>
            </Row>
            {(group.children ?? [group]).map((item) => <MenuRow key={item.id} item={item} onPress={() => router.push(item.href as Href)} />)}
          </Card>
        ))}
        {searching ? (groups.length ? null : <Message title={tr('No page found for “{search}”', { search: search.trim() })} />) : (
          <>
            <Button title={tr('Sync')} icon="refresh-cw" variant="secondary" onPress={() => router.push('/sync')} style={{ marginBottom: 10 }} />
            <Button title={tr('Sign out')} icon="log-out" variant="secondary" onPress={askSignOut} />
          </>
        )}
      </ScrollView>
    </KeyboardArea>
  );
}

function MenuRow({ item, onPress }: { item: MenuItem; onPress: () => void }) {
  const tr = useT();
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Txt style={{ flex: 1 }}>{tr(item.label)}</Txt><Feather name="chevron-right" size={18} color={colors.muted} />
      </View>
    </Pressable>
  );
}
