import { useNetInfo } from '@react-native-community/netinfo';

/** False only when the phone knows it has no connection. The server may still be unreachable. */
export function useOnlineStatus(): boolean {
  return useNetInfo().isConnected !== false;
}
