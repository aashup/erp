import { useRouter } from 'expo-router';
import { rolesApi } from '@/api/roles';
import { Button, CanAccess, Card, ListScreen, Row, Txt } from '@/components/ui';
import type { Role } from '@/types';
import { useT } from '@/hooks/useT';

export default function Groups() {
  const tr = useT();
  const router = useRouter();
  return (
    <ListScreen<Role & { id: string }> title={tr('Groups')} queryKey="roles" searchPlaceholder={tr('Search groups')} emptyText={tr('No groups found')}
      fetch={async (params) => {
        const res = await rolesApi.list(params);
        return { ...res, data: { ...res.data, data: res.data.data.map((r) => ({ ...r, id: r.uuid })) } };
      }}
      header={<CanAccess permission="role.create"><Button title={tr('Add group')} icon="plus" style={{ marginBottom: 12 }} onPress={() => router.push('/groups/new')} /></CanAccess>}
      renderItem={(r) => (
        <Card onPress={() => router.push(`/groups/${r.uuid}`)}>
          <Row><Txt bold>{r.name}</Txt><Txt muted size={13}>{tr('{permissions} permissions', { permissions: r.permissions?.length ?? 0 })}</Txt></Row>
        </Card>
      )} />
  );
}
