import { useRouter } from 'expo-router';
import api from '@/lib/axios';
import { Badge, Button, CanAccess, Card, ListScreen, Row, Txt } from '@/components/ui';
import type { Branch, PaginatedResponse } from '@/types';
import { useT } from '@/hooks/useT';

export default function Branches() {
  const tr = useT();
  const router = useRouter();
  return (
    <ListScreen<Branch> title={tr('Branches')} queryKey="branches" searchable={false} emptyText={tr('No branches yet')}
      fetch={(params) => api.get<PaginatedResponse<Branch>>('/branches', { params })}
      header={<CanAccess permission="branch.create"><Button title={tr('Add branch')} icon="plus" style={{ marginBottom: 12 }} onPress={() => router.push('/branches/new')} /></CanAccess>}
      renderItem={(b) => (
        <Card onPress={() => router.push(`/branches/${b.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{b.name}</Txt>{b.is_active ? null : <Badge label={tr('Inactive')} tone="warning" />}</Row>
          <Txt muted size={13}>{[b.code, b.city, b.state].filter(Boolean).join(' · ') || tr('No address')}</Txt>
        </Card>
      )} />
  );
}
