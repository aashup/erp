import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useSync } from '@/hooks/useSync';
import { useColors } from '@/hooks/useColors';
import { Txt } from './ui';
import { useT } from '@/hooks/useT';

/** Puts one line under the page, shown only when something needs saying. Opens the sync page. */
export function WithSyncBanner({ children }: { children: ReactNode }) {
  const tr = useT();
  const colors = useColors();
  const router = useRouter();
  const online = useOnlineStatus();
  const { pending, rejected } = useSync();
  const insets = useSafeAreaInsets();
  const waiting = pending ? tr('{pending} waiting to be sent', { pending }) : '';
  const text = rejected ? tr('{rejected} not accepted by the server. Tap to fix', { rejected })
    : !online ? [tr('Offline'), waiting].filter(Boolean).join(' · ') : waiting;
  return (
    <View style={{ flex: 1 }}>
      {/* The line keeps clear of the phone's buttons, so the page above it must not leave that space again */}
      <SafeAreaInsetsContext.Provider value={text ? { ...insets, bottom: 0 } : insets}>{children}</SafeAreaInsetsContext.Provider>
      {text ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/sync')}
          style={{ minHeight: 40 + insets.bottom, justifyContent: 'center', alignItems: 'center', paddingBottom: insets.bottom, backgroundColor: rejected ? colors.dangerLight : colors.warningLight }}>
          <Txt size={13} bold color={rejected ? colors.danger : colors.warning}>{text}</Txt>
        </Pressable>
      ) : null}
    </View>
  );
}
