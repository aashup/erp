import { useState } from 'react';
import { stockLedgerApi } from '@/api/inventory';
import { RecentMovements } from '@/components/inventory/movements';
import { AvailableStock, ItemAndBatch, StockError, useStockEntry } from '@/components/inventory/stockEntry';
import { Button, CanAccess, Input, NumberInput, Screen, Select, toNumber } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/hooks/useT';

const EMPTY = { item_id: '', batch_id: '', from: '', to: '', quantity: '', rate: '', narration: '' };

export default function StockTransfer() {
  const tr = useT();
  const [form, setForm] = useState(EMPTY);
  const [tried, setTried] = useState(false);
  const canCreate = usePermissions().hasPermission('inventory.create');
  const { data: godowns = [] } = useGodowns();
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));
  const errors = {
    item: form.item_id ? undefined : tr('Item is required'),
    from: form.from ? undefined : tr('Source godown is required'),
    to: !form.to ? tr('Destination godown is required') : form.to === form.from ? tr('Choose a different godown') : undefined,
    quantity: toNumber(form.quantity) > 0 ? undefined : tr('Enter a quantity above 0'),
    rate: form.rate.trim() ? undefined : tr('Enter a rate, or 0'),
  };
  const shown: Partial<typeof errors> = tried ? errors : {};
  const entry = useStockEntry(() => stockLedgerApi.createTransfer({
    item_id: form.item_id, from_godown_id: form.from, to_godown_id: form.to, ...(form.batch_id ? { batch_id: form.batch_id } : {}),
    quantity: toNumber(form.quantity), rate: toNumber(form.rate), ...(form.narration.trim() ? { narration: form.narration.trim() } : {}),
  }), tr('Stock transferred'), () => { setForm(EMPTY); setTried(false); });
  const submit = () => {
    setTried(true);
    if (!Object.values(errors).some(Boolean)) entry.mutate();
  };
  const options = godowns.map((g) => ({ value: g.id, label: g.name }));

  return (
    <Screen title={tr('Stock transfer')} footer={canCreate ? <Button title={tr('Transfer stock')} loading={entry.isPending} onPress={submit} /> : undefined}>
      <CanAccess permission="inventory.create">
        <StockError error={entry.error} />
        <ItemAndBatch itemId={form.item_id} batchId={form.batch_id} onChange={set} itemError={shown.item} />
        <Select label={tr('From godown')} required value={form.from} onChange={(from) => set({ from })} error={shown.from} options={options} />
        <AvailableStock itemId={form.item_id} godownId={form.from} batchId={form.batch_id} />
        <Select label={tr('To godown')} required value={form.to} onChange={(to) => set({ to })} error={shown.to} options={options.filter((g) => g.value !== form.from)} />
        <NumberInput label={tr('Quantity')} required value={form.quantity} onChangeText={(quantity) => set({ quantity })} error={shown.quantity} />
        <NumberInput label={tr('Rate (₹)')} required value={form.rate} onChangeText={(rate) => set({ rate })} error={shown.rate} />
        <Input label={tr('Narration')} value={form.narration} onChangeText={(narration) => set({ narration })} maxLength={500} />
      </CanAccess>
      <RecentMovements type="transfer_out" title={tr('Recent transfers')} />
    </Screen>
  );
}
