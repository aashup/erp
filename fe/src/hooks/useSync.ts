import { useEffect, useCallback, useState, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useOnlineStatus } from './useOnlineStatus';
import { syncAll, getPendingCount } from '@/lib/sync';
import { useAuthStore } from '@/store/authStore';

export function useSync() {
  const isOnline = useOnlineStatus();
  const { isAuthenticated } = useAuthStore();
  const [isSyncing, setIsSyncing] = useState(false);
  // Follows the local database, so every place that shows it agrees
  const pendingCount = useLiveQuery(getPendingCount, [isAuthenticated], 0);
  const [lastSync, setLastSync] = useState<Date | null>(null);

  // Ref-based guard so doSync doesn't need isSyncing in its deps
  // (avoids the re-render loop: isSyncing → new doSync → effects re-fire → doSync called again)
  const isSyncingRef = useRef(false);

  const doSync = useCallback(async () => {
    if (!isAuthenticated || isSyncingRef.current) return;

    isSyncingRef.current = true;
    setIsSyncing(true);
    try {
      await syncAll();
      setLastSync(new Date());
    } catch {
      // Sync failed — will retry next time
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [isAuthenticated]); // no isSyncing dep → stable reference

  // Auto-sync once when coming back online
  useEffect(() => {
    if (isOnline && isAuthenticated) {
      doSync();
    }
  }, [isOnline, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  // Periodic sync every 30 minutes
  useEffect(() => {
    if (!isOnline || !isAuthenticated) return;

    const interval = setInterval(doSync, 1000 * 60 * 30);
    return () => clearInterval(interval);
  }, [isOnline, isAuthenticated, doSync]);

  return { isOnline, isSyncing, pendingCount, lastSync, doSync };
}
