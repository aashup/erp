import { Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useSync } from '@/hooks/useSync';
import { useColors } from '@/hooks/useColors';
import { Txt } from './ui';

/** One line at the bottom, shown only when something needs saying. Opens the sync page. */
export function SyncBanner() {
  const colors = useColors();
  const router = useRouter();
  const online = useOnlineStatus();
  const { pending, rejected } = useSync();
  const { bottom } = useSafeAreaInsets();
  const waiting = pending ? `${pending} waiting to be sent` : '';
  const text = rejected ? `${rejected} not accepted by the server. Tap to fix`
    : !online ? ['Offline', waiting].filter(Boolean).join(' · ') : waiting;
  if (!text) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/sync')}
      style={{ minHeight: 40, justifyContent: 'center', alignItems: 'center', paddingBottom: bottom, backgroundColor: rejected ? colors.dangerLight : colors.warningLight }}>
      <Txt size={13} bold color={rejected ? colors.danger : colors.warning}>{text}</Txt>
    </Pressable>
  );
}
