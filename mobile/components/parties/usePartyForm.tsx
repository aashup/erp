import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { partiesApi } from '@/api/parties';
import { FieldShell, Input, NumberInput, Segmented, Select, Toggle, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { Party } from '@/types';
import { STATE_OPTIONS, stateName } from './states';

type PartyType = Party['type'];
const TYPES: { value: PartyType; label: string }[] = [
  { value: 'customer', label: 'Customer' }, { value: 'vendor', label: 'Vendor' }, { value: 'both', label: 'Both' },
];
const TEXT_FIELDS = ['name', 'gstin', 'pan', 'phone', 'email', 'address', 'city', 'pincode', 'contact_person'] as const;

const initial = (party: Party | undefined, type: PartyType) => ({
  type: party?.type ?? type,
  ...(Object.fromEntries(TEXT_FIELDS.map((k) => [k, party?.[k] ?? ''])) as Record<(typeof TEXT_FIELDS)[number], string>),
  state_code: party?.state_code ?? '',
  credit_limit: party?.credit_limit ? String(Number(party.credit_limit)) : '',
  opening_balance: '',
  balance_type: null as 'dr' | 'cr' | null,
  is_active: party?.is_active ?? true,
});

/** Fields and saving for a new or existing party, shared by the pages and PartyFormSheet. */
export function usePartyForm({ party, type = 'customer', types = ['customer', 'vendor', 'both'], onSaved }: {
  party?: Party; type?: PartyType; types?: PartyType[]; onSaved: (party: Party) => void | Promise<void>;
}): { fields: ReactNode; submit: () => void; saving: boolean; reset: () => void } {
  const colors = useColors();
  const [form, setForm] = useState(() => initial(party, type));
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const balanceType = form.balance_type ?? (form.type === 'vendor' ? 'cr' : 'dr');

  const errors = {
    name: form.name.trim() ? undefined : 'Name is required',
    gstin: form.gstin && form.gstin.length !== 15 ? 'GSTIN has 15 characters' : undefined,
    pan: form.pan && form.pan.length !== 10 ? 'PAN has 10 characters' : undefined,
  };
  const shown: Partial<typeof errors> = tried ? errors : {};

  const mutation = useMutation({
    mutationFn: async () => {
      const text = Object.fromEntries(TEXT_FIELDS.map((k) => [k, form[k].trim() || null]));
      const body = {
        ...text, type: form.type, state_code: form.state_code || null,
        state: form.state_code ? stateName(form.state_code) ?? party?.state ?? null : null,
        credit_limit: toNumber(form.credit_limit),
        ...(party ? { is_active: form.is_active }
          : toNumber(form.opening_balance) ? { opening_balance: toNumber(form.opening_balance), balance_type: balanceType } : {}),
      } as Partial<Party>;
      const saved = (await (party ? partiesApi.update(party.id, body) : partiesApi.create(body))).data.data;
      toast.success(party ? 'Party updated' : 'Party created');
      await onSaved(saved);
    },
  });

  const submit = () => {
    setTried(true);
    if (!Object.values(errors).some(Boolean)) mutation.mutate();
  };
  const reset = () => { setForm(initial(party, type)); setTried(false); mutation.reset(); };
  const changeGstin = (raw: string) => {
    const gstin = raw.toUpperCase().trim();
    // A GSTIN is state code + PAN + 3 characters
    set({ gstin, ...(gstin.length === 15 ? { state_code: stateName(gstin.slice(0, 2)) ? gstin.slice(0, 2) : form.state_code, pan: form.pan || gstin.slice(2, 12) } : {}) });
  };

  const fields = (
    <>
      {mutation.error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{errorMessage(mutation.error)}</Txt> : null}
      <Segmented options={TYPES.filter((t) => types.includes(t.value))} value={form.type} onChange={(v) => set({ type: v })} />
      <Input label="Name" required value={form.name} onChangeText={(name) => set({ name })} error={shown.name} maxLength={255} />
      <Input label="Phone" value={form.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" maxLength={15} />
      <Input label="GSTIN" value={form.gstin} onChangeText={changeGstin} error={shown.gstin} autoCapitalize="characters" autoCorrect={false} maxLength={15} />
      <Input label="PAN" value={form.pan} onChangeText={(v) => set({ pan: v.toUpperCase().trim() })} error={shown.pan} autoCapitalize="characters" autoCorrect={false} maxLength={10} />
      <Select label="State" value={form.state_code} onChange={(state_code) => set({ state_code })} options={STATE_OPTIONS} allowClear placeholder="Select state" />
      <Input label="Address" value={form.address} onChangeText={(address) => set({ address })} multiline />
      <Input label="City" value={form.city} onChangeText={(city) => set({ city })} maxLength={100} />
      <Input label="Pincode" value={form.pincode} onChangeText={(pincode) => set({ pincode })} keyboardType="number-pad" maxLength={6} />
      <Input label="Email" value={form.email} onChangeText={(email) => set({ email })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      <Input label="Contact person" value={form.contact_person} onChangeText={(contact_person) => set({ contact_person })} />
      <NumberInput label="Credit limit (₹)" value={form.credit_limit} onChangeText={(credit_limit) => set({ credit_limit })} />
      {party ? <Toggle label="Active" value={form.is_active} onChange={(is_active) => set({ is_active })} hint="Inactive parties are hidden when you make bills" /> : (
        <>
          <NumberInput label="Opening balance (₹)" value={form.opening_balance} onChangeText={(opening_balance) => set({ opening_balance })} />
          {toNumber(form.opening_balance) ? (
            <FieldShell label="Opening balance is">
              <Segmented options={[{ value: 'dr', label: 'They owe us (Dr)' }, { value: 'cr', label: 'We owe them (Cr)' }]} value={balanceType} onChange={(v) => set({ balance_type: v })} />
            </FieldShell>
          ) : null}
        </>
      )}
    </>
  );
  return { fields, submit, saving: mutation.isPending, reset };
}
