import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { stockLedgerApi } from '@/api/inventory';
import { Badge, Card, ListScreen, Loading, Message, Refresher, Row, Segmented, Select, Txt, type Tone } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import type { StockSummaryRow } from '@/types';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

type View_ = 'stock' | 'reorder';
type SummaryRow = StockSummaryRow & { id: string };

/** Rows are one per item and godown and have no id of their own. */
const fetchSummary = async (params: Record<string, string>) => {
  const res = await stockLedgerApi.summary({ sort_by: 'item_name', ...params });
  return { ...res, data: { ...res.data, data: res.data.data.map((r): SummaryRow => ({ ...r, id: `${r.item_id}:${r.godown_id}` })) } };
};

export function stockStatus(stock: number, reorderLevel: number): { label: string; tone: Tone } | null {
  if (!reorderLevel) return null;
  if (stock <= 0) return { label: tr('Out of stock'), tone: 'danger' };
  return stock < reorderLevel ? { label: tr('Low stock'), tone: 'warning' } : { label: tr('OK'), tone: 'success' };
}

export default function StockSummary() {
  const tr = useT();
  const colors = useColors();
  const router = useRouter();
  const [view, setView] = useState<View_>('stock');
  const [godown, setGodown] = useState('');
  const { data: godowns = [] } = useGodowns();
  const alerts = useQuery({ queryKey: ['stock-summary', 'reorder'], queryFn: async () => (await stockLedgerApi.reorderAlerts()).data.data });
  const open = (itemId: string) => router.push(`/inventory/items/${itemId}/movements`);
  const tabs = (
    <Segmented value={view} onChange={setView}
      options={[{ value: 'stock', label: tr('All stock') }, { value: 'reorder', label: alerts.data?.length ? tr('Reorder ({count})', { count: alerts.data.length }) : tr('Reorder') }]} />
  );

  if (view === 'reorder') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack.Screen options={{ title: tr('Stock summary') }} />
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>{tabs}</View>
        {alerts.isPending ? <Loading /> : !alerts.data ? <Message title={tr('Could not load')} detail={errorMessage(alerts.error)} action={tr('Try again')} onAction={alerts.refetch} /> : (
          <FlatList data={alerts.data} keyExtractor={(a) => a.item_id} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, flexGrow: 1 }}
            refreshControl={<Refresher refreshing={alerts.isRefetching} onRefresh={alerts.refetch} />}
            ListEmptyComponent={<Message title={tr('Nothing to reorder')} detail={tr('Every item is at or above its reorder level.')} />}
            renderItem={({ item: a }) => (
              <Card onPress={() => open(a.item_id)}>
                <Row><Txt bold style={{ flex: 1 }}>{a.item_name}</Txt><Txt bold color={colors.danger}>{tr('Short by {deficit} {unit}', { deficit: Number(a.deficit), unit: a.unit })}</Txt></Row>
                <Txt muted size={13}>{tr('In stock {current_stock} · Reorder level {reorder_level}{sku}', { current_stock: Number(a.current_stock), reorder_level: Number(a.reorder_level), sku: a.sku ? ` · ${a.sku}` : '' })}</Txt>
              </Card>
            )} />
        )}
      </View>
    );
  }
  return (
    <ListScreen<SummaryRow> title={tr('Stock summary')} queryKey="stock-summary" fetch={fetchSummary} params={godown ? { godown_id: godown } : undefined} searchPlaceholder={tr('Search item or SKU')} emptyText={tr('No stock yet')}
      header={<>{tabs}<Select value={godown} onChange={setGodown} allowClear placeholder={tr('All godowns')} options={godowns.map((g) => ({ value: g.id, label: g.name }))} /></>}
      renderItem={(r) => {
        const stock = Number(r.current_stock);
        const status = stockStatus(stock, Number(r.item?.reorder_level ?? 0));
        return (
          <Card onPress={() => open(r.item_id)}>
            <Row><Txt bold style={{ flex: 1 }}>{r.item?.name ?? tr('Deleted item')}</Txt>{status ? <Badge {...status} /> : null}</Row>
            <Row>
              <Txt muted size={13} style={{ flex: 1 }}>{[r.godown?.name, r.item?.sku, r.item?.reorder_level ? tr('Reorder at {reorder_level}', { reorder_level: r.item.reorder_level }) : null].filter(Boolean).join(' · ')}</Txt>
              <Txt bold color={stock <= 0 ? colors.danger : colors.text}>{stock.toFixed(2)} {r.item?.unit ?? ''}</Txt>
            </Row>
          </Card>
        );
      }} />
  );
}
