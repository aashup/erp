import { useState } from 'react';
import { View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { godownsApi } from '@/api/inventory';
import { AddButton } from '@/components/inventory/AddButton';
import { FormSheet } from '@/components/inventory/FormSheet';
import { useRefreshMasters } from '@/components/inventory/masters';
import { Badge, CanAccess, Card, IconButton, Input, ListScreen, Row, Toggle, Txt, confirm } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { Godown } from '@/types';

export default function Godowns() {
  const colors = useColors();
  const refresh = useRefreshMasters();
  const [editing, setEditing] = useState<Godown | 'new' | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => godownsApi.delete(id),
    onSuccess: () => { toast.success('Godown deleted'); refresh(); },
  });
  return (
    <>
      <ListScreen<Godown> title="Godowns" queryKey="godowns" fetch={godownsApi.list} searchable={false} emptyText="No godowns yet"
        header={<View /* keeps the space above the first card */ />}
        headerRight={() => <AddButton label="Add godown" permission="inventory.create" onPress={() => setEditing('new')} />}
        renderItem={(g) => (
          <Card>
            <Row>
              <Txt bold style={{ flex: 1 }}>{g.name}{g.code ? ` (${g.code})` : ''}</Txt>
              {g.is_default ? <Badge label="Default" tone="primary" /> : null}
              {g.is_active ? null : <Badge label="Inactive" />}
            </Row>
            <Row>
              <Txt muted size={13} style={{ flex: 1 }}>{[g.address, g.branch?.name].filter(Boolean).join(' · ')}</Txt>
              <CanAccess permission="inventory.edit"><IconButton icon="edit-2" label={`Edit ${g.name}`} onPress={() => setEditing(g)} /></CanAccess>
              <CanAccess permission="inventory.delete">
                <IconButton icon="trash-2" label={`Delete ${g.name}`} color={colors.danger} disabled={remove.isPending}
                  onPress={() => confirm(`Delete ${g.name}?`, 'It will no longer be available for new entries. Past stock movements are kept.', 'Delete', () => remove.mutate(g.id))} />
              </CanAccess>
            </Row>
          </Card>
        )} />
      {editing ? <GodownSheet godown={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function GodownSheet({ godown, onClose }: { godown?: Godown; onClose: () => void }) {
  const [name, setName] = useState(godown?.name ?? '');
  const [code, setCode] = useState(godown?.code ?? '');
  const [address, setAddress] = useState(godown?.address ?? '');
  const [isDefault, setDefault] = useState(godown?.is_default ?? false);
  const [active, setActive] = useState(godown?.is_active ?? true);
  const save = () => {
    const body = { name: name.trim(), code: code.trim() || null, address: address.trim() || null, is_default: isDefault };
    return godown ? godownsApi.update(godown.id, { ...body, is_active: active }) : godownsApi.create(body);
  };
  return (
    <FormSheet title={godown ? 'Edit godown' : 'New godown'} permission={godown ? 'inventory.edit' : 'inventory.create'} invalid={!name.trim()}
      save={save} success={godown ? 'Godown updated' : 'Godown created'} onClose={onClose}>
      <Input label="Name" required value={name} onChangeText={setName} maxLength={255} />
      <Input label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={50} />
      <Input label="Address" value={address} onChangeText={setAddress} multiline />
      <Toggle label="Default godown" value={isDefault} onChange={setDefault} hint="Chosen first on new bills" />
      {godown ? <Toggle label="Active" value={active} onChange={setActive} /> : null}
    </FormSheet>
  );
}
