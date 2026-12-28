import { useQuery } from '@tanstack/react-query';
import { getAll } from '@/lib/db';
import type { Batch, Godown, Item, ItemAlternateUnit, Party } from '@/types';

/**
 * Master data for pickers and forms, read from the phone's copy so it works offline and has no
 * page limit. Sync keeps it fresh. After creating a master online, call useSync().sync().
 */
const useTable = <T,>(name: string, load: () => Promise<T[]>) =>
  useQuery({ queryKey: ['local', name], queryFn: load, networkMode: 'always', staleTime: 60_000 });

const byName = <T extends { name: string }>(rows: T[]) => rows.sort((a, b) => a.name.localeCompare(b.name));

export const useItems = () => useTable<Item>('items', async () => {
  const [items, units] = await Promise.all([getAll<Item>('items'), getAll<ItemAlternateUnit>('item_alternate_units')]);
  const byItem = new Map<string, ItemAlternateUnit[]>();
  for (const u of units) byItem.set(u.item_id, [...(byItem.get(u.item_id) ?? []), u]);
  return byName(items.filter((i) => i.is_active).map((i) => ({ ...i, alternate_units: byItem.get(i.id) ?? [] })));
});

export const useParties = (type?: 'customer' | 'vendor') => {
  const query = useTable<Party>('parties', async () => byName((await getAll<Party>('parties')).filter((p) => p.is_active)));
  return { ...query, data: query.data?.filter((p) => !type || p.type === type || p.type === 'both') };
};

export const useGodowns = () => useTable<Godown>('godowns', async () =>
  byName((await getAll<Godown>('godowns')).filter((g) => g.is_active)));

export const useBatches = (itemId?: string) => {
  const query = useTable<Batch>('batches', () => getAll<Batch>('batches'));
  return { ...query, data: query.data?.filter((b) => !itemId || b.item_id === itemId) };
};
