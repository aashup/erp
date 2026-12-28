import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { usersApi } from '@/api/users';
import { UserForm } from '@/components/settings/UserForm';
import { Screen } from '@/components/ui';

export default function Edit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['users', id], queryFn: async () => (await usersApi.get(id)).data.data });
  return data ? <UserForm user={data} /> : <Screen title="Edit user" loading={isPending} error={error} onRefresh={refetch} />;
}
