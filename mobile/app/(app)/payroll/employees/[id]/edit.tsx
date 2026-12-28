import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { employeesApi } from '@/api/payroll';
import { EmployeeForm } from '@/components/payroll/EmployeeForm';
import { Screen } from '@/components/ui';

export default function EditEmployee() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['employees', id], queryFn: async () => (await employeesApi.get(id)).data.data });
  return data ? <EmployeeForm employee={data} /> : <Screen title="Edit employee" loading={isPending} error={error} onRefresh={refetch} />;
}
