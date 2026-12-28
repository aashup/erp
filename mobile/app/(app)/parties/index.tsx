import { useState } from 'react';
import { useRouter } from 'expo-router';
import { partiesApi } from '@/api/parties';
import { AddButton } from '@/components/inventory/AddButton';
import { fetchMatching } from '@/components/inventory/fetchMatching';
import { Badge, Card, ListScreen, Row, Segmented, Txt, type Tone } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { Party } from '@/types';

type Filter = '' | Party['type'];
const TONE: Record<Party['type'], Tone> = { customer: 'primary', vendor: 'success', both: 'warning' };
const LABEL: Record<Party['type'], string> = { customer: 'Customer', vendor: 'Vendor', both: 'Both' };

/** The API ignores the search for a filtered type, so filter by type here when searching. */
const fetchParties = ({ type, ...params }: Record<string, string>) => (type && params.search
  ? fetchMatching<Party>(partiesApi.list, { ...params, per_page: '100' }, (p) => p.type === type || p.type === 'both')
  : partiesApi.list(type ? { ...params, type } : params));

export default function PartiesPage() {
  const router = useRouter();
  const [type, setType] = useState<Filter>('');
  return (
    <ListScreen<Party> title="Parties" queryKey="parties" fetch={fetchParties} params={type ? { type } : undefined}
      searchPlaceholder="Search name or GSTIN" emptyText="No parties yet"
      headerRight={() => <AddButton label="Add party" permission="party.create" onPress={() => router.push('/parties/new')} />}
      header={<Segmented value={type} onChange={setType} options={[{ value: '', label: 'All' }, { value: 'customer', label: 'Customers' }, { value: 'vendor', label: 'Vendors' }, { value: 'both', label: 'Both' }]} />}
      renderItem={(p) => (
        <Card onPress={() => router.push(`/parties/${p.id}`)}>
          <Row>
            <Txt bold style={{ flex: 1 }}>{p.name}</Txt>
            {p.is_active ? null : <Badge label="Inactive" />}
            <Badge label={LABEL[p.type]} tone={TONE[p.type]} />
          </Row>
          <Txt muted size={13}>{[p.phone, p.city, p.gstin].filter(Boolean).join(' · ') || 'No contact details'}</Txt>
          {Number(p.credit_limit) ? <Txt muted size={13}>Credit limit {formatCurrency(Number(p.credit_limit))}</Txt> : null}
        </Card>
      )} />
  );
}
