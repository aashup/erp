import { useRouter } from 'expo-router';
import { rolesApi } from '@/api/roles';
import { Button, CanAccess, Card, ListScreen, Row, Txt } from '@/components/ui';
import type { Role } from '@/types';

export default function Groups() {
  const router = useRouter();
  return (
    <ListScreen<Role & { id: string }> title="Groups" queryKey="roles" searchPlaceholder="Search groups" emptyText="No groups found"
      fetch={async (params) => {
        const res = await rolesApi.list(params);
        return { ...res, data: { ...res.data, data: res.data.data.map((r) => ({ ...r, id: r.uuid })) } };
      }}
      header={<CanAccess permission="role.create"><Button title="Add group" icon="plus" style={{ marginBottom: 12 }} onPress={() => router.push('/groups/new')} /></CanAccess>}
      renderItem={(r) => (
        <Card onPress={() => router.push(`/groups/${r.uuid}`)}>
          <Row><Txt bold>{r.name}</Txt><Txt muted size={13}>{r.permissions?.length ?? 0} permissions</Txt></Row>
        </Card>
      )} />
  );
}
