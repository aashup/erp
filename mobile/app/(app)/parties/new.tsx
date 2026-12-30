import { useRouter } from 'expo-router';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { usePartyForm } from '@/components/parties/usePartyForm';
import { Button, CanAccess, Screen } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function NewParty() {
  const tr = useT();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = usePartyForm({ onSaved: () => { leave(router, '/parties'); refresh(); } });
  return (
    <Screen title={tr('New party')} footer={<CanAccess permission="party.create"><Button title={tr('Save party')} loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
