import { useState } from 'react';
import { stockLedgerApi } from '@/api/inventory';
import { Filters, activeFilters } from '@/components/inventory/Filters';
import { MovementCard, TYPE_OPTIONS } from '@/components/inventory/movements';
import { DateField, ListScreen, Select } from '@/components/ui';
import { useGodowns, useItems } from '@/hooks/useMasters';
import type { StockLedgerEntry } from '@/types';
import { useT } from '@/hooks/useT';
import { trOptions } from '@/i18n';

const NONE = { item_id: '', godown_id: '', type: '', from_date: '', to_date: '' };

export default function StockLedger() {
  const tr = useT();
  const [filters, setFilters] = useState(NONE);
  const { data: items = [] } = useItems();
  const { data: godowns = [] } = useGodowns();
  const set = (patch: Partial<typeof NONE>) => setFilters((f) => ({ ...f, ...patch }));
  const params = activeFilters(filters);
  return (
    <ListScreen<StockLedgerEntry> title={tr('Stock ledger')} queryKey="stock-ledger" fetch={stockLedgerApi.list} params={params} searchable={false} emptyText={tr('No movements found')}
      header={(
        <Filters count={Object.keys(params).length} onClear={() => setFilters(NONE)}>
          <Select label={tr('Item')} value={filters.item_id} onChange={(item_id) => set({ item_id })} allowClear placeholder={tr('All items')} options={items.map((i) => ({ value: i.id, label: i.name, subtitle: i.sku ?? '' }))} />
          <Select label={tr('Godown')} value={filters.godown_id} onChange={(godown_id) => set({ godown_id })} allowClear placeholder={tr('All godowns')} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
          <Select label={tr('Type')} value={filters.type} onChange={(type) => set({ type })} allowClear placeholder={tr('All types')} options={trOptions(TYPE_OPTIONS)} />
          <DateField label={tr('From date')} value={filters.from_date} onChange={(from_date) => set({ from_date })} allowClear />
          <DateField label={tr('To date')} value={filters.to_date} onChange={(to_date) => set({ to_date })} allowClear />
        </Filters>
      )}
      renderItem={(m) => <MovementCard movement={m} />} />
  );
}
