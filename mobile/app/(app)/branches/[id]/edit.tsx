import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/axios';
import type { ApiResponse, Branch } from '@/types';
import { BranchForm } from '@/components/settings/BranchForm';
import { Screen } from '@/components/ui';

export default function Edit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['branches', id], queryFn: async () => (await api.get<ApiResponse<Branch>>(`/branches/${id}`)).data.data });
  return data ? <BranchForm branch={data} /> : <Screen title="Edit branch" loading={isPending} error={error} onRefresh={refetch} />;
}
