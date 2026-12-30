import { useState } from 'react';
import { itemGroupsApi } from '@/api/inventory';
import { Input, Select, Toggle } from '@/components/ui';
import type { ItemGroup } from '@/types';
import { FormSheet } from './FormSheet';
import { withDescendants } from './groupTree';
import { useT } from '@/hooks/useT';

export function ItemGroupFormSheet({ group, groups, onClose, onSaved }: {
  group?: ItemGroup; groups: ItemGroup[]; onClose: () => void; onSaved?: (group: ItemGroup) => void;
}) {
  const tr = useT();
  const [name, setName] = useState(group?.name ?? '');
  const [parentId, setParentId] = useState(group?.parent_id ?? '');
  const [active, setActive] = useState(group?.is_active ?? true);
  const excluded = group ? withDescendants(groups, group.id) : new Set<string>();
  const save = async () => {
    const body = { name: name.trim(), parent_id: parentId || null };
    return (await (group ? itemGroupsApi.update(group.id, { ...body, is_active: active }) : itemGroupsApi.create(body))).data.data;
  };
  return (
    <FormSheet title={group ? tr('Edit item group') : tr('New item group')} permission={group ? 'inventory.edit' : 'inventory.create'} invalid={!name.trim()}
      save={save} success={group ? tr('Item group updated') : tr('Item group created')} onSaved={onSaved} onClose={onClose}>
      <Input label={tr('Name')} required value={name} onChangeText={setName} placeholder={tr('e.g. Medicine, Grocery')} maxLength={255} />
      <Select label={tr('Parent group')} value={parentId} onChange={setParentId} allowClear placeholder={tr('None (top level)')}
        options={groups.filter((g) => !excluded.has(g.id)).map((g) => ({ value: g.id, label: g.name }))} />
      {group ? <Toggle label={tr('Active')} value={active} onChange={setActive} /> : null}
    </FormSheet>
  );
}
