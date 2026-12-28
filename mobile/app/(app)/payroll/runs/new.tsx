import { useRouter } from 'expo-router';
import { payrollApi } from '@/api/payroll';
import { MONTHS } from '@/components/payroll/shared';
import { ErrorText, useForm, useSave } from '@/components/settings/form';
import { Button, Input, NumberInput, Screen, Select, Txt, toNumber } from '@/components/ui';

export default function GeneratePayroll() {
  const router = useRouter();
  const now = new Date();
  const { form, set } = useForm({ month: String(now.getMonth() + 1), year: String(now.getFullYear()), working_days: '26', notes: '' });
  const [month, year, working_days] = [form.month, form.year, form.working_days].map(toNumber);
  const save = useSave(async () => (await payrollApi.generate({ month, year, working_days, notes: form.notes.trim() || undefined })).data.data,
    { keys: ['payroll-runs'], message: 'Payroll generated', onDone: (run) => router.replace(`/payroll/runs/${run.id}`) });
  const valid = Number.isInteger(year) && year >= 2000 && year <= 2100 && Number.isInteger(working_days) && working_days >= 1 && working_days <= 31;
  return (
    <Screen title="Generate payroll" footer={<Button title="Generate" loading={save.isPending} disabled={!valid} onPress={() => save.mutate()} />}>
      <Select label="Month" required options={MONTHS.map((label, i) => ({ value: String(i + 1), label }))} value={form.month} onChange={set('month')} />
      <NumberInput label="Year" required value={form.year} onChangeText={set('year')} keyboardType="number-pad" maxLength={4} />
      <NumberInput label="Working days" required value={form.working_days} onChangeText={set('working_days')} keyboardType="number-pad" maxLength={2} />
      <Input label="Notes" value={form.notes} onChangeText={set('notes')} multiline />
      <ErrorText error={save.error} />
      <Txt muted>This makes a draft for every active employee who has a salary, with all days present. Correct the days on the next page, before you approve it.</Txt>
    </Screen>
  );
}
