import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSync } from '@/hooks/useSync';
import { getAll, write } from '@/lib/db';
import { useSyncStore } from '@/lib/sync';
import type { Item, ItemGroup, Unit } from '@/types';

const local = { networkMode: 'always', staleTime: 60_000 } as const;

/** Active units, from the phone's copy like hooks/useMasters. */
export const useUnits = () => useQuery({
  ...local, queryKey: ['local', 'units'],
  queryFn: async () => (await getAll<Unit>('units')).filter((u) => u.status === 'active').sort((a, b) => a.label.localeCompare(b.label)),
});

export const useItemGroups = () => useQuery({
  ...local, queryKey: ['local', 'item_groups'],
  queryFn: async () => (await getAll<ItemGroup>('item_groups')).sort((a, b) => a.name.localeCompare(b.name)),
});

interface StockBalance { id: string; item_id: string; godown_id: string; batch_id: string | null; quantity: number }

/** Stock per godown and batch as of the last sync. */
export const useStockBalances = (itemId?: string) => {
  const query = useQuery({ ...local, queryKey: ['local', 'stock_balances'], queryFn: () => getAll<StockBalance>('stock_balances') });
  return { ...query, data: query.data?.filter((b) => b.item_id === itemId) };
};

/** Call after a master or stock changed on the server. Resolves when pickers can see the change. */
export function useRefreshMasters() {
  const queryClient = useQueryClient();
  const { sync } = useSync();
  return useCallback(async () => {
    // A sync that is already running may have read the server before our change
    if (useSyncStore.getState().running) await sync();
    const ok = await sync();
    if (!ok) await queryClient.invalidateQueries();
    return ok;
  }, [queryClient, sync]);
}

/** Keep a saved row on the phone when the sync that should bring it could not finish. */
export const keepLocally = <T extends { id: string }>(table: string, row: T) =>
  write((db) => db.runAsync('INSERT OR REPLACE INTO records (tbl, id, data) VALUES (?, ?, ?)', [table, row.id, JSON.stringify(row)]));

export const removeLocally = (table: string, id: string) =>
  write((db) => db.runAsync('DELETE FROM records WHERE tbl = ? AND id = ?', [table, id]));

/** Make a saved item, with its new codes, usable in pickers at once. The sync that follows brings the rest. */
export function useKeepItem() {
  const queryClient = useQueryClient();
  const refresh = useRefreshMasters();
  return useCallback(async ({ barcodes = [], alternate_units = [], ...item }: Item) => {
    // The API leaves out columns it filled in itself
    await keepLocally('items', { ...item, is_active: item.is_active ?? true });
    for (const row of barcodes) await keepLocally('item_barcodes', row);
    for (const row of alternate_units) await keepLocally('item_alternate_units', row);
    await queryClient.invalidateQueries({ queryKey: ['local', 'items'] });
    queryClient.invalidateQueries({ queryKey: ['items'] });
    refresh();
  }, [queryClient, refresh]);
}
