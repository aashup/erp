import { useQuery } from '@tanstack/react-query';
import { getAll } from '@/lib/db';
import type { Batch, Godown, Item, ItemAlternateUnit, ItemBarcode, Party } from '@/types';

/**
 * Master data for pickers and forms, read from the phone's copy so it works offline and has no
 * page limit. Sync keeps it fresh. After creating a master online, call useSync().sync().
 */
const useTable = <T,>(name: string, load: () => Promise<T[]>) =>
  useQuery({ queryKey: ['local', name], queryFn: load, networkMode: 'always', staleTime: 60_000 });

const byName = <T extends { name: string }>(rows: T[]) => rows.sort((a, b) => a.name.localeCompare(b.name));

function byItem<T extends { item_id: string }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(row.item_id, [...(map.get(row.item_id) ?? []), row]);
  return map;
}

export const useItems = () => useTable<Item>('items', async () => {
  const [items, units, barcodes] = await Promise.all([
    getAll<Item>('items'), getAll<ItemAlternateUnit>('item_alternate_units'), getAll<ItemBarcode>('item_barcodes'),
  ]);
  const [unitsOf, barcodesOf] = [byItem(units), byItem(barcodes)];
  return byName(items.filter((i) => i.is_active).map((i) => ({ ...i, alternate_units: unitsOf.get(i.id) ?? [], barcodes: barcodesOf.get(i.id) ?? [] })));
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
