import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { rolesApi } from '@/api/roles';
import { useSave, useLeave } from '@/components/settings/form';
import { SYSTEM_ROLES } from '@/components/settings/RoleForm';
import { Button, CanAccess, Card, KeyValue, Row, Screen, confirm } from '@/components/ui';
import { useT } from '@/hooks/useT';
import { useAuthStore } from '@/store/authStore';

export default function GroupDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin'); // only an admin may change groups
  const leave = useLeave('/groups');
  const { data: role, isPending, error, refetch } = useQuery({ queryKey: ['roles', id], queryFn: async () => (await rolesApi.get(id)).data.data });
  const remove = useSave(() => rolesApi.delete(id), { keys: ['roles'], message: tr('Group deleted'), onDone: leave });

  const modules: Record<string, string[]> = {};
  for (const p of role?.permissions ?? []) {
    const [module, ...action] = p.name.split('.');
    (modules[module] ??= []).push(action.join(' '));
  }
  return (
    <Screen title={role?.name ?? tr('Group')} loading={isPending} error={error} onRefresh={refetch} footer={isAdmin ?
      <Row>
        {role && !SYSTEM_ROLES.includes(role.name) ? <CanAccess permission="role.delete"><Button title={tr('Delete')} variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm(tr('Delete this group?'), tr('Users in {name} lose its permissions.', { name: role.name }), tr('Delete'), () => remove.mutate())} /></CanAccess> : null}
        <CanAccess permission="role.edit"><Button title={tr('Edit')} icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/groups/${id}/edit`)} /></CanAccess>
      </Row> : undefined}>
      <Card title={tr('Permissions')}>
        {Object.entries(modules).map(([module, actions]) => <KeyValue key={module} label={module} value={actions.join(', ')} />)}
        {!role?.permissions?.length ? <KeyValue label={tr('None')} value="" /> : null}
      </Card>
    </Screen>
  );
}
