import { Image, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { ErrorText, blankToNull, pickImage, useForm, useSave } from '@/components/settings/form';
import { Button, Card, Input, KeyValue, Screen, Txt, confirm } from '@/components/ui';
import { useSync } from '@/hooks/useSync';
import api from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useAuthStore } from '@/store/authStore';
import type { ApiResponse, User } from '@/types';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

/** The API's answer has no permissions, so the ones held are kept. */
function keepUser(data: User) {
  const { user, updateUser } = useAuthStore.getState();
  if (user) updateUser({ ...user, ...data });
}
const NO_PASSWORDS = { current_password: '', password: '', password_confirmation: '' };

export default function Profile() {
  const tr = useT();
  const colors = useColors();
  const { user, logout } = useAuthStore();
  const queryClient = useQueryClient();
  const { pending, rejected } = useSync();
  const details = useForm({ name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '' });
  const passwords = useForm(NO_PASSWORDS);
  const save = useSave(async () => (await api.put<ApiResponse<User>>('/auth/profile', blankToNull(details.form))).data.data, { keys: ['users'], message: tr('Profile saved'), onDone: keepUser });
  const avatar = useSave(async () => {
    const data = await pickImage('avatar', [1, 1]);
    return data ? (await api.post<ApiResponse<User>>('/auth/profile/avatar', data)).data.data : null;
  }, { keys: ['users'], onDone: (u) => { if (u) keepUser(u); } });
  const changePassword = useSave(() => {
    if (passwords.form.password !== passwords.form.password_confirmation) return Promise.reject(new Error(tr('The two new passwords are not the same')));
    return api.put('/auth/password', passwords.form);
  }, { keys: [], message: tr('Password changed'), onDone: () => passwords.setForm(NO_PASSWORDS) });
  const signOutAll = useSave(() => api.post('/logout-all'), { keys: [], onDone: async () => { await logout(); queryClient.clear(); } });
  if (!user) return null;

  const unsent = pending + rejected;
  const mismatch = passwords.form.password_confirmation && passwords.form.password !== passwords.form.password_confirmation;
  return (
    <Screen title={tr('Profile')}>
      <View style={{ alignItems: 'center', marginBottom: 16 }}>
        {user.profile_image_url
          ? <Image accessibilityLabel={tr('Profile photo')} source={{ uri: user.profile_image_url }} style={{ width: 88, height: 88, borderRadius: 44 }} />
          : <View style={{ width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight }}><Txt bold size={34} color={colors.primary}>{user.name[0]?.toUpperCase()}</Txt></View>}
        <Button small variant="secondary" icon="camera" title={user.profile_image_url ? tr('Change photo') : tr('Add photo')} style={{ marginTop: 10 }} loading={avatar.isPending} onPress={() => avatar.mutate()} />
        <ErrorText error={avatar.error} />
      </View>
      <Card title={tr('Your details')}>
        <Input label={tr('Name')} required value={details.form.name} onChangeText={details.set('name')} />
        <Input label={tr('Email')} required value={details.form.email} onChangeText={details.set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
        <Input label={tr('Phone')} value={details.form.phone} onChangeText={details.set('phone')} keyboardType="phone-pad" />
        <ErrorText error={save.error} />
        <Button title={tr('Save details')} loading={save.isPending} disabled={!details.form.name.trim() || !details.form.email.trim()} onPress={() => save.mutate()} />
        <View style={{ marginTop: 12 }}>
          <KeyValue label={tr('Role')} value={tr(user.role)} /><KeyValue label={tr('Company')} value={user.company?.name} /><KeyValue label={tr('Branch')} value={user.branch?.name} />
        </View>
      </Card>
      <Card title={tr('Change password')}>
        <Input label={tr('Current password')} value={passwords.form.current_password} onChangeText={passwords.set('current_password')} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
        <Input label={tr('New password')} value={passwords.form.password} onChangeText={passwords.set('password')} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
        <Input label={tr('Repeat new password')} value={passwords.form.password_confirmation} onChangeText={passwords.set('password_confirmation')} secureTextEntry autoCapitalize="none" autoComplete="new-password"
          error={mismatch ? tr('The two new passwords are not the same') : undefined} />
        <ErrorText error={changePassword.error} />
        <Button title={tr('Change password')} loading={changePassword.isPending} disabled={!passwords.form.current_password || passwords.form.password.length < 8 || !passwords.form.password_confirmation || !!mismatch} onPress={() => changePassword.mutate()} />
      </Card>
      <Button title={tr('Sign out on all devices')} variant="danger" icon="log-out" loading={signOutAll.isPending}
        onPress={() => confirm(tr('Sign out on all devices?'), tr('You will have to sign in again everywhere, also here.{unsent}', { unsent: unsent ? ` ${tr(unsent === 1 ? msg('{count} document has not reached the server yet.') : msg('{count} documents have not reached the server yet.'), { count: unsent })}` : '' }), tr('Sign out'), () => signOutAll.mutate())} />
    </Screen>
  );
}
