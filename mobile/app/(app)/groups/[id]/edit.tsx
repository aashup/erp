import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { rolesApi } from '@/api/roles';
import { RoleForm } from '@/components/settings/RoleForm';
import { Screen } from '@/components/ui';

export default function Edit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['roles', id], queryFn: async () => (await rolesApi.get(id)).data.data });
  return data ? <RoleForm role={data} /> : <Screen title="Edit group" loading={isPending} error={error} onRefresh={refetch} />;
}
