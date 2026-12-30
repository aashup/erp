import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { unitsApi } from '@/api/inventory';
import { AddButton } from '@/components/inventory/AddButton';
import { fetchMatching } from '@/components/inventory/fetchMatching';
import { useRefreshMasters } from '@/components/inventory/masters';
import { UnitFormSheet } from '@/components/inventory/UnitFormSheet';
import { Badge, CanAccess, Card, IconButton, ListScreen, Row, Segmented, Txt, confirm } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { Unit } from '@/types';

type Status = '' | Unit['status'];

const fetchUnits = (params: Record<string, string>) => (params.search && params.status
  ? fetchMatching<Unit>(unitsApi.list, params, (u) => u.status === params.status) : unitsApi.list(params));

export default function Units() {
  const colors = useColors();
  const refresh = useRefreshMasters();
  const [status, setStatus] = useState<Status>('');
  const [editing, setEditing] = useState<Unit | 'new' | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => unitsApi.delete(id),
    onSuccess: () => { toast.success('Unit deleted'); refresh(); },
  });
  return (
    <>
      <ListScreen<Unit> title="Units" queryKey="units" fetch={fetchUnits} params={status ? { status } : undefined} searchPlaceholder="Search code or label" emptyText="No units yet"
        headerRight={() => <AddButton label="Add unit" permission="inventory.create" onPress={() => setEditing('new')} />}
        header={<Segmented value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />}
        renderItem={(u) => (
          <Card>
            <Row>
              <Txt style={{ flex: 1 }}><Txt bold>{u.label}</Txt> <Txt muted>{u.value}</Txt></Txt>
              {u.status === 'active' ? null : <Badge label="Inactive" />}
              <CanAccess permission="inventory.edit"><IconButton icon="edit-2" label={`Edit ${u.label}`} onPress={() => setEditing(u)} /></CanAccess>
              <CanAccess permission="inventory.delete">
                <IconButton icon="trash-2" label={`Delete ${u.label}`} color={colors.danger} disabled={remove.isPending}
                  onPress={() => confirm(`Delete ${u.label}?`, 'It can no longer be chosen for items.', 'Delete', () => remove.mutate(u.id))} />
              </CanAccess>
            </Row>
          </Card>
        )} />
      {editing ? <UnitFormSheet unit={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
