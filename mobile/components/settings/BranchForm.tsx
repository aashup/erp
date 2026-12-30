import api from '@/lib/axios';
import { Button, Input, Screen, Select, Toggle } from '@/components/ui';
import type { Branch } from '@/types';
import { ErrorText, blankToNull, useForm, useSave, useLeave } from './form';
import { stateOptions, stateName } from './states';
import { useT } from '@/hooks/useT';

export function BranchForm({ branch }: { branch?: Branch }) {
  const tr = useT();
  const leave = useLeave('/branches');
  const { form, set } = useForm({
    name: branch?.name ?? '', code: branch?.code ?? '', address: branch?.address ?? '', city: branch?.city ?? '',
    state_code: branch?.state_code ?? '', is_active: branch?.is_active ?? true,
  });
  const save = useSave(async () => {
    const { is_active, ...rest } = form;
    // Keep the state's name if its code was not changed: it may not be in our list
    const state = form.state_code === (branch?.state_code ?? '') ? branch?.state ?? '' : stateName(form.state_code);
    const data = blankToNull({ ...rest, state });
    return branch ? api.put(`/branches/${branch.id}`, { ...data, is_active }) : api.post('/branches', data);
  }, { keys: ['branches'], message: tr('Branch saved'), sync: true, onDone: leave });
  return (
    <Screen title={branch ? tr('Edit branch') : tr('New branch')}
      footer={<Button title={tr('Save')} loading={save.isPending} disabled={!form.name.trim()} onPress={() => save.mutate()} />}>
      <Input label={tr('Name')} required value={form.name} onChangeText={set('name')} />
      <Input label={tr('Code')} value={form.code} onChangeText={set('code')} autoCapitalize="characters" />
      <Input label={tr('Address')} value={form.address} onChangeText={set('address')} multiline />
      <Input label={tr('City')} value={form.city} onChangeText={set('city')} />
      <Select label={tr('State')} options={stateOptions()} value={form.state_code} onChange={set('state_code')} allowClear />
      {branch ? <Toggle label={tr('Active')} value={form.is_active} onChange={set('is_active')} /> : null}
      <ErrorText error={save.error} />
    </Screen>
  );
}
