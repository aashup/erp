import api from '@/lib/axios';
import { Button, Input, Screen, Select, Toggle } from '@/components/ui';
import type { Branch } from '@/types';
import { ErrorText, blankToNull, useForm, useSave, useLeave } from './form';
import { STATE_OPTIONS, stateName } from './states';

export function BranchForm({ branch }: { branch?: Branch }) {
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
  }, { keys: ['branches'], message: 'Branch saved', sync: true, onDone: leave });
  return (
    <Screen title={branch ? 'Edit branch' : 'New branch'}
      footer={<Button title="Save" loading={save.isPending} disabled={!form.name.trim()} onPress={() => save.mutate()} />}>
      <Input label="Name" required value={form.name} onChangeText={set('name')} />
      <Input label="Code" value={form.code} onChangeText={set('code')} autoCapitalize="characters" />
      <Input label="Address" value={form.address} onChangeText={set('address')} multiline />
      <Input label="City" value={form.city} onChangeText={set('city')} />
      <Select label="State" options={STATE_OPTIONS} value={form.state_code} onChange={set('state_code')} allowClear />
      {branch ? <Toggle label="Active" value={form.is_active} onChange={set('is_active')} /> : null}
      <ErrorText error={save.error} />
    </Screen>
  );
}
