import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { syncNow, useSyncStore } from '@/lib/sync';
import { useOutboxStore } from '@/lib/outbox';
import { useAuthStore } from '@/store/authStore';
import { useOnlineStatus } from './useOnlineStatus';

export function useSync() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { running, lastSyncedAt, error } = useSyncStore();
  const entries = useOutboxStore((s) => s.entries);

  const sync = useCallback(async () => {
    const ok = await syncNow(user?.permissions ?? []);
    if (ok) await queryClient.invalidateQueries();
    return ok;
  }, [queryClient, user?.permissions]);

  return {
    sync, running, lastSyncedAt, error,
    pending: entries.filter((e) => e.status === 'pending').length,
    rejected: entries.filter((e) => e.status === 'rejected').length,
  };
}

/** Syncs at sign-in, when the connection returns, when the app is reopened and every 5 minutes. */
export function useAutoSync() {
  const { sync } = useSync();
  const online = useOnlineStatus();

  useEffect(() => {
    if (!online) return;
    sync();
    const timer = setInterval(sync, 5 * 60 * 1000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') sync(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [online, sync]);
}
