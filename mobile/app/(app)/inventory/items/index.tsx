import { useState } from 'react';
import { useRouter } from 'expo-router';
import { itemsApi } from '@/api/inventory';
import { AddButton } from '@/components/inventory/AddButton';
import { fetchMatching } from '@/components/inventory/fetchMatching';
import { Filters, activeFilters } from '@/components/inventory/Filters';
import { useItemGroups, useUnits } from '@/components/inventory/masters';
import { ItemScanner } from '@/components/scan/ItemScanner';
import { Badge, Card, IconButton, Input, ListScreen, Row, Select, Txt } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency } from '@/lib/utils';
import type { Item } from '@/types';
import { useT } from '@/hooks/useT';

const NONE = { item_group_id: '', is_active: '', unit: '', sku: '' };

const fetchItems = (params: Record<string, string>) => (params.search
  ? fetchMatching<Item>(itemsApi.list, params, (i) => (!params.item_group_id || i.item_group_id === params.item_group_id)
      && (!params.is_active || i.is_active === (params.is_active === '1')) && (!params.unit || i.unit === params.unit)
      && (!params.sku || (i.sku ?? '').toLowerCase().includes(params.sku.toLowerCase())))
  : itemsApi.list(params));

export default function ItemsPage() {
  const tr = useT();
  const router = useRouter();
  const [filters, setFilters] = useState(NONE);
  const [scanning, setScanning] = useState(false);
  const { data: groups = [] } = useItemGroups();
  const { data: units = [] } = useUnits();
  const set = (patch: Partial<typeof NONE>) => setFilters((f) => ({ ...f, ...patch }));
  const sku = useDebounce(filters.sku.trim(), 300);
  const params = activeFilters({ ...filters, sku });

  return (
    <ListScreen<Item> title={tr('Items')} queryKey="items" fetch={fetchItems} params={params} searchPlaceholder={tr('Search name or SKU')} emptyText={tr('No items found')}
      headerRight={() => (
        <Row style={{ gap: 0 }}>
          <IconButton icon="camera" label={tr('Scan item')} onPress={() => setScanning(true)} />
          <AddButton label={tr('Add item')} permission="inventory.create" onPress={() => router.push('/inventory/items/new')} />
        </Row>
      )}
      header={(
        <>
        {scanning ? <ItemScanner once batches={false} title={tr('Scan item')} onClose={() => setScanning(false)} onFound={({ item }) => router.push(`/inventory/items/${item.id}`)} /> : null}
        <Filters count={Object.keys(params).length} onClear={() => setFilters(NONE)}>
          <Select label={tr('Item group')} value={filters.item_group_id} onChange={(item_group_id) => set({ item_group_id })} allowClear placeholder={tr('All groups')} options={groups.map((g) => ({ value: g.id, label: g.name }))} />
          <Select label={tr('Status')} value={filters.is_active} onChange={(is_active) => set({ is_active })} allowClear placeholder={tr('All')} options={[{ value: '1', label: tr('Active') }, { value: '0', label: tr('Inactive') }]} />
          <Select label={tr('Unit')} value={filters.unit} onChange={(unit) => set({ unit })} allowClear placeholder={tr('All units')} options={units.map((u) => ({ value: u.value, label: u.label }))} />
          <Input label={tr('SKU contains')} value={filters.sku} onChangeText={(v) => set({ sku: v })} autoCorrect={false} autoCapitalize="none" />
        </Filters>
        </>
      )}
      renderItem={(i) => (
        <Card onPress={() => router.push(`/inventory/items/${i.id}`)}>
          <Row>
            <Txt bold style={{ flex: 1 }}>{i.name}</Txt>
            {i.is_batch_tracked ? <Badge label={tr('Batch')} tone="primary" /> : null}
            {i.is_active ? null : <Badge label={tr('Inactive')} />}
          </Row>
          <Row>
            <Txt muted size={13} style={{ flex: 1 }}>{[i.sku, i.item_group?.name, i.hsn_code && tr('HSN {hsn_code}', { hsn_code: i.hsn_code }), tr('GST {igst}%', { igst: Number(i.igst) })].filter(Boolean).join(' · ')}</Txt>
            <Txt bold>{i.selling_price == null ? '—' : formatCurrency(Number(i.selling_price))}<Txt muted size={13}> / {i.unit}</Txt></Txt>
          </Row>
        </Card>
      )} />
  );
}
