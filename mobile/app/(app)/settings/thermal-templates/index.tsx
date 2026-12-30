import { useRouter } from 'expo-router';
import { thermalTemplatesApi } from '@/api/thermalTemplates';
import { useSave } from '@/components/settings/form';
import { paperLabel } from '@/components/settings/thermal';
import { Badge, Button, CanAccess, Card, ListScreen, Row, Txt, confirm } from '@/components/ui';
import type { ThermalTemplate } from '@/types';
import { useT } from '@/hooks/useT';

export default function ThermalTemplates() {
  const tr = useT();
  const router = useRouter();
  const keys = ['thermal-templates'];
  const loadDefaults = useSave(() => thermalTemplatesApi.loadDefaults(), {
    keys, message: ({ data }) => (data.data.created.length ? tr('Default templates added') : tr('Both paper sizes already have a default template')),
  });
  const setDefault = useSave((id: string) => thermalTemplatesApi.setDefault(id), { keys, message: tr('Default template changed') });
  const remove = useSave((id: string) => thermalTemplatesApi.delete(id), { keys, message: tr('Template deleted') });
  const busy = setDefault.isPending || remove.isPending;
  return (
    <ListScreen<ThermalTemplate> title={tr('Thermal templates')} queryKey="thermal-templates" fetch={thermalTemplatesApi.list} searchable={false}
      emptyText={tr('No templates yet. Bills use the built-in layout.')}
      header={<CanAccess permission="branch.edit">
        <Row style={{ marginBottom: 12 }}>
          <Button small title={tr('Load defaults')} variant="secondary" style={{ flex: 1 }} loading={loadDefaults.isPending} onPress={() => loadDefaults.mutate()} />
          <Button small title={tr('New template')} icon="plus" style={{ flex: 1 }} onPress={() => router.push('/settings/thermal-templates/new')} />
        </Row>
      </CanAccess>}
      renderItem={(t) => (
        <Card onPress={() => router.push(`/settings/thermal-templates/${t.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{t.name}</Txt>{t.is_default ? <Badge label={tr('Default')} tone="success" /> : null}</Row>
          <Txt muted size={13}>{paperLabel(t.paper_size)}</Txt>
          <CanAccess permission="branch.edit">
            <Row style={{ marginTop: 10 }}>
              {t.is_default ? null : <Button small title={tr('Set as default')} variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => setDefault.mutate(t.id)} />}
              <Button small title={tr('Delete')} variant="danger" style={{ flex: 1 }} disabled={busy}
                onPress={() => confirm(tr('Delete this template?'), t.name, tr('Delete'), () => remove.mutate(t.id))} />
            </Row>
          </CanAccess>
        </Card>
      )} />
  );
}
