import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usersApi, type UserInput } from '@/api/users';
import { Text } from 'react-native';
import { Button, Card, Input, KeyValue, Screen, Select, Toggle, Txt } from '@/components/ui';
import api from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useAuthStore } from '@/store/authStore';
import type { Branch, PaginatedResponse, User } from '@/types';
import { ErrorText, blankToNull, useForm, useSave, useLeave } from './form';
import { useT } from '@/hooks/useT';
import { trOptions } from '@/i18n';

export const ROLE_OPTIONS = ['admin', 'manager', 'accountant', 'salesman'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

export const useBranches = (enabled = true) => useQuery({
  queryKey: ['branches', 'select'], enabled,
  queryFn: async () => (await api.get<PaginatedResponse<Branch>>('/branches', { params: { per_page: '1000' } })).data.data,
});

export function UserForm({ user }: { user?: User }) {
  const tr = useT();
  const colors = useColors();
  const leave = useLeave('/users');
  const { user: me, updateUser } = useAuthStore();
  const isMe = !!user && user.id === me?.id;
  const isAdmin = me?.role === 'admin';
  const [password, setPassword] = useState('');
  const [newLogin, setNewLogin] = useState<{ name: string; email: string; password: string } | null>(null);
  const tooShort = password.length > 0 && password.length < 8;
  const { data: branches = [] } = useBranches();
  const { form, set } = useForm({
    name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '',
    role: user?.role ?? 'salesman', branch_id: user?.branch_id ?? '', is_active: user?.is_active ?? true,
  });
  const save = useSave(() => {
    const data = { ...blankToNull(form), ...(password && { password }) } as UserInput;
    return user ? usersApi.update(user.id, data) : usersApi.create(data);
  }, {
    keys: ['users'], message: tr('User saved'),
    onDone: ({ data }) => {
      if (isMe && me) updateUser({ ...me, ...data.data });
      const { temporary_password: generated } = data as { temporary_password?: string };
      if (generated) setNewLogin({ name: data.data.name, email: data.data.email, password: generated });
      else leave();
    },
  });
  if (newLogin) {
    return (
      <Screen title={tr('User created')} footer={<Button title={tr('I\'ve saved it')} onPress={leave} />}>
        <Txt style={{ marginBottom: 12 }}>{tr('Give these sign-in details to {name}. The password will not be shown again.', { name: newLogin.name })}</Txt>
        <Card>
          <KeyValue label={tr('Email')} value={newLogin.email} />
          <Txt muted size={13} style={{ marginTop: 8 }}>{tr('Temporary password (press and hold to copy)')}</Txt>
          <Text selectable style={{ fontSize: 20, fontWeight: '700', color: colors.text, marginTop: 4 }}>{newLogin.password}</Text>
        </Card>
        <Txt muted size={13}>{tr('They can change it in their profile after signing in.')}</Txt>
      </Screen>
    );
  }
  return (
    <Screen title={user ? tr('Edit user') : tr('New user')}
      footer={<Button title={tr('Save')} loading={save.isPending} disabled={!form.name.trim() || !form.email.trim() || tooShort} onPress={() => save.mutate()} />}>
      <Input label={tr('Name')} required value={form.name} onChangeText={set('name')} />
      <Input label={tr('Email')} required value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      <Input label={tr('Phone')} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      {/* Changing your own role or switching yourself off could lock you out */}
      <Select label={tr('Role')} required disabled={isMe} options={trOptions(ROLE_OPTIONS)} value={form.role} onChange={(v) => set('role')(v as User['role'])} />
      <Select label={tr('Branch')} options={branches.map((b) => ({ value: b.id, label: b.name }))} value={form.branch_id} onChange={set('branch_id')} allowClear />
      {user && !isMe ? <Toggle label={tr('Active')} hint={tr('Inactive users cannot sign in')} value={form.is_active} onChange={set('is_active')} /> : null}
      {/* Your own password is changed in your profile, which asks for the current one */}
      {isAdmin && !isMe ? (
        <Input label={user ? tr('New password') : tr('Password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password"
          placeholder={user ? tr('Leave blank to keep the current one') : tr('Leave blank to generate one')} error={tooShort ? tr('Use at least 8 characters') : undefined} />
      ) : null}
      <ErrorText error={save.error} />
    </Screen>
  );
}
