import { useQuery } from '@tanstack/react-query';
import type { EntityTable } from 'dexie';
import type { PaginatedResponse } from '@/types';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import { db } from '@/lib/db';

const PER_PAGE = 25;

/**
 * Wraps useQuery with an offline fallback that reads from Dexie.
 * When online: calls the API and caches results into Dexie (sync_status: 'synced').
 * When offline: reads the company's records from Dexie, for the selected financial year if they have one.
 */
export function useOfflineListQuery<T extends { id: string; company_id: string }>(config: {
  table: EntityTable<T, 'id'>;
  queryKey: unknown[];
  /** The page to show while offline. */
  page?: number;
  apiFn: () => Promise<{ data: PaginatedResponse<T> }>;
  offlineFilter?: (items: T[]) => T[];
  enabled?: boolean;
}) {
  const isOnline = useOnlineStatus();
  const user = useAuthStore((s) => s.user);
  const fyId = useFYStore((s) => s.selectedFY?.id);

  return useQuery({
    queryKey: [...config.queryKey, isOnline ? 'online' : 'offline'],
    enabled: config.enabled,
    queryFn: async (): Promise<PaginatedResponse<T>> => {
      if (!isOnline) {
        let items = await config.table
          .where('company_id').equals(user!.company_id)
          .toArray();
        items = items.filter((i) => {
          const { financial_year_id } = i as { financial_year_id?: string | null };
          return !financial_year_id || !fyId || financial_year_id === fyId;
        });
        if (config.offlineFilter) {
          items = config.offlineFilter(items);
        }
        // Unsent ones first: they have no number yet, so sorting would hide them on the last page
        const unsent = (i: T) => Number((i as { sync_status?: string }).sync_status === 'pending');
        items.sort((a, b) => unsent(b) - unsent(a));
        const page = config.page ?? 1;
        const shown = config.page ? items.slice((page - 1) * PER_PAGE, page * PER_PAGE) : items;
        // Synced documents hold only the party's id
        const parties = await db.parties.bulkGet(shown.map((i) => (i as { party_id?: string }).party_id ?? ''));
        return {
          data: shown.map((i, n) => (parties[n] ? { ...i, party: parties[n] } : i)),
          current_page: page,
          last_page: Math.max(1, Math.ceil(items.length / PER_PAGE)),
          total: items.length,
          per_page: PER_PAGE,
        };
      }
      const res = await config.apiFn();
      const pageData = res.data;
      for (const item of pageData.data) {
        await config.table.put({ ...item, sync_status: 'synced' } as T);
      }
      return pageData;
    },
  });
}
