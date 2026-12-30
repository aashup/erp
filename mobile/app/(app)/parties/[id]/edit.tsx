import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { partiesApi } from '@/api/parties';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { usePartyForm } from '@/components/parties/usePartyForm';
import { Button, CanAccess, Screen } from '@/components/ui';
import type { Party } from '@/types';
import { useT } from '@/hooks/useT';

export default function EditParty() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['parties', id], queryFn: async () => (await partiesApi.get(id)).data.data });
  return data ? <EditForm party={data} /> : <Screen title={tr('Edit party')} loading={isPending} error={error} onRefresh={refetch} />;
}

function EditForm({ party }: { party: Party }) {
  const tr = useT();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = usePartyForm({ party, onSaved: () => { leave(router, '/parties'); refresh(); } });
  return (
    <Screen title={tr('Edit party')} footer={<CanAccess permission="party.edit"><Button title={tr('Save changes')} loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
