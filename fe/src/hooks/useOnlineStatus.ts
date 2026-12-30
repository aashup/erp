import { useSyncExternalStore } from 'react';
import { isOnline, onConnectionChange } from '@/lib/connection';

export function useOnlineStatus() {
  return useSyncExternalStore(onConnectionChange, isOnline);
}
