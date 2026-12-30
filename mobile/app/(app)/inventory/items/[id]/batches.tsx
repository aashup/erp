import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { batchesApi, itemsApi } from '@/api/inventory';
import { AddButton } from '@/components/inventory/AddButton';
import { BatchCard, BatchFormSheet, ExpiryWarning } from '@/components/inventory/batches';
import { Message, Screen } from '@/components/ui';
import type { Batch } from '@/types';
import { useT } from '@/hooks/useT';

export default function ItemBatches() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: item } = useQuery({ queryKey: ['items', id], queryFn: async () => (await itemsApi.get(id)).data.data });
  const { data: batches, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['batches', id], queryFn: async () => (await batchesApi.list(id)).data.data });
  const [editing, setEditing] = useState<Batch | 'new' | null>(null);

  return (
    <Screen title={item ? tr('{name} batches', { name: item.name }) : tr('Batches')} loading={isPending} error={batches ? null : error} refreshing={isRefetching} onRefresh={refetch}
      headerRight={() => <AddButton label={tr('Add batch')} permission="inventory.edit" onPress={() => setEditing('new')} />}>
      <ExpiryWarning batches={batches ?? []} />
      {batches?.length ? batches.map((b) => <BatchCard key={b.id} batch={b} unit={item?.unit} onEdit={() => setEditing(b)} />)
        : <Message title={tr('No batches yet')} detail={tr('Add a batch before entering stock for this item.')} />}
      {editing ? <BatchFormSheet itemId={id} batch={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </Screen>
  );
}
