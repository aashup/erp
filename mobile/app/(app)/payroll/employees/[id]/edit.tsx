import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { employeesApi } from '@/api/payroll';
import { EmployeeForm } from '@/components/payroll/EmployeeForm';
import { Screen } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function EditEmployee() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['employees', id], queryFn: async () => (await employeesApi.get(id)).data.data });
  return data ? <EmployeeForm employee={data} /> : <Screen title={tr('Edit employee')} loading={isPending} error={error} onRefresh={refetch} />;
}
