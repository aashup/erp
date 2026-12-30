import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, DateField, Input, NumberInput, Screen, Segmented, Select, Toggle, Txt } from '@/components/ui';
import api, { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { ApiResponse, Ledger } from '@/types';
import { NATURE } from './GroupSheet';
import { readAmount } from './logic';
import { useAllGroups } from './queries';
import { useT } from '@/hooks/useT';

export function LedgerForm({ ledger }: { ledger?: Ledger }) {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { data: groups = [] } = useAllGroups();
  const [form, setForm] = useState({
    name: ledger?.name ?? '', alias: ledger?.alias ?? '', group_id: ledger?.group_id ?? '',
    opening_balance: Number(ledger?.opening_balance) ? String(Number(ledger?.opening_balance)) : '', opening_type: ledger?.opening_type ?? 'dr' as const,
    opening_date: ledger?.opening_date?.slice(0, 10) ?? '', // a plain date with no time zone, as the web sends it
    is_bill_wise: ledger?.is_bill_wise ?? false, is_cost_center_applicable: ledger?.is_cost_center_applicable ?? false, allow_manual_entry: ledger?.allow_manual_entry ?? true,
  });
  const [checked, setChecked] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const blankOrZero = !form.opening_balance.trim() || Number(form.opening_balance) === 0;
  const opening = blankOrZero ? 0 : readAmount(form.opening_balance);
  const errors = checked ? {
    name: form.name.trim() ? '' : tr('Name is required'), group: form.group_id ? '' : tr('Group is required'),
    opening: opening === null ? tr('Enter an amount with at most 2 decimals') : '',
  } : { name: '', group: '', opening: '' };

  const save = useMutation({
    mutationFn: () => {
      const data = { ...form, name: form.name.trim(), alias: form.alias.trim() || null, opening_balance: opening, opening_date: form.opening_date || null };
      return ledger ? api.put<ApiResponse<Ledger>>(`/ledgers/${ledger.id}`, data, { silent: true }) : api.post<ApiResponse<Ledger>>('/ledgers', data, { silent: true });
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      toast.success(ledger ? tr('Ledger updated') : tr('Ledger created'));
      router.dismissTo(ledger ? `/accounting/ledgers/${ledger.id}` : '/accounting/ledgers');
    },
  });
  const submit = () => { setChecked(true); if (form.name.trim() && form.group_id && opening !== null) save.mutate(); };

  return (
    <Screen title={ledger ? tr('Edit ledger') : tr('New ledger')} footer={(
      <>
        {save.isError ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title={tr('Save ledger')} loading={save.isPending} onPress={submit} />
      </>
    )}>
      <Input label={tr('Ledger name')} required value={form.name} error={errors.name} maxLength={255} onChangeText={(name) => set({ name })} />
      <Input label={tr('Alias')} value={form.alias} maxLength={255} onChangeText={(alias) => set({ alias })} />
      <Select label={tr('Under group')} required value={form.group_id} error={errors.group} onChange={(group_id) => set({ group_id })}
        options={groups.map((g) => ({ value: g.id, label: g.name, subtitle: g.code }))} />
      <NumberInput label={tr('Opening balance (₹)')} value={form.opening_balance} error={errors.opening} onChangeText={(opening_balance) => set({ opening_balance })} />
      <Segmented options={NATURE} value={form.opening_type} onChange={(opening_type) => set({ opening_type })} />
      <DateField label={tr('Opening date')} value={form.opening_date} allowClear onChange={(opening_date) => set({ opening_date })} />
      <Toggle label={tr('Bill-wise')} value={form.is_bill_wise} onChange={(is_bill_wise) => set({ is_bill_wise })} />
      <Toggle label={tr('Cost centre')} value={form.is_cost_center_applicable} onChange={(is_cost_center_applicable) => set({ is_cost_center_applicable })} />
      <Toggle label={tr('Allow manual entry')} value={form.allow_manual_entry} onChange={(allow_manual_entry) => set({ allow_manual_entry })} />
    </Screen>
  );
}
