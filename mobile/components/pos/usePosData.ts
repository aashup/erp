import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { companySettingsApi } from '@/api/settings';
import { useGodowns } from '@/hooks/useMasters';
import { getAll } from '@/lib/db';
import { useOutboxStore } from '@/lib/outbox';
import { stockInGodown, type StockBalance } from '@/lib/pos';
import type { ItemGroup } from '@/types';

/** The godown POS sells from (the default one, as on the web) and what is left in it. */
export function usePosStock() {
  const { data: godowns = [] } = useGodowns();
  const godown = godowns.find((g) => g.is_default) ?? godowns[0];
  const { data: balances } = useQuery({ queryKey: ['local', 'stock_balances'], queryFn: () => getAll<StockBalance>('stock_balances') });
  const outbox = useOutboxStore((s) => s.entries);
  const stock = useMemo(() => stockInGodown(balances ?? [], outbox, godown?.id ?? ''), [balances, outbox, godown?.id]);
  return { godown, stock };
}

export const useItemGroups = () => useQuery({
  queryKey: ['local', 'item_groups'],
  queryFn: async () => (await getAll<ItemGroup>('item_groups')).filter((g) => g.is_active).sort((a, b) => a.name.localeCompare(b.name)),
});

/** Slip width from company settings. Asked for early so it is known offline too. */
export function useSlipWidth(): number {
  const { data } = useQuery({
    queryKey: ['pos', 'settings'],
    queryFn: async () => (await companySettingsApi.get()).data.data as unknown as Record<string, unknown>,
  });
  return data?.thermal_printer_paper_size === '3inch' ? 80 : 58;
}
