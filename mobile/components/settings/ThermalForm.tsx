import { useState } from 'react';
import { thermalTemplatesApi } from '@/api/thermalTemplates';
import { Button, FieldShell, Input, Row, Screen, Segmented, Toggle, Txt } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { printHtml } from '@/lib/print';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/store/authStore';
import type { ThermalTemplate } from '@/types';
import { ErrorText, useForm, useSave, useLeave } from './form';
import { MAX_TEMPLATE, paperLabel, previewTemplate, starterTemplate } from './thermal';
import { useT } from '@/hooks/useT';

type Paper = ThermalTemplate['paper_size'];

export function ThermalForm({ template }: { template?: ThermalTemplate }) {
  const tr = useT();
  const leave = useLeave('/settings/thermal-templates');
  const canEdit = usePermissions().hasPermission('branch.edit');
  const company = useAuthStore((s) => s.user?.company);
  const { form, set, setForm } = useForm(() => ({
    name: template?.name ?? '', html_content: template?.html_content ?? starterTemplate('2inch'),
    paper_size: template?.paper_size ?? '2inch' as Paper, is_default: template?.is_default ?? false,
  }));
  const [printing, setPrinting] = useState(false);
  const save = useSave(() => {
    const data = { ...form, name: form.name.trim() };
    return template ? thermalTemplatesApi.update(template.id, data) : thermalTemplatesApi.create(data);
  }, { keys: ['thermal-templates'], message: tr('Template saved'), onDone: leave });

  const choosePaper = (size: Paper) => setForm((f) => ({
    ...f, paper_size: size, html_content: f.html_content === starterTemplate(f.paper_size) ? starterTemplate(size) : f.html_content,
  }));
  const preview = async () => {
    setPrinting(true);
    try { await printHtml(previewTemplate(form.html_content, company), form.paper_size === '3inch' ? 80 : 58); }
    catch { toast.error(tr('Could not open the print preview')); }
    finally { setPrinting(false); }
  };
  const tooLong = form.html_content.length > MAX_TEMPLATE;

  return (
    <Screen title={template ? tr('Thermal template') : tr('New thermal template')} footer={
      <Row>
        <Button title={tr('Preview')} icon="eye" variant="secondary" style={{ flex: 1 }} loading={printing} onPress={preview} />
        {canEdit ? <Button title={tr('Save')} style={{ flex: 1 }} loading={save.isPending} disabled={!form.name.trim() || !form.html_content.trim() || tooLong} onPress={() => save.mutate()} /> : null}
      </Row>}>
      <Input label={tr('Template name')} required value={form.name} onChangeText={set('name')} editable={canEdit} />
      {/* The API leaves two defaults behind if a default template changes size, so the size is fixed once saved */}
      {template ? <Txt muted style={{ marginBottom: 12 }}>{tr('Paper: {paper_size}', { paper_size: paperLabel(template.paper_size) })}</Txt>
        : <FieldShell label={tr('Paper')}><Segmented value={form.paper_size} onChange={choosePaper} options={[{ value: '2inch', label: paperLabel('2inch') }, { value: '3inch', label: paperLabel('3inch') }]} /></FieldShell>}
      {canEdit && !template?.is_default ? <Toggle label={tr('Use as the default for this paper')} value={form.is_default} onChange={set('is_default')} /> : null}
      <ErrorText error={save.error} />
      <Input label={tr('HTML')} value={form.html_content} onChangeText={set('html_content')} editable={canEdit} multiline scrollEnabled={false}
        autoCapitalize="none" autoCorrect={false} spellCheck={false} style={{ fontFamily: 'monospace', fontSize: 12 }}
        error={tooLong ? tr('Too long: {count} of {MAX_TEMPLATE} characters', { count: form.html_content.length, MAX_TEMPLATE }) : undefined} />
      <Txt muted size={13}>{tr('You can use {{company_name}}, {{invoice_number}}, {{invoice_date_formatted}}, {{customer_name}}, {{items_table}}, {{subtotal}}, {{gst_summary}}, {{round_off}}, {{grand_total}}, {{balance_due}} and {{amount_in_words}}. Preview uses a sample bill.')}</Txt>
    </Screen>
  );
}
