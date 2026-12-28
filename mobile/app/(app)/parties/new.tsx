import { useRouter } from 'expo-router';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { usePartyForm } from '@/components/parties/usePartyForm';
import { Button, CanAccess, Screen } from '@/components/ui';

export default function NewParty() {
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = usePartyForm({ onSaved: () => { leave(router, '/parties'); refresh(); } });
  return (
    <Screen title="New party" footer={<CanAccess permission="party.create"><Button title="Save party" loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
