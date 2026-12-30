import { useRouter } from 'expo-router';
import { employeesApi } from '@/api/payroll';
import { ErrorText, blankToNull, useForm, useSave, useLeave } from '@/components/settings/form';
import { Button, Card, DateField, FieldShell, Input, Screen, Segmented, Select, Toggle } from '@/components/ui';
import { todayLocalDate } from '@/lib/utils';
import type { Employee } from '@/types';
import { EMPLOYMENT, useDepartments, useDesignations } from './shared';
import { useT } from '@/hooks/useT';

const GENDERS = ['male', 'female', 'other'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
type Employment = Employee['employment_type'];

export function EmployeeForm({ employee: e }: { employee?: Employee }) {
  const tr = useT();
  const router = useRouter();
  const leave = useLeave('/payroll/employees');
  const { data: departments = [] } = useDepartments();
  const { data: designations = [] } = useDesignations();
  const { form, set, setForm } = useForm({
    name: e?.name ?? '', gender: e?.gender ?? '', date_of_birth: e?.date_of_birth?.slice(0, 10) ?? '', phone: e?.phone ?? '', email: e?.email ?? '',
    address: e?.address ?? '', city: e?.city ?? '', state: e?.state ?? '',
    department_id: e?.department_id ?? '', designation_id: e?.designation_id ?? '', joining_date: e?.joining_date?.slice(0, 10) ?? todayLocalDate(),
    employment_type: e?.employment_type ?? 'permanent' as Employment,
    bank_account_name: e?.bank_account_name ?? '', bank_account_no: e?.bank_account_no ?? '', bank_ifsc: e?.bank_ifsc ?? '', bank_name: e?.bank_name ?? '',
    pan: e?.pan ?? '', pf_number: e?.pf_number ?? '', esi_number: e?.esi_number ?? '',
    is_pf_applicable: e?.is_pf_applicable ?? true, is_esi_applicable: e?.is_esi_applicable ?? true, is_active: e?.is_active ?? true,
  });
  const save = useSave(async () => {
    const { is_active, ...rest } = form;
    const data = blankToNull(rest) as Partial<Employee>;
    return (await (e ? employeesApi.update(e.id, { ...data, is_active }) : employeesApi.create(data))).data.data;
  }, { keys: ['employees'], message: tr('Employee saved'), onDone: ({ id }) => (e ? leave() : router.replace(`/payroll/employees/${id}`)) });
  // Active ones, those without a department, and the one already chosen
  const designationOptions = designations.filter((d) => d.id === form.designation_id || (d.is_active && (!form.department_id || !d.department_id || d.department_id === form.department_id)));

  return (
    <Screen title={e ? tr('Edit employee') : tr('New employee')}
      footer={<Button title={tr('Save')} loading={save.isPending} disabled={!form.name.trim() || !form.joining_date} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <Card title={tr('Personal')}>
        <Input label={tr('Name')} required value={form.name} onChangeText={set('name')} />
        <FieldShell label={tr('Gender')}><Segmented options={GENDERS} value={form.gender} onChange={(v) => set('gender')(v as typeof form.gender)} /></FieldShell>
        <DateField label={tr('Date of birth')} value={form.date_of_birth} onChange={set('date_of_birth')} allowClear />
        <Input label={tr('Phone')} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
        <Input label={tr('Email')} value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
        <Input label={tr('Address')} value={form.address} onChangeText={set('address')} multiline />
        <Input label={tr('City')} value={form.city} onChangeText={set('city')} />
        <Input label={tr('State')} value={form.state} onChangeText={set('state')} />
      </Card>
      <Card title={tr('Job')}>
        <Select label={tr('Department')} allowClear options={departments.filter((d) => d.is_active || d.id === form.department_id).map((d) => ({ value: d.id, label: d.name }))} value={form.department_id}
          onChange={(id) => setForm((f) => ({ ...f, department_id: id, designation_id: '' }))} />
        <Select label={tr('Designation')} allowClear options={designationOptions.map((d) => ({ value: d.id, label: d.name }))} value={form.designation_id} onChange={set('designation_id')} />
        <DateField label={tr('Joining date')} required value={form.joining_date} onChange={set('joining_date')} />
        <FieldShell label={tr('Employment')}><Segmented options={EMPLOYMENT} value={form.employment_type} onChange={(v) => set('employment_type')(v as Employment)} /></FieldShell>
        {e ? <Toggle label={tr('Active')} hint={tr('Inactive employees are left out of payroll')} value={form.is_active} onChange={set('is_active')} /> : null}
      </Card>
      <Card title={tr('Bank account')}>
        <Input label={tr('Account name')} value={form.bank_account_name} onChangeText={set('bank_account_name')} />
        <Input label={tr('Account number')} value={form.bank_account_no} onChangeText={set('bank_account_no')} autoCorrect={false} autoComplete="off" keyboardType="number-pad" />
        <Input label={tr('IFSC')} value={form.bank_ifsc} onChangeText={(v) => set('bank_ifsc')(v.toUpperCase())} autoCapitalize="characters" autoCorrect={false} />
        <Input label={tr('Bank')} value={form.bank_name} onChangeText={set('bank_name')} />
      </Card>
      <Card title={tr('Tax and benefits')}>
        <Input label={tr('PAN')} value={form.pan} onChangeText={(v) => set('pan')(v.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={10} />
        <Toggle label={tr('PF applies')} value={form.is_pf_applicable} onChange={set('is_pf_applicable')} />
        <Input label={tr('PF number')} value={form.pf_number} onChangeText={set('pf_number')} autoCorrect={false} />
        <Toggle label={tr('ESI applies')} value={form.is_esi_applicable} onChange={set('is_esi_applicable')} />
        <Input label={tr('ESI number')} value={form.esi_number} onChangeText={set('esi_number')} autoCorrect={false} />
      </Card>
    </Screen>
  );
}
