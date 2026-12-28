import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { rolesApi } from '@/api/roles';
import { useSave, useLeave } from '@/components/settings/form';
import { SYSTEM_ROLES } from '@/components/settings/RoleForm';
import { Button, CanAccess, Card, KeyValue, Row, Screen, confirm } from '@/components/ui';

export default function GroupDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave('/groups');
  const { data: role, isPending, error, refetch } = useQuery({ queryKey: ['roles', id], queryFn: async () => (await rolesApi.get(id)).data.data });
  const remove = useSave(() => rolesApi.delete(id), { keys: ['roles'], message: 'Group deleted', onDone: leave });

  const modules: Record<string, string[]> = {};
  for (const p of role?.permissions ?? []) {
    const [module, ...action] = p.name.split('.');
    (modules[module] ??= []).push(action.join(' '));
  }
  return (
    <Screen title={role?.name ?? 'Group'} loading={isPending} error={error} onRefresh={refetch} footer={
      <Row>
        {role && !SYSTEM_ROLES.includes(role.name) ? <CanAccess permission="role.delete"><Button title="Delete" variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm('Delete this group?', `Users in ${role.name} lose its permissions.`, 'Delete', () => remove.mutate())} /></CanAccess> : null}
        <CanAccess permission="role.edit"><Button title="Edit" icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/groups/${id}/edit`)} /></CanAccess>
      </Row>}>
      <Card title="Permissions">
        {Object.entries(modules).map(([module, actions]) => <KeyValue key={module} label={module} value={actions.join(', ')} />)}
        {!role?.permissions?.length ? <KeyValue label="None" value="" /> : null}
      </Card>
    </Screen>
  );
}
