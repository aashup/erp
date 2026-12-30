import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { usersApi } from '@/api/users';
import { useSave, useLeave } from '@/components/settings/form';
import { Button, CanAccess, Card, KeyValue, Row, Screen, confirm } from '@/components/ui';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/hooks/useT';

export default function UserDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave('/users');
  const me = useAuthStore((s) => s.user?.id);
  const { data: user, isPending, error, refetch } = useQuery({ queryKey: ['users', id], queryFn: async () => (await usersApi.get(id)).data.data });
  const remove = useSave(() => usersApi.delete(id), { keys: ['users'], message: tr('User deleted'), onDone: leave });
  return (
    <Screen title={user?.name ?? tr('User')} loading={isPending} error={error} onRefresh={refetch} footer={
      <Row>
        {id !== me ? <CanAccess permission="user.delete"><Button title={tr('Delete')} variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm(tr('Delete this user?'), tr('{name} will no longer be able to sign in.', { name: user?.name }), tr('Delete'), () => remove.mutate())} /></CanAccess> : null}
        <CanAccess permission="user.edit"><Button title={tr('Edit')} icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/users/${id}/edit`)} /></CanAccess>
      </Row>}>
      <Card>
        <KeyValue label={tr('Email')} value={user?.email} />
        <KeyValue label={tr('Phone')} value={user?.phone} />
        <KeyValue label={tr('Role')} value={tr(user?.role ?? '')} />
        <KeyValue label={tr('Branch')} value={user?.branch?.name} />
        <KeyValue label={tr('Status')} value={user?.is_active ? tr('Active') : tr('Inactive')} />
      </Card>
    </Screen>
  );
}
