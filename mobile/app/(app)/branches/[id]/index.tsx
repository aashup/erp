import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/axios';
import { useSave, useLeave } from '@/components/settings/form';
import { Button, CanAccess, Card, KeyValue, Row, Screen, confirm } from '@/components/ui';
import type { ApiResponse, Branch, Godown } from '@/types';
import { useT } from '@/hooks/useT';

export default function BranchDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave('/branches');
  const { data: branch, isPending, error, refetch } = useQuery({
    queryKey: ['branches', id], queryFn: async () => (await api.get<ApiResponse<Branch & { godowns?: Godown[] }>>(`/branches/${id}`)).data.data,
  });
  const remove = useSave(() => api.delete(`/branches/${id}`), { keys: ['branches'], message: tr('Branch deleted'), sync: true, onDone: leave });
  return (
    <Screen title={branch?.name ?? tr('Branch')} loading={isPending} error={error} onRefresh={refetch} footer={
      <Row>
        <CanAccess permission="branch.delete"><Button title={tr('Delete')} variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm(tr('Delete this branch?'), tr('{name} will be removed.', { name: branch?.name }), tr('Delete'), () => remove.mutate())} /></CanAccess>
        <CanAccess permission="branch.edit"><Button title={tr('Edit')} icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/branches/${id}/edit`)} /></CanAccess>
      </Row>}>
      <Card>
        <KeyValue label={tr('Code')} value={branch?.code} />
        <KeyValue label={tr('Address')} value={branch?.address} />
        <KeyValue label={tr('City')} value={branch?.city} />
        <KeyValue label={tr('State')} value={branch?.state} />
        <KeyValue label={tr('Status')} value={branch?.is_active ? tr('Active') : tr('Inactive')} />
        <KeyValue label={tr('Godowns')} value={branch?.godowns?.map((g) => g.name).join(', ') || tr('None')} />
      </Card>
    </Screen>
  );
}
