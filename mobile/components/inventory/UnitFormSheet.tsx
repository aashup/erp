import { useState } from 'react';
import { unitsApi } from '@/api/inventory';
import { Input, Toggle } from '@/components/ui';
import type { Unit } from '@/types';
import { FormSheet } from './FormSheet';

export function UnitFormSheet({ unit, onClose, onSaved }: { unit?: Unit; onClose: () => void; onSaved?: (unit: Unit) => void }) {
  const [value, setValue] = useState(unit?.value ?? '');
  const [label, setLabel] = useState(unit?.label ?? '');
  const [active, setActive] = useState(unit ? unit.status === 'active' : true);
  const save = async () => {
    const body = { value: value.trim(), label: label.trim(), status: active ? 'active' as const : 'inactive' as const };
    return (await (unit ? unitsApi.update(unit.id, body) : unitsApi.create(body))).data.data;
  };
  return (
    <FormSheet title={unit ? 'Edit unit' : 'New unit'} permission={unit ? 'inventory.edit' : 'inventory.create'} invalid={!value.trim() || !label.trim()}
      save={save} success={unit ? 'Unit updated' : 'Unit created'} onSaved={onSaved} onClose={onClose}>
      <Input label="Code" required value={value} onChangeText={setValue} placeholder="e.g. PCS" autoCapitalize="characters" autoCorrect={false} maxLength={20} />
      <Input label="Label" required value={label} onChangeText={setLabel} placeholder="e.g. Pieces" maxLength={255} />
      <Toggle label="Active" value={active} onChange={setActive} hint="Only active units can be used on items" />
    </FormSheet>
  );
}
