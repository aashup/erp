import { useState } from 'react';
import { unitsApi } from '@/api/inventory';
import { Input, Toggle } from '@/components/ui';
import type { Unit } from '@/types';
import { FormSheet } from './FormSheet';
import { useT } from '@/hooks/useT';

export function UnitFormSheet({ unit, onClose, onSaved }: { unit?: Unit; onClose: () => void; onSaved?: (unit: Unit) => void }) {
  const tr = useT();
  const [value, setValue] = useState(unit?.value ?? '');
  const [label, setLabel] = useState(unit?.label ?? '');
  const [active, setActive] = useState(unit ? unit.status === 'active' : true);
  const save = async () => {
    const body = { value: value.trim(), label: label.trim(), status: active ? 'active' as const : 'inactive' as const };
    return (await (unit ? unitsApi.update(unit.id, body) : unitsApi.create(body))).data.data;
  };
  return (
    <FormSheet title={unit ? tr('Edit unit') : tr('New unit')} permission={unit ? 'inventory.edit' : 'inventory.create'} invalid={!value.trim() || !label.trim()}
      save={save} success={unit ? tr('Unit updated') : tr('Unit created')} onSaved={onSaved} onClose={onClose}>
      <Input label={tr('Code')} required value={value} onChangeText={setValue} placeholder={tr('e.g. PCS')} autoCapitalize="characters" autoCorrect={false} maxLength={20} />
      <Input label={tr('Label')} required value={label} onChangeText={setLabel} placeholder={tr('e.g. Pieces')} maxLength={255} />
      <Toggle label={tr('Active')} value={active} onChange={setActive} hint={tr('Only active units can be used on items')} />
    </FormSheet>
  );
}
