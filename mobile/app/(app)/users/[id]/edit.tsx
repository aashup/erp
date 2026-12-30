import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { usersApi } from '@/api/users';
import { UserForm } from '@/components/settings/UserForm';
import { Screen } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function Edit() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['users', id], queryFn: async () => (await usersApi.get(id)).data.data });
  return data ? <UserForm user={data} /> : <Screen title={tr('Edit user')} loading={isPending} error={error} onRefresh={refetch} />;
}
