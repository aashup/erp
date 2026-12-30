import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rolesApi } from '@/api/roles';
import { Button, Card, Input, Loading, Message, Row, Screen, Toggle, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import type { Role } from '@/types';
import { ErrorText, useSave, useLeave } from './form';
import { useT } from '@/hooks/useT';

/** The API refuses to delete these, and the web keeps their names fixed. */
export const SYSTEM_ROLES = ['admin', 'manager', 'accountant', 'salesman'];
const title = (s: string) => s[0].toUpperCase() + s.slice(1);

export function RoleForm({ role }: { role?: Role }) {
  const tr = useT();
  const leave = useLeave('/groups');
  const system = !!role && SYSTEM_ROLES.includes(role.name);
  const [name, setName] = useState(role?.name ?? '');
  const [chosen, setChosen] = useState(() => new Set(role?.permissions?.map((p) => p.uuid)));
  const groups = useQuery({ queryKey: ['permissions'], queryFn: async () => {
    // PHP sends a filtered list as an object with number keys
    const modules = (await rolesApi.permissions()).data.data;
    return Object.fromEntries(Object.entries(modules).map(([module, list]) => [module, Object.values(list)]));
  } });
  const all = Object.values(groups.data ?? {}).flat();
  const change = (ids: string[], on: boolean) => setChosen((old) => {
    const next = new Set(old);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    return next;
  });
  const save = useSave(() => {
    const permissions = [...chosen];
    return role ? rolesApi.update(role.uuid, system ? { permissions } : { name: name.trim(), permissions }) : rolesApi.create({ name: name.trim(), permissions });
  }, { keys: ['roles'], message: tr('Group saved'), onDone: leave });

  return (
    <Screen title={role ? tr('Edit group') : tr('New group')}
      footer={<Button title={tr('Save')} loading={save.isPending} disabled={!name.trim() || !chosen.size || !groups.data} onPress={() => save.mutate()} />}>
      <Input label={tr('Group name')} required value={name} onChangeText={setName} editable={!system} autoCapitalize="none" />
      <ErrorText error={save.error} />
      {groups.isPending ? <Loading /> : groups.isError
        ? <Message title={tr('Could not load permissions')} detail={errorMessage(groups.error)} action={tr('Try again')} onAction={() => groups.refetch()} />
        : <>
          <Row style={{ marginBottom: 10 }}>
            <Button small variant="secondary" title={tr('Select all')} style={{ flex: 1 }} onPress={() => change(all.map((p) => p.uuid), true)} />
            <Button small variant="secondary" title={tr('Clear all')} style={{ flex: 1 }} onPress={() => setChosen(new Set())} />
          </Row>
          {Object.entries(groups.data).map(([module, permissions]) => (
            <Card key={module}>
              <Row><Txt bold>{tr(title(module))}</Txt><Txt muted size={13}>{tr('{count} of {count2}', { count: permissions.filter((p) => chosen.has(p.uuid)).length, count2: permissions.length })}</Txt></Row>
              {permissions.map((p) => (
                <Toggle key={p.uuid} label={tr(`${title(p.name.split('.').slice(1).join(' ') || p.name)}##permission`)} value={chosen.has(p.uuid)} onChange={(on) => change([p.uuid], on)} />
              ))}
            </Card>
          ))}
        </>}
    </Screen>
  );
}
