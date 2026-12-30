import { useState } from 'react';
import { Image } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { companySettingsApi } from '@/api/settings';
import { ErrorText, blankToNull, pickImage, useForm, useSave } from '@/components/settings/form';
import { stateOptions, stateName } from '@/components/settings/states';
import { Button, CanAccess, Card, Input, KeyValue, Screen, Select, Sheet, Txt, confirm } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import api from '@/lib/axios';
import { useAuthStore } from '@/store/authStore';
import type { ApiResponse, Company } from '@/types';
import { useT } from '@/hooks/useT';
import { msg, trOptions } from '@/i18n';

const MODELS = [{ value: 'gpt-4o', label: msg('gpt-4o (recommended)') }, { value: 'gpt-4-vision-preview', label: 'gpt-4-vision-preview' }];

export default function CompanySettingsPage() {
  const tr = useT();
  const user = useAuthStore((s) => s.user);
  const id = user?.company_id;
  const canSeeAccounts = usePermissions().hasPermission('accounting.view');
  const [editing, setEditing] = useState<'company' | 'ocr' | null>(null);
  const company = useQuery({ queryKey: ['company', id], enabled: !!id, queryFn: async () => (await api.get<ApiResponse<Company>>(`/companies/${id}`)).data.data });
  const settings = useQuery({ queryKey: ['company-settings'], queryFn: async () => (await companySettingsApi.get()).data.data });
  const logo = useSave(async () => {
    const data = await pickImage('logo');
    return data ? (await api.post<ApiResponse<Company>>(`/companies/${id}/logo`, data)).data.data : null;
  }, { keys: ['company'], onDone: (c) => { if (c) keepCompany(c); } });
  const loadGroups = useSave(() => api.post('/accounting-groups/load-defaults', { preset: 'tally' }), { keys: ['company-settings', 'accounting-groups', 'ledgers'], message: tr('Default account groups loaded') });
  const c = company.data;
  const s = settings.data;

  return (
    <Screen title={tr('Company')} loading={company.isPending} error={company.error} onRefresh={() => { company.refetch(); settings.refetch(); }}>
      <Card title={tr('Company details')}>
        {c?.logo_url ? <Image accessibilityLabel={tr('Company logo')} source={{ uri: c.logo_url }} resizeMode="contain" style={{ width: 160, height: 64, marginBottom: 8 }} /> : null}
        <KeyValue label={tr('Name')} value={c?.name} />
        <KeyValue label={tr('GSTIN')} value={c?.gstin} />
        <KeyValue label={tr('PAN')} value={c?.pan} />
        <KeyValue label={tr('Address')} value={[c?.address, c?.city, c?.pincode].filter(Boolean).join(', ') || null} />
        <KeyValue label={tr('State')} value={c?.state_code ? `${tr(stateName(c.state_code) || c.state || '')} (${c.state_code})` : c?.state} />
        <KeyValue label={tr('Phone')} value={c?.phone} />
        <KeyValue label={tr('Email')} value={c?.email} />
        <CanAccess permission="branch.edit">
          <Button small title={tr('Edit details')} icon="edit-2" style={{ marginTop: 10 }} onPress={() => setEditing('company')} />
          <Button small title={c?.logo_url ? tr('Change logo') : tr('Add logo')} icon="image" variant="secondary" style={{ marginTop: 8 }} loading={logo.isPending} onPress={() => logo.mutate()} />
          <ErrorText error={logo.error} />
        </CanAccess>
      </Card>

      {canSeeAccounts && s ? (
        <Card title={tr('Default account groups')}>
          {s.default_groups_loaded ? <Txt muted>{tr('The standard account groups are loaded.')}</Txt> : <>
            <Txt muted>{tr('Load the standard account groups and ledgers. This can be done once.')}</Txt>
            <CanAccess permission="accounting.create">
              <Button small title={tr('Load default groups')} style={{ marginTop: 10 }} loading={loadGroups.isPending}
                onPress={() => confirm(tr('Load default account groups?'), tr('This cannot be undone.'), tr('Load'), () => loadGroups.mutate())} />
            </CanAccess>
          </>}
        </Card>
      ) : null}

      {s ? (
        <Card title={tr('Scanning purchase bills')}>
          <Txt muted size={13} style={{ marginBottom: 6 }}>{tr('An OpenAI key lets the app read purchase bills from photos.')}</Txt>
          <KeyValue label={tr('API key')} value={(s.ocr_api_key as string) || tr('Not set')} />
          <KeyValue label={tr('Model')} value={s.ocr_model as string} />
          <CanAccess permission="branch.edit"><Button small title={tr('Change')} variant="secondary" style={{ marginTop: 10 }} onPress={() => setEditing('ocr')} /></CanAccess>
        </Card>
      ) : null}

      {editing === 'company' && c ? <CompanySheet company={c} onClose={() => setEditing(null)} /> : null}
      {editing === 'ocr' && s ? <OcrSheet apiKey={(s.ocr_api_key as string) ?? ''} model={(s.ocr_model as string) || 'gpt-4o'} onClose={() => setEditing(null)} /> : null}
    </Screen>
  );
}

