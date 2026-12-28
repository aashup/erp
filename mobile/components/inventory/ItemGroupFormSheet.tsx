import { useState } from 'react';
import { itemGroupsApi } from '@/api/inventory';
import { Input, Select, Toggle } from '@/components/ui';
import type { ItemGroup } from '@/types';
import { FormSheet } from './FormSheet';
import { withDescendants } from './groupTree';

export function ItemGroupFormSheet({ group, groups, onClose, onSaved }: {
  group?: ItemGroup; groups: ItemGroup[]; onClose: () => void; onSaved?: (group: ItemGroup) => void;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [parentId, setParentId] = useState(group?.parent_id ?? '');
  const [active, setActive] = useState(group?.is_active ?? true);
  const excluded = group ? withDescendants(groups, group.id) : new Set<string>();
  const save = async () => {
    const body = { name: name.trim(), parent_id: parentId || null };
    return (await (group ? itemGroupsApi.update(group.id, { ...body, is_active: active }) : itemGroupsApi.create(body))).data.data;
  };
  return (
    <FormSheet title={group ? 'Edit item group' : 'New item group'} permission={group ? 'inventory.edit' : 'inventory.create'} invalid={!name.trim()}
      save={save} success={group ? 'Item group updated' : 'Item group created'} onSaved={onSaved} onClose={onClose}>
      <Input label="Name" required value={name} onChangeText={setName} placeholder="e.g. Medicine, Grocery" maxLength={255} />
      <Select label="Parent group" value={parentId} onChange={setParentId} allowClear placeholder="None (top level)"
        options={groups.filter((g) => !excluded.has(g.id)).map((g) => ({ value: g.id, label: g.name }))} />
      {group ? <Toggle label="Active" value={active} onChange={setActive} /> : null}
    </FormSheet>
  );
}
