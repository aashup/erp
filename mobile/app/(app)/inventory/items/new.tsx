import { useRouter } from 'expo-router';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { useItemForm } from '@/components/inventory/useItemForm';
import { Button, CanAccess, Screen } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function NewItem() {
  const tr = useT();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = useItemForm(undefined, () => { leave(router, '/inventory/items'); refresh(); });
  return (
    <Screen title={tr('New item')} footer={<CanAccess permission="inventory.create"><Button title={tr('Save item')} loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
