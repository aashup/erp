import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { thermalTemplatesApi } from '@/api/thermalTemplates';
import { ThermalForm } from '@/components/settings/ThermalForm';
import { Screen } from '@/components/ui';

export default function EditThermalTemplate() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['thermal-templates', id], queryFn: async () => (await thermalTemplatesApi.get(id)).data.data });
  return data ? <ThermalForm template={data} /> : <Screen title="Thermal template" loading={isPending} error={error} onRefresh={refetch} />;
}