/** The signed-in user carries the company: its state decides CGST/SGST or IGST on invoices. */
function keepCompany(company: Company) {
  const { user, updateUser } = useAuthStore.getState();
  if (user) updateUser({ ...user, company });
}

function CompanySheet({ company, onClose }: { company: Company; onClose: () => void }) {
  const tr = useT();
  const { form, set } = useForm({
    name: company.name, gstin: company.gstin ?? '', pan: company.pan ?? '', address: company.address ?? '', city: company.city ?? '',
    state_code: company.state_code ?? '', pincode: company.pincode ?? '', phone: company.phone ?? '', email: company.email ?? '',
  });
  const save = useSave(async () => {
    const state = form.state_code === (company.state_code ?? '') ? company.state ?? '' : stateName(form.state_code);
    return (await api.put<ApiResponse<Company>>(`/companies/${company.id}`, blankToNull({ ...form, state }))).data.data;
  }, { keys: ['company'], message: tr('Company saved'), onDone: (c) => { keepCompany(c); onClose(); } });
  return (
    <Sheet visible title={tr('Edit company')} onClose={onClose} footer={<Button title={tr('Save')} loading={save.isPending} disabled={!form.name.trim()} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <Input label={tr('Name')} required value={form.name} onChangeText={set('name')} />
      <Input label={tr('GSTIN')} value={form.gstin} onChangeText={(v) => set('gstin')(v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
      <Input label={tr('PAN')} value={form.pan} onChangeText={(v) => set('pan')(v.toUpperCase())} autoCapitalize="characters" maxLength={10} />
      <Select label={tr('State')} options={stateOptions()} value={form.state_code} onChange={set('state_code')} />
      <Input label={tr('Address')} value={form.address} onChangeText={set('address')} multiline />
      <Input label={tr('City')} value={form.city} onChangeText={set('city')} />
      <Input label={tr('Pincode')} value={form.pincode} onChangeText={set('pincode')} keyboardType="number-pad" />
      <Input label={tr('Phone')} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Input label={tr('Email')} value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
    </Sheet>
  );
}

function OcrSheet({ apiKey, model: saved, onClose }: { apiKey: string; model: string; onClose: () => void }) {
  const tr = useT();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(saved);
  // The server only ever sends a masked key, so a new one is sent only when typed
  const save = useSave(() => companySettingsApi.update({ ocr_provider: 'openai', ocr_model: model, ...(key.trim() && { ocr_api_key: key.trim() }) }),
    { keys: ['company-settings'], message: tr('Scanning settings saved'), onDone: onClose });
  return (
    <Sheet visible title={tr('Scanning purchase bills')} onClose={onClose} footer={<Button title={tr('Save')} loading={save.isPending} disabled={!key.trim() && !apiKey} onPress={() => save.mutate()} />}>
      <ErrorText error={save.error} />
      <Input label={tr('OpenAI API key')} value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder={apiKey ? tr('Saved: {apiKey}', { apiKey }) : "sk-…"} />
      <Select label={tr('Model')} options={trOptions(MODELS)} value={model} onChange={setModel} />
    </Sheet>
  );
}
