import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Input, KeyValue, Segmented, Select, Sheet, Toggle, Txt } from '@/components/ui';
import api, { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { AccountingGroup } from '@/types';
import { TYPES } from './logic';

export const NATURE = [{ value: 'dr' as const, label: 'Debit (Dr)' }, { value: 'cr' as const, label: 'Credit (Cr)' }];

/** Create a group, or edit `group`. Code, type and parent are fixed once created, as on the web. */
export function GroupSheet({ group, groups, onClose }: { group: AccountingGroup | null; groups: AccountingGroup[]; onClose: () => void }) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [name, setName] = useState(group?.name ?? '');
  const [code, setCode] = useState('');
  const [type, setType] = useState<string>('asset');
  const [parentId, setParentId] = useState('');
  const [nature, setNature] = useState<'dr' | 'cr'>(group?.balance_type ?? 'dr');
  const [active, setActive] = useState(group?.is_active ?? true);

  const save = useMutation({
    mutationFn: async () => {
      if (group) await api.put(`/accounting-groups/${group.id}`, { name: name.trim(), balance_type: nature, is_active: active }, { silent: true });
      else await api.post('/accounting-groups', { name: name.trim(), code: code.trim(), type, parent_id: parentId || null, balance_type: nature }, { silent: true });
    },
    onSuccess: () => { queryClient.invalidateQueries(); toast.success(group ? 'Group updated' : 'Group created'); onClose(); },
  });

  return (
    <Sheet visible title={group ? 'Edit group' : 'New group'} onClose={onClose} footer={(
      <>
        {save.isError ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title="Save group" loading={save.isPending} disabled={!name.trim() || (!group && !code.trim())} onPress={() => save.mutate()} />
      </>
    )}>
      {group ? (
        <Card>
          <KeyValue label="Code" value={group.code} />
          <KeyValue label="Type" value={TYPES.find((t) => t.type === group.type)?.label} />
          <KeyValue label="Parent group" value={groups.find((g) => g.id === group.parent_id)?.name ?? 'None'} />
        </Card>
      ) : null}
      <Input label="Name" required value={name} onChangeText={setName} maxLength={255} editable={!group?.is_system} placeholder="e.g. Bank Accounts" />
      {group?.is_system ? <Txt muted size={13} style={{ marginBottom: 12 }}>System groups cannot be renamed or made inactive.</Txt> : null}
      {group ? null : (
        <>
          <Input label="Code" required value={code} onChangeText={setCode} maxLength={20} autoCapitalize="characters" autoCorrect={false} />
          <Select label="Type" required value={type} onChange={(v) => { setType(v); setParentId(''); }} options={TYPES.map((t) => ({ value: t.type, label: t.label }))} />
          <Select label="Parent group" value={parentId} allowClear onChange={setParentId} placeholder="None (top level)"
            options={groups.filter((g) => g.type === type).map((g) => ({ value: g.id, label: g.name }))} />
        </>
      )}
      <Txt size={13} bold style={{ marginBottom: 4 }}>Nature</Txt>
      <Segmented options={NATURE} value={nature} onChange={setNature} />
      {group && !group.is_system ? <Toggle label="Active" value={active} onChange={setActive} /> : null}
    </Sheet>
  );
}
