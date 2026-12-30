import { useState } from 'react';
import { router } from 'expo-router';
import { ledgersApi } from '@/api/accounting';
import { drCr } from '@/components/accounting/logic';
import { useAllGroups } from '@/components/accounting/queries';
import { Badge, CanAccess, Card, IconButton, ListScreen, Row, Select, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import type { Ledger } from '@/types';
import { useT } from '@/hooks/useT';

export default function Ledgers() {
  const tr = useT();
  const colors = useColors();
  const { data: groups = [] } = useAllGroups();
  const [groupId, setGroupId] = useState('');
  return (
    <ListScreen<Ledger> title={tr('Ledgers')} queryKey="ledgers" fetch={ledgersApi.list} params={groupId ? { group_id: groupId } : undefined}
      searchPlaceholder={tr('Search ledgers')} emptyText={tr('No ledgers yet')}
      headerRight={() => <CanAccess permission="accounting.create"><IconButton icon="plus" label={tr('New ledger')} color={colors.primary} onPress={() => router.push('/accounting/ledgers/new')} /></CanAccess>}
      header={<Select value={groupId} onChange={setGroupId} allowClear placeholder={tr('All groups')} options={groups.map((g) => ({ value: g.id, label: g.name }))} />}
      renderItem={(l) => (
        <Card onPress={() => router.push(`/accounting/ledgers/${l.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{l.name}</Txt>{l.is_system ? <Badge label={tr('System')} /> : null}</Row>
          <Row>
            <Txt muted size={13} style={{ flex: 1 }}>{l.group?.name ?? tr('No group')}{l.alias ? ` · ${l.alias}` : ''}</Txt>
            {Number(l.opening_balance) ? <Txt muted size={13}>{tr('Opening {opening}', { opening: drCr(Number(l.opening_balance) * (l.opening_type === 'cr' ? -1 : 1)) })}</Txt> : null}
          </Row>
        </Card>
      )} />
  );
}
