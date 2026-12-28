import { useQuery } from '@tanstack/react-query';
import { companySettingsApi, invoiceTemplatesApi } from '@/api/settings';
import { ChoiceCard } from '@/components/settings/ChoiceCard';
import { ErrorText, useSave } from '@/components/settings/form';
import { Card, Screen } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';

const PAPER = [
  { value: '2inch', title: '2 inch (58mm)', detail: 'Standard receipt paper' },
  { value: '3inch', title: '3 inch (80mm)', detail: 'Wider receipt paper' },
];

export default function InvoiceSettings() {
  const canEdit = usePermissions().hasPermission('branch.edit');
  const templates = useQuery({ queryKey: ['invoice-templates'], queryFn: async () => (await invoiceTemplatesApi.list()).data.data });
  const settings = useQuery({ queryKey: ['company-settings'], queryFn: async () => (await companySettingsApi.get()).data.data });
  const save = useSave(companySettingsApi.update, { keys: ['company-settings'], message: 'Invoice settings saved' });
  // Show the choice at once, while it is being saved
  const current = { ...settings.data, ...(save.isPending ? save.variables : null) } as Record<string, unknown>;
  const template = current.default_invoice_template || 'pharma-distributor';
  const paper = current.thermal_printer_paper_size || '2inch';
  return (
    <Screen title="Invoice settings" loading={templates.isPending || settings.isPending} error={templates.error ?? settings.error}
      onRefresh={() => { templates.refetch(); settings.refetch(); }}>
      <ErrorText error={save.error} />
      <Card title="Default invoice template">
        {templates.data?.map((t) => (
          <ChoiceCard key={t.slug} title={t.name} detail={t.description} selected={template === t.slug} disabled={!canEdit || save.isPending}
            onPress={() => save.mutate({ default_invoice_template: t.slug })} />
        ))}
      </Card>
      <Card title="Thermal printer paper">
        {PAPER.map((p) => (
          <ChoiceCard key={p.value} title={p.title} detail={p.detail} selected={paper === p.value} disabled={!canEdit || save.isPending}
            onPress={() => save.mutate({ thermal_printer_paper_size: p.value })} />
        ))}
      </Card>
    </Screen>
  );
}
