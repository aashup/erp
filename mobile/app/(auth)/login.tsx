import { useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Device from 'expo-device';
import { useRouter } from 'expo-router';
import { authApi } from '@/api/auth';
import { Button, Input, KeyboardArea, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/hooks/useT';
import { currentLanguage } from '@/i18n';
import { useLanguageStore } from '@/store/languageStore';

export default function Login() {
  const tr = useT();
  const choose = useLanguageStore((s) => s.choose);
  const colors = useColors();
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) return setError(tr('Enter your email and password'));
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
      <KeyboardArea>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 32 }}>
            <Image source={require('@/assets/logo-tile.png')} accessible={false} style={{ width: 44, height: 44 }} />
            <Txt bold size={24}>ERP X</Txt>
          </View>
          <Txt bold size={28}>{tr('Sign in')}</Txt>
          <Txt muted style={{ marginTop: 4, marginBottom: 24 }}>{tr('Use the same account as the web app.')}</Txt>
          <Input label={tr('Email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" />
          <Input label={tr('Password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" onSubmitEditing={submit} returnKeyType="go" />
          {error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{error}</Txt> : null}
          <Button title={tr('Sign in')} onPress={submit} loading={busy} />
          <Button title={tr('Create a company')} variant="secondary" onPress={() => router.push('/register')} style={{ marginTop: 12 }} />
          <Pressable accessibilityRole="button" onPress={() => choose(currentLanguage() === 'hi' ? 'en' : 'hi')} style={{ alignSelf: 'center', padding: 12, marginTop: 12 }}>
            <Txt color={colors.primary}>{currentLanguage() === 'hi' ? 'English' : 'हिंदी'}</Txt>
          </Pressable>
        </ScrollView>
      </KeyboardArea>
    </SafeAreaView>
  );
}
