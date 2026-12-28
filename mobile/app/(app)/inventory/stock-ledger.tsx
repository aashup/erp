import { useState } from 'react';
import { stockLedgerApi } from '@/api/inventory';
import { Filters, activeFilters } from '@/components/inventory/Filters';
import { MovementCard, TYPE_OPTIONS } from '@/components/inventory/movements';
import { DateField, ListScreen, Select } from '@/components/ui';
import { useGodowns, useItems } from '@/hooks/useMasters';
import type { StockLedgerEntry } from '@/types';

const NONE = { item_id: '', godown_id: '', type: '', from_date: '', to_date: '' };

export default function StockLedger() {
  const [filters, setFilters] = useState(NONE);
  const { data: items = [] } = useItems();
  const { data: godowns = [] } = useGodowns();
  const set = (patch: Partial<typeof NONE>) => setFilters((f) => ({ ...f, ...patch }));
  const params = activeFilters(filters);
  return (
    <ListScreen<StockLedgerEntry> title="Stock ledger" queryKey="stock-ledger" fetch={stockLedgerApi.list} params={params} searchable={false} emptyText="No movements found"
      header={(
        <Filters count={Object.keys(params).length} onClear={() => setFilters(NONE)}>
          <Select label="Item" value={filters.item_id} onChange={(item_id) => set({ item_id })} allowClear placeholder="All items" options={items.map((i) => ({ value: i.id, label: i.name, subtitle: i.sku ?? '' }))} />
          <Select label="Godown" value={filters.godown_id} onChange={(godown_id) => set({ godown_id })} allowClear placeholder="All godowns" options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
          <Select label="Type" value={filters.type} onChange={(type) => set({ type })} allowClear placeholder="All types" options={TYPE_OPTIONS} />
          <DateField label="From date" value={filters.from_date} onChange={(from_date) => set({ from_date })} allowClear />
          <DateField label="To date" value={filters.to_date} onChange={(to_date) => set({ to_date })} allowClear />
        </Filters>
      )}
      renderItem={(m) => <MovementCard movement={m} />} />
  );
}
