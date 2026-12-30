import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import { Button, Card, IconButton, Input, KeyValue, NumberInput, Row, Select, Toggle, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { Item } from '@/types';
import { AddInline } from './FormSheet';
import { ItemGroupFormSheet } from './ItemGroupFormSheet';
import { useItemGroups, useUnits } from './masters';
import { UnitFormSheet } from './UnitFormSheet';

interface AltUnit { key: string; unit: string; factor: string; price: string; buy: boolean; sell: boolean }

const text = (n: number | null | undefined) => (n == null ? '' : String(Number(n)));
let nextKey = 1;
const altKey = () => `new-${nextKey++}`;

const initial = (item?: Item) => ({
  name: item?.name ?? '', sku: item?.sku ?? '', hsn_code: item?.hsn_code ?? '', unit: item?.unit ?? '', item_group_id: item?.item_group_id ?? '',
  igst: item ? text(item.igst) : '18', mrp: text(item?.mrp), purchase_price: text(item?.purchase_price), selling_price: text(item?.selling_price),
  reorder_level: text(item?.reorder_level ?? 0), is_batch_tracked: item?.is_batch_tracked ?? false, is_active: item?.is_active ?? true,
  alts: (item?.alternate_units ?? []).map((u): AltUnit => ({
    key: u.id, unit: u.unit, factor: text(u.conversion_factor), price: text(u.selling_price), buy: u.is_default_purchase, sell: u.is_default_sale,
  })),
});

/** SGST and CGST are each half of IGST, to two decimals. */
export const halfRate = (igst: number) => Number((igst / 2).toFixed(2));

export function useItemForm(item: Item | undefined, onSaved: () => void): { fields: ReactNode; submit: () => void; saving: boolean } {
  const colors = useColors();
  const [form, setForm] = useState(() => initial(item));
  const [tried, setTried] = useState(false);
  const { data: units = [] } = useUnits();
  const { data: groups = [] } = useItemGroups();
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const setAlt = (key: string, patch: Partial<AltUnit>) => setForm((f) => ({
    ...f,
    alts: f.alts.map((a) => (a.key === key ? { ...a, ...patch }
      // Only one unit can be the default for buying, and one for selling
      : { ...a, buy: patch.buy ? false : a.buy, sell: patch.sell ? false : a.sell })),
  }));

  const unitOptions = [
    ...units.map((u) => ({ value: u.value, label: u.label, subtitle: u.value })),
    // Units that were made inactive after the item started using them
    ...[...new Set([item?.unit, ...(item?.alternate_units ?? []).map((a) => a.unit)])]
      .filter((v): v is string => !!v && !units.some((u) => u.value === v)).map((v) => ({ value: v, label: `${v} (inactive)` })),
  ];
  const igst = toNumber(form.igst);
  const half = halfRate(igst);
  const errors = {
    name: form.name.trim() ? undefined : 'Name is required',
    unit: form.unit ? undefined : 'Unit is required',
    alts: form.alts.some((a) => !a.unit || toNumber(a.factor) < 0.0001) ? 'Choose a unit and a conversion above 0 for each alternate unit' : undefined,
  };
  const shown: Partial<typeof errors> = tried ? errors : {};
  const price = (value: string) => (value.trim() ? toNumber(value) : null);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: form.name.trim(), sku: form.sku.trim() || null, hsn_code: form.hsn_code.trim() || null, item_group_id: form.item_group_id || null,
        // The API refuses an inactive unit, even one the item already has
        ...(item?.unit === form.unit ? {} : { unit: form.unit }),
        igst, sgst: half, cgst: half,
        mrp: price(form.mrp), purchase_price: price(form.purchase_price), selling_price: price(form.selling_price),
        reorder_level: Math.round(toNumber(form.reorder_level)), is_batch_tracked: form.is_batch_tracked,
        alternate_units: form.alts.filter((a) => a.unit !== form.unit).map((a) => ({
          unit: a.unit, conversion_factor: toNumber(a.factor), selling_price: price(a.price), is_default_purchase: a.buy, is_default_sale: a.sell,
        })),
        ...(item ? { is_active: form.is_active } : {}),
      } as Partial<Item>;
      await (item ? itemsApi.update(item.id, body) : itemsApi.create(body));
    },
    onSuccess: () => { toast.success(item ? 'Item updated' : 'Item created'); onSaved(); },
  });
  const submit = () => {
    setTried(true);
    if (!Object.values(errors).some(Boolean)) mutation.mutate();
  };

  const fields = (
    <>
      {mutation.error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{errorMessage(mutation.error)}</Txt> : null}
      <Input label="Name" required value={form.name} onChangeText={(name) => set({ name })} error={shown.name} maxLength={255} />
      <Select label="Base unit" required value={form.unit} onChange={(unit) => set({ unit })} options={unitOptions} error={shown.unit} placeholder="Unit stock is counted in"
        renderFooter={(close) => (
          <AddInline title="Add unit" permission="inventory.create">
            {(done) => <UnitFormSheet onClose={done} onSaved={(u) => { set({ unit: u.value }); close(); }} />}
          </AddInline>
        )} />
      <Select label="Item group" value={form.item_group_id} onChange={(item_group_id) => set({ item_group_id })} allowClear placeholder="No group"
        options={groups.filter((g) => g.is_active || g.id === item?.item_group_id).map((g) => ({ value: g.id, label: g.name }))}
        renderFooter={(close) => (
          <AddInline title="Add item group" permission="inventory.create">
            {(done) => <ItemGroupFormSheet groups={groups} onClose={done} onSaved={(g) => { set({ item_group_id: g.id }); close(); }} />}
          </AddInline>
        )} />
      <Row style={{ alignItems: 'flex-start' }}>
        <Input label="SKU" value={form.sku} onChangeText={(sku) => set({ sku })} autoCorrect={false} maxLength={100} containerStyle={{ flex: 1 }} />
        <Input label="HSN code" value={form.hsn_code} onChangeText={(hsn_code) => set({ hsn_code })} autoCorrect={false} maxLength={10} containerStyle={{ flex: 1 }} />
      </Row>
      <Row style={{ alignItems: 'flex-start' }}>
        <NumberInput label="Purchase price (₹)" value={form.purchase_price} onChangeText={(purchase_price) => set({ purchase_price })} containerStyle={{ flex: 1 }} />
        <NumberInput label="Selling price (₹)" value={form.selling_price} onChangeText={(selling_price) => set({ selling_price })} containerStyle={{ flex: 1 }} />
      </Row>
      <Row style={{ alignItems: 'flex-start' }}>
        <NumberInput label="MRP (₹)" value={form.mrp} onChangeText={(mrp) => set({ mrp })} containerStyle={{ flex: 1 }} />
        <NumberInput label="GST (IGST) %" required value={form.igst} onChangeText={(v) => set({ igst: v })} containerStyle={{ flex: 1 }} />
      </Row>
      <KeyValue label="Within the state" value={`CGST ${half}% + SGST ${half}%`} />
      <NumberInput label="Reorder level" value={form.reorder_level} onChangeText={(reorder_level) => set({ reorder_level })} keyboardType="number-pad" />
      <Toggle label="Track batches & expiry" value={form.is_batch_tracked} onChange={(is_batch_tracked) => set({ is_batch_tracked })}
        hint={form.is_batch_tracked ? 'After saving, open the item and tap Batches to add them. Choose a batch when you enter stock.' : undefined} />
      {item ? <Toggle label="Active" value={form.is_active} onChange={(is_active) => set({ is_active })} hint="Inactive items are hidden when you make bills" /> : null}

      <Txt bold style={{ marginTop: 12 }}>Alternate units</Txt>
      <Txt muted size={13} style={{ marginBottom: 8 }}>For buying or selling in packs. Prices are always per {form.unit || 'base unit'}.</Txt>
      {form.alts.map((a) => (
        <Card key={a.key}>
          <Row>
            <Txt bold style={{ flex: 1 }}>1 {a.unit || 'unit'} = {a.factor || '?'} {form.unit || 'base'}</Txt>
            <IconButton icon="trash-2" label={`Remove ${a.unit || 'unit'}`} color={colors.danger} onPress={() => set({ alts: form.alts.filter((x) => x.key !== a.key) })} />
          </Row>
          <Select label="Alternate unit" required value={a.unit} onChange={(unit) => setAlt(a.key, { unit })}
            options={unitOptions.filter((u) => u.value !== form.unit && !form.alts.some((x) => x.key !== a.key && x.unit === u.value))} />
          <Row style={{ alignItems: 'flex-start' }}>
            <NumberInput label="Conversion" required value={a.factor} onChangeText={(factor) => setAlt(a.key, { factor })} containerStyle={{ flex: 1 }} />
            {/* Used as the line's rate, which is always per base unit */}
            <NumberInput label={`Selling price per ${form.unit || 'base unit'} (₹)`} value={a.price} onChangeText={(v) => setAlt(a.key, { price: v })} placeholder="Optional" containerStyle={{ flex: 1 }} />
          </Row>
          <Toggle label="Default for buying" value={a.buy} onChange={(buy) => setAlt(a.key, { buy })} />
          <Toggle label="Default for selling" value={a.sell} onChange={(sell) => setAlt(a.key, { sell })} />
        </Card>
      ))}
      {shown.alts ? <Txt size={13} color={colors.danger} style={{ marginBottom: 8 }}>{shown.alts}</Txt> : null}
      <Button title="Add alternate unit" icon="plus" variant="secondary" disabled={!form.unit}
        onPress={() => set({ alts: [...form.alts, { key: altKey(), unit: '', factor: '1', price: '', buy: false, sell: false }] })} />
    </>
  );
  return { fields, submit, saving: mutation.isPending };
}
