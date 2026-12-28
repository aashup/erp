import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { useItemForm } from '@/components/inventory/useItemForm';
import { Button, CanAccess, Screen } from '@/components/ui';
import type { Item } from '@/types';

export default function EditItem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['items', id], queryFn: async () => (await itemsApi.get(id)).data.data });
  return data ? <EditForm item={data} /> : <Screen title="Edit item" loading={isPending} error={error} onRefresh={refetch} />;
}

function EditForm({ item }: { item: Item }) {
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = useItemForm(item, () => { leave(router, '/inventory/items'); refresh(); });
  return (
    <Screen title="Edit item" footer={<CanAccess permission="inventory.edit"><Button title="Save changes" loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
