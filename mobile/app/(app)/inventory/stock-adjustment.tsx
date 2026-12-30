import { useState } from 'react';
import { stockLedgerApi } from '@/api/inventory';
import { RecentMovements } from '@/components/inventory/movements';
import { AvailableStock, ItemAndBatch, StockError, useStockEntry } from '@/components/inventory/stockEntry';
import { Button, CanAccess, Input, NumberInput, Screen, Segmented, Select, toNumber } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/hooks/useT';

const EMPTY = { direction: 'add' as 'add' | 'reduce', item_id: '', batch_id: '', godown_id: '', quantity: '', rate: '', narration: '' };

export default function StockAdjustment() {
  const tr = useT();
  const [form, setForm] = useState(EMPTY);
  const [tried, setTried] = useState(false);
  const canCreate = usePermissions().hasPermission('inventory.create');
  const { data: godowns = [] } = useGodowns();
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));
  const errors = {
    item: form.item_id ? undefined : tr('Item is required'),
    godown: form.godown_id ? undefined : tr('Godown is required'),
    quantity: toNumber(form.quantity) > 0 ? undefined : tr('Enter a quantity above 0'),
    rate: form.rate.trim() ? undefined : tr('Enter a rate, or 0'),
    narration: form.narration.trim().length >= 3 ? undefined : tr('Give a reason (at least 3 characters)'),
  };
  const shown: Partial<typeof errors> = tried ? errors : {};
  const entry = useStockEntry(() => stockLedgerApi.createAdjustment({
    item_id: form.item_id, godown_id: form.godown_id, ...(form.batch_id ? { batch_id: form.batch_id } : {}),
    quantity: form.direction === 'reduce' ? -toNumber(form.quantity) : toNumber(form.quantity), rate: toNumber(form.rate), narration: form.narration.trim(),
  }), tr('Stock adjustment recorded'), () => { setForm(EMPTY); setTried(false); });
  const submit = () => {
    setTried(true);
    if (!Object.values(errors).some(Boolean)) entry.mutate();
  };

  return (
    <Screen title={tr('Stock adjustment')} footer={canCreate ? <Button title={tr('Record adjustment')} loading={entry.isPending} onPress={submit} /> : undefined}>
      <CanAccess permission="inventory.create">
        <StockError error={entry.error} />
        <Segmented value={form.direction} onChange={(direction) => set({ direction })} options={[{ value: 'add', label: tr('Add stock') }, { value: 'reduce', label: tr('Reduce / write off') }]} />
        <ItemAndBatch itemId={form.item_id} batchId={form.batch_id} onChange={set} itemError={shown.item} />
        <Select label={tr('Godown')} required value={form.godown_id} onChange={(godown_id) => set({ godown_id })} error={shown.godown} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
        <AvailableStock itemId={form.item_id} godownId={form.godown_id} batchId={form.batch_id} />
        <NumberInput label={tr('Quantity')} required value={form.quantity} onChangeText={(quantity) => set({ quantity })} error={shown.quantity} />
        <NumberInput label={tr('Rate (₹)')} required value={form.rate} onChangeText={(rate) => set({ rate })} error={shown.rate} />
        <Input label={tr('Reason')} required value={form.narration} onChangeText={(narration) => set({ narration })} error={shown.narration} maxLength={500} />
      </CanAccess>
      <RecentMovements type="adjustment" title={tr('Recent adjustments')} />
    </Screen>
  );
}
