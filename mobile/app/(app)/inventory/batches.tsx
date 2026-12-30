import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { batchesApi } from '@/api/inventory';
import { AddButton } from '@/components/inventory/AddButton';
import { BatchCard, BatchFormSheet, ExpiryWarning, expiryStatus } from '@/components/inventory/batches';
import { Input, Loading, Message, Refresher, Segmented } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import type { Batch } from '@/types';

type Filter = 'all' | 'expired' | 'soon' | 'ok' | 'none';

export default function AllBatches() {
  const colors = useColors();
  const { data, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['batches', 'all'], queryFn: async () => (await batchesApi.listAll()).data.data });
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Batch | 'new' | null>(null);
  const term = search.trim().toLowerCase();
  const shown = (data ?? []).filter((b) => (filter === 'all' || expiryStatus(b.expiry_date) === filter)
    && `${b.item?.name ?? ''} ${b.item?.sku ?? ''} ${b.batch_number}`.toLowerCase().includes(term));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: 'Item batches', headerRight: () => <AddButton label="Add batch" permission="inventory.edit" onPress={() => setEditing('new')} /> }} />
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Input value={search} onChangeText={setSearch} placeholder="Search item or batch number" accessibilityLabel="Search" autoCorrect={false} autoCapitalize="none" />
        <Segmented value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'All' }, { value: 'expired', label: 'Expired' }, { value: 'soon', label: '30 days' }, { value: 'ok', label: 'OK' }, { value: 'none', label: 'No date' },
        ]} />
      </View>
      {isPending ? <Loading /> : !data ? <Message title="Could not load" detail={errorMessage(error)} action="Try again" onAction={refetch} /> : (
        <FlatList data={shown} keyExtractor={(b) => b.id} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, flexGrow: 1 }} keyboardShouldPersistTaps="handled"
          refreshControl={<Refresher refreshing={isRefetching} onRefresh={refetch} />}
          ListHeaderComponent={filter === 'all' && !term ? <ExpiryWarning batches={data} /> : null}
          ListEmptyComponent={<Message title={data.length ? 'No batches match' : 'No batches yet'} />}
          renderItem={({ item: b }) => <BatchCard batch={b} title={b.item?.name ?? 'Deleted item'} unit={b.item?.unit} onEdit={() => setEditing(b)} />} />
      )}
      {editing ? <BatchFormSheet batch={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </View>
  );
}
