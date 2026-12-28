import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { authApi } from '@/api/auth';
import { useForm } from '@/components/settings/form';
import { STATE_OPTIONS, stateName } from '@/components/settings/states';
import { Button, Input, Select, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { colors } from '@/lib/theme';
import { useAuthStore } from '@/store/authStore';

export default function Register() {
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
    const problem = !form.company_name.trim() || !form.state_code || !form.name.trim() || !form.email.trim() || !form.password ? 'Fill in all the fields marked *'
      : form.gstin && form.gstin.length !== 15 ? 'A GSTIN has 15 characters'
        : form.password.length < 8 ? 'The password needs at least 8 characters'
          : form.password !== form.password_confirmation ? 'The two passwords are not the same' : '';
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
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
          <Txt bold size={28} style={{ marginBottom: 20 }}>Create a company</Txt>
          <Input label="Company name" required value={form.company_name} onChangeText={set('company_name')} />
          <Input label="GSTIN" value={form.gstin} onChangeText={setGstin} autoCapitalize="characters" autoCorrect={false} maxLength={15} />
          <Select label="State" required options={STATE_OPTIONS} value={form.state_code} onChange={set('state_code')} />
          <Input label="Your name" required value={form.name} onChangeText={set('name')} autoComplete="name" />
          <Input label="Email" required value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
          <Input label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" maxLength={15} />
          <Input label="Password" required value={form.password} onChangeText={set('password')} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          <Input label="Repeat the password" required value={form.password_confirmation} onChangeText={set('password_confirmation')} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          {error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{error}</Txt> : null}
          <Button title="Create company" onPress={submit} loading={busy} />
          <Button title="Back to sign in" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))} style={{ marginTop: 12 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
