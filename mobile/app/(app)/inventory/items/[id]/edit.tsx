import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { useItemForm } from '@/components/inventory/useItemForm';
import { Button, CanAccess, Screen } from '@/components/ui';
import type { Item } from '@/types';
import { useT } from '@/hooks/useT';

export default function EditItem() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['items', id], queryFn: async () => (await itemsApi.get(id)).data.data });
  return data ? <EditForm item={data} /> : <Screen title={tr('Edit item')} loading={isPending} error={error} onRefresh={refetch} />;
}

function EditForm({ item }: { item: Item }) {
  const tr = useT();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = useItemForm(item, () => { leave(router, '/inventory/items'); refresh(); });
  return (
    <Screen title={tr('Edit item')} footer={<CanAccess permission="inventory.edit"><Button title={tr('Save changes')} loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
