import { useState } from 'react';
import { useRouter } from 'expo-router';
import { usersApi } from '@/api/users';
import { ROLE_OPTIONS, useBranches } from '@/components/settings/UserForm';
import { Badge, Button, Card, ListScreen, Row, Segmented, Select, Txt } from '@/components/ui';
import { useAuthStore } from '@/store/authStore';
import type { User } from '@/types';
import { View } from 'react-native';

export default function Users() {
  const router = useRouter();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin'); // only an admin may create users
  const [role, setRole] = useState('');
  const [branch, setBranch] = useState('');
  const [active, setActive] = useState<'' | 'true' | 'false'>('');
  const { data: branches = [] } = useBranches();
  return (
    <ListScreen<User> title="Users" queryKey="users" fetch={usersApi.list} searchPlaceholder="Search name or email" emptyText="No users found"
      params={{ ...(role && { role }), ...(branch && { branch_id: branch }), ...(active && { is_active: active }) }}
      header={<>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><Select placeholder="All roles" options={ROLE_OPTIONS} value={role} onChange={setRole} allowClear /></View>
          <View style={{ flex: 1 }}><Select placeholder="All branches" options={branches.map((b) => ({ value: b.id, label: b.name }))} value={branch} onChange={setBranch} allowClear /></View>
        </Row>
        <Segmented value={active} onChange={setActive} options={[{ value: '', label: 'All' }, { value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]} />
        {isAdmin ? <Button title="Add user" icon="plus" style={{ marginBottom: 12 }} onPress={() => router.push('/users/new')} /> : null}
      </>}
      renderItem={(u) => (
        <Card onPress={() => router.push(`/users/${u.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{u.name}</Txt>{u.is_active ? null : <Badge label="Inactive" tone="warning" />}<Badge label={u.role} tone="primary" /></Row>
          <Txt muted size={13}>{[u.email, u.branch?.name].filter(Boolean).join(' · ')}</Txt>
        </Card>
      )} />
  );
}
