import { useState } from 'react';
import { Pressable } from 'react-native';
import { Badge, Button, CanAccess, Card, Input, Loading, Row, Select, Sheet, Toggle, Txt, confirm, type Option } from '@/components/ui';
import { ErrorText, useSave } from '@/components/settings/form';
import { usePermissions } from '@/hooks/usePermissions';
import { useColors } from '@/hooks/useColors';
import { useT } from '@/hooks/useT';

interface MasterRow { id: string; name: string; is_active: boolean }
interface MasterApi { create: (data: any) => Promise<unknown>; update: (id: string, data: any) => Promise<unknown>; delete: (id: string) => Promise<unknown> }

/** A short list of names (departments, designations, salary heads) with add, edit and delete. `choice` adds one picker. */
export function MasterCard<T extends MasterRow>({ title, noun, query, api, queryKey, choice }: {
  title: string; noun: string; query: { data?: T[]; isPending: boolean; error: unknown }; api: MasterApi; queryKey: string;
  choice?: { field: keyof T & string; label: string; options: Option[]; required?: boolean };
}) {
  const tr = useT();
  const colors = useColors();
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const canEdit = usePermissions().hasPermission('payroll.edit');
  return (
    <Card title={title}>
      {query.isPending ? <Loading /> : <ErrorText error={query.error} />}
      {query.data?.length === 0 ? <Txt muted>{tr('None yet')}</Txt> : null}
      {query.data?.map((row) => (
        <Pressable key={row.id} disabled={!canEdit} accessibilityRole={canEdit ? 'button' : undefined} accessibilityLabel={canEdit ? tr('Edit {name}', { name: row.name }) : row.name} onPress={() => setEditing(row)}
          style={{ minHeight: 44, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Row>
            <Txt style={{ flex: 1 }}>{row.name}</Txt>
            {choice ? <Txt muted size={13}>{choice.options.find((o) => o.value === row[choice.field])?.label}</Txt> : null}
            {row.is_active ? null : <Badge label={tr('Inactive')} tone="warning" />}
          </Row>
        </Pressable>
      ))}
      <CanAccess permission="payroll.create"><Button small variant="secondary" icon="plus" title={tr('Add {noun}', { noun })} style={{ marginTop: 10 }} onPress={() => setEditing('new')} /></CanAccess>
      {editing ? <EditSheet row={editing === 'new' ? undefined : editing} {...{ noun, api, queryKey, choice }} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function EditSheet<T extends MasterRow>({ row, noun, api, queryKey, choice, onClose }: {
  row?: T; noun: string; api: MasterApi; queryKey: string; choice?: { field: keyof T & string; label: string; options: Option[]; required?: boolean }; onClose: () => void;
}) {
  const tr = useT();
  const [name, setName] = useState(row?.name ?? '');
  const [chosen, setChosen] = useState(row && choice ? String(row[choice.field] ?? '') : choice?.required ? choice.options[0].value : '');
  const [active, setActive] = useState(row?.is_active ?? true);
  const label = noun[0].toUpperCase() + noun.slice(1);
  const save = useSave(() => {
    const data = { name: name.trim(), ...(choice && { [choice.field]: chosen || null }) };
    return row ? api.update(row.id, { ...data, is_active: active }) : api.create(data);
  }, { keys: [queryKey, 'employees'], message: tr('{value} saved', { value: label }), onDone: onClose });
  const remove = useSave(() => api.delete(row!.id), { keys: [queryKey, 'employees'], message: tr('{value} deleted', { value: label }), onDone: onClose });
  return (
    <Sheet visible title={row ? tr('Edit {noun}', { noun }) : tr('Add {noun}', { noun })} onClose={onClose} footer={
      <Row>
        {row ? <CanAccess permission="payroll.delete"><Button title={tr('Delete')} variant="danger" style={{ flex: 1 }} loading={remove.isPending} disabled={save.isPending}
          onPress={() => confirm(tr('Delete this {noun}?', { noun }), row.name, tr('Delete'), () => remove.mutate())} /></CanAccess> : null}
        <Button title={tr('Save')} style={{ flex: 1 }} loading={save.isPending} disabled={!name.trim() || remove.isPending} onPress={() => save.mutate()} />
      </Row>}>
      <ErrorText error={save.error ?? remove.error} />
      <Input label={tr('{value} name', { value: label })} required value={name} onChangeText={setName} maxLength={100} />
      {choice ? <Select label={choice.label} required={choice.required} allowClear={!choice.required} options={choice.options} value={chosen} onChange={setChosen} /> : null}
      {row ? <Toggle label={tr('Active')} value={active} onChange={setActive} /> : null}
    </Sheet>
  );
}
