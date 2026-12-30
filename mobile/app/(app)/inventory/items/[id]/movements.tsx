import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { itemsApi, stockLedgerApi } from '@/api/inventory';
import { Filters, activeFilters } from '@/components/inventory/Filters';
import { MovementCard, type Movement } from '@/components/inventory/movements';
import { runningBalance } from '@/components/inventory/runningBalance';
import { Card, DateField, KeyValue, Loading, Message, Refresher, Select } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useT } from '@/hooks/useT';

const NONE = { godownId: '', from: '', to: '' };

/** A balance needs every earlier movement, so load them all and filter on the phone. */
async function loadAll(itemId: string): Promise<Movement[]> {
  const all = new Map<string, Movement>();
  for (let page = 1; ; page++) {
    const { data, last_page } = (await stockLedgerApi.itemMovements(itemId, { page: String(page), per_page: '1000' })).data;
    for (const m of data) all.set(m.id, m);
    if (page >= (last_page ?? 1)) return [...all.values()];
  }
}

export default function ItemMovements() {
  const tr = useT();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: item } = useQuery({ queryKey: ['items', id], queryFn: async () => (await itemsApi.get(id)).data.data });
  const { data, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['stock-ledger', 'item', id], queryFn: () => loadAll(id) });
  const { data: godowns = [] } = useGodowns();
  const [filters, setFilters] = useState(NONE);
  const set = (patch: Partial<typeof NONE>) => setFilters((f) => ({ ...f, ...patch }));
  const result = useMemo(() => runningBalance(data ?? [], filters), [data, filters]);
  const newestFirst = useMemo(() => [...result.rows].reverse(), [result]);
  const unit = item?.unit ?? '';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: item ? tr('{name} movements', { name: item.name }) : tr('Movements') }} />
      {isPending ? <Loading /> : !data ? <Message title={tr('Could not load')} detail={errorMessage(error)} action={tr('Try again')} onAction={refetch} /> : (
        <FlatList data={newestFirst} keyExtractor={(r) => r.movement.id} contentContainerStyle={{ padding: 16, flexGrow: 1 }}
          refreshControl={<Refresher refreshing={isRefetching} onRefresh={refetch} />}
          ListHeaderComponent={(
            <>
              <Filters count={Object.keys(activeFilters(filters)).length} onClear={() => setFilters(NONE)}>
                <Select label={tr('Godown')} value={filters.godownId} onChange={(godownId) => set({ godownId })} allowClear placeholder={tr('All godowns')} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
                <DateField label={tr('From date')} value={filters.from} onChange={(from) => set({ from })} allowClear />
                <DateField label={tr('To date')} value={filters.to} onChange={(to) => set({ to })} allowClear />
              </Filters>
              <Card>
                {filters.from ? <KeyValue label={tr('Stock before')} value={`${result.opening} ${unit}`} /> : null}
                <KeyValue label={tr('Total in')} value={`${result.totalIn} ${unit}`} />
                <KeyValue label={tr('Total out')} value={`${result.totalOut} ${unit}`} />
                <KeyValue bold label={tr('Closing stock')} value={`${result.closing} ${unit}`} />
              </Card>
            </>
          )}
          ListEmptyComponent={<Message title={tr('No movements found')} />}
          renderItem={({ item: r }) => <MovementCard movement={r.movement} balance={r.balance} showItem={false} />} />
      )}
    </View>
  );
}
