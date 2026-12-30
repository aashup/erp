import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { authApi } from '@/api/auth';
import { useForm } from '@/components/settings/form';
import { stateOptions, stateName } from '@/components/settings/states';
import { Button, Input, KeyboardArea, Select, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/hooks/useT';

export default function Register() {
  const tr = useT();
  const colors = useColors();
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const { form, set } = useForm({ company_name: '', gstin: '', state_code: '', name: '', email: '', phone: '', password: '', password_confirmation: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setGstin = (text: string) => {
    const gstin = text.toUpperCase().trim();
    set('gstin')(gstin);
    // A GSTIN starts with its state's code
    if (gstin.length === 15 && stateName(gstin.slice(0, 2))) set('state_code')(gstin.slice(0, 2));
  };
  const submit = async () => {
    const problem = !form.company_name.trim() || !form.state_code || !form.name.trim() || !form.email.trim() || !form.password ? tr('Fill in all the fields marked *')
      : form.gstin && form.gstin.length !== 15 ? tr('A GSTIN has 15 characters')
        : form.password.length < 8 ? tr('The password needs at least 8 characters')
          : form.password !== form.password_confirmation ? tr('The two passwords are not the same') : '';
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const { user, company, permissions, token } = (await authApi.register({
        ...form, company_name: form.company_name.trim(), name: form.name.trim(), email: form.email.trim(),
        gstin: form.gstin || undefined, phone: form.phone.trim() || undefined, state: stateName(form.state_code),
      })).data.data;
      await setAuth({ ...user, company, permissions }, token); // the root layout then shows the app
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardArea>
        <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
          <Txt bold size={28} style={{ marginBottom: 20 }}>{tr('Create a company')}</Txt>
          <Input label={tr('Company name')} required value={form.company_name} onChangeText={set('company_name')} />
          <Input label={tr('GSTIN')} value={form.gstin} onChangeText={setGstin} autoCapitalize="characters" autoCorrect={false} maxLength={15} />
          <Select label={tr('State')} required options={stateOptions()} value={form.state_code} onChange={set('state_code')} />
          <Input label={tr('Your name')} required value={form.name} onChangeText={set('name')} autoComplete="name" />
          <Input label={tr('Email')} required value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
          <Input label={tr('Phone')} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" maxLength={15} />
          <Input label={tr('Password')} required value={form.password} onChangeText={set('password')} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          <Input label={tr('Repeat the password')} required value={form.password_confirmation} onChangeText={set('password_confirmation')} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          {error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{error}</Txt> : null}
          <Button title={tr('Create company')} onPress={submit} loading={busy} />
          <Button title={tr('Back to sign in')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))} style={{ marginTop: 12 }} />
        </ScrollView>
      </KeyboardArea>
    </SafeAreaView>
  );
}
