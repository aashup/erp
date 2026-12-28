import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/axios';
import { useSave, useLeave } from '@/components/settings/form';
import { Button, CanAccess, Card, KeyValue, Row, Screen, confirm } from '@/components/ui';
import type { ApiResponse, Branch, Godown } from '@/types';

export default function BranchDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const leave = useLeave('/branches');
  const { data: branch, isPending, error, refetch } = useQuery({
    queryKey: ['branches', id], queryFn: async () => (await api.get<ApiResponse<Branch & { godowns?: Godown[] }>>(`/branches/${id}`)).data.data,
  });
  const remove = useSave(() => api.delete(`/branches/${id}`), { keys: ['branches'], message: 'Branch deleted', sync: true, onDone: leave });
  return (
    <Screen title={branch?.name ?? 'Branch'} loading={isPending} error={error} onRefresh={refetch} footer={
      <Row>
        <CanAccess permission="branch.delete"><Button title="Delete" variant="danger" style={{ flex: 1 }} loading={remove.isPending}
          onPress={() => confirm('Delete this branch?', `${branch?.name} will be removed.`, 'Delete', () => remove.mutate())} /></CanAccess>
        <CanAccess permission="branch.edit"><Button title="Edit" icon="edit-2" style={{ flex: 1 }} onPress={() => router.push(`/branches/${id}/edit`)} /></CanAccess>
      </Row>}>
      <Card>
        <KeyValue label="Code" value={branch?.code} />
        <KeyValue label="Address" value={branch?.address} />
        <KeyValue label="City" value={branch?.city} />
        <KeyValue label="State" value={branch?.state} />
        <KeyValue label="Status" value={branch?.is_active ? 'Active' : 'Inactive'} />
        <KeyValue label="Godowns" value={branch?.godowns?.map((g) => g.name).join(', ') || 'None'} />
      </Card>
    </Screen>
  );
}
