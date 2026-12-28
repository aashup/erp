import { useRouter } from 'expo-router';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { useItemForm } from '@/components/inventory/useItemForm';
import { Button, CanAccess, Screen } from '@/components/ui';

export default function NewItem() {
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = useItemForm(undefined, () => { leave(router, '/inventory/items'); refresh(); });
  return (
    <Screen title="New item" footer={<CanAccess permission="inventory.create"><Button title="Save item" loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
