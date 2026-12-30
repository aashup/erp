import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Input, KeyValue, Segmented, Select, Sheet, Toggle, Txt } from '@/components/ui';
import api, { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { AccountingGroup } from '@/types';
import { TYPES } from './logic';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

export const NATURE = [{ value: 'dr' as const, label: msg('Debit (Dr)') }, { value: 'cr' as const, label: msg('Credit (Cr)') }];

/** Create a group, or edit `group`. Code, type and parent are fixed once created, as on the web. */
export function GroupSheet({ group, groups, onClose }: { group: AccountingGroup | null; groups: AccountingGroup[]; onClose: () => void }) {
  const tr = useT();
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
    onSuccess: () => { queryClient.invalidateQueries(); toast.success(group ? tr('Group updated') : tr('Group created')); onClose(); },
  });

  return (
    <Sheet visible title={group ? tr('Edit group') : tr('New group')} onClose={onClose} footer={(
      <>
        {save.isError ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title={tr('Save group')} loading={save.isPending} disabled={!name.trim() || (!group && !code.trim())} onPress={() => save.mutate()} />
      </>
    )}>
      {group ? (
        <Card>
          <KeyValue label={tr('Code')} value={group.code} />
          <KeyValue label={tr('Type')} value={tr(TYPES.find((t) => t.type === group.type)?.label ?? '')} />
          <KeyValue label={tr('Parent group')} value={groups.find((g) => g.id === group.parent_id)?.name ?? tr('None')} />
        </Card>
      ) : null}
      <Input label={tr('Name')} required value={name} onChangeText={setName} maxLength={255} editable={!group?.is_system} placeholder={tr('e.g. Bank Accounts')} />
      {group?.is_system ? <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('System groups cannot be renamed or made inactive.')}</Txt> : null}
      {group ? null : (
        <>
          <Input label={tr('Code')} required value={code} onChangeText={setCode} maxLength={20} autoCapitalize="characters" autoCorrect={false} />
          <Select label={tr('Type')} required value={type} onChange={(v) => { setType(v); setParentId(''); }} options={TYPES.map((t) => ({ value: t.type, label: tr(t.label) }))} />
          <Select label={tr('Parent group')} value={parentId} allowClear onChange={setParentId} placeholder={tr('None (top level)')}
            options={groups.filter((g) => g.type === type).map((g) => ({ value: g.id, label: g.name }))} />
        </>
      )}
      <Txt size={13} bold style={{ marginBottom: 4 }}>{tr('Nature')}</Txt>
      <Segmented options={NATURE} value={nature} onChange={setNature} />
      {group && !group.is_system ? <Toggle label={tr('Active')} value={active} onChange={setActive} /> : null}
    </Sheet>
  );
}
