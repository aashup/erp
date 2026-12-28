import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Device from 'expo-device';
import { useRouter } from 'expo-router';
import { authApi } from '@/api/auth';
import { Button, Input, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { colors } from '@/lib/theme';
import { useAuthStore } from '@/store/authStore';

export default function Login() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) return setError('Enter your email and password');
    setBusy(true);
    setError('');
    try {
      const { user, permissions, token } = (await authApi.login({
        email: email.trim(), password, device_name: Device.modelName ?? 'Mobile app',
      })).data.data;
      await setAuth({ ...user, permissions }, token); // the root layout then shows the app
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }} keyboardShouldPersistTaps="handled">
          <Txt bold size={28}>Sign in</Txt>
          <Txt muted style={{ marginTop: 4, marginBottom: 24 }}>Use the same account as the web app.</Txt>
          <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" />
          <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" onSubmitEditing={submit} returnKeyType="go" />
          {error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{error}</Txt> : null}
          <Button title="Sign in" onPress={submit} loading={busy} />
          <Button title="Create a company" variant="secondary" onPress={() => router.push('/register')} style={{ marginTop: 12 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
