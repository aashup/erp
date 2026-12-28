import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { partiesApi } from '@/api/parties';
import { leave } from '@/components/inventory/leave';
import { useRefreshMasters } from '@/components/inventory/masters';
import { usePartyForm } from '@/components/parties/usePartyForm';
import { Button, CanAccess, Screen } from '@/components/ui';
import type { Party } from '@/types';

export default function EditParty() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['parties', id], queryFn: async () => (await partiesApi.get(id)).data.data });
  return data ? <EditForm party={data} /> : <Screen title="Edit party" loading={isPending} error={error} onRefresh={refetch} />;
}

function EditForm({ party }: { party: Party }) {
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { fields, submit, saving } = usePartyForm({ party, onSaved: () => { leave(router, '/parties'); refresh(); } });
  return (
    <Screen title="Edit party" footer={<CanAccess permission="party.edit"><Button title="Save changes" loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Screen>
  );
}
