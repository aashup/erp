import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import { leave } from '@/components/inventory/leave';
import { useItemGroups, useRefreshMasters, useStockBalances } from '@/components/inventory/masters';
import { Button, CanAccess, Card, KeyValue, Row, Screen, Txt, confirm } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { toast } from '@/lib/toast';
import { formatCurrency } from '@/lib/utils';
import { useT } from '@/hooks/useT';

const money = (n: number | null) => (n == null ? null : formatCurrency(Number(n)));

export default function ItemDetail() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { data: item, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['items', id], queryFn: async () => (await itemsApi.get(id)).data.data });
  const { data: groups = [] } = useItemGroups();
  const { data: godowns = [] } = useGodowns();
  const { data: balances = [] } = useStockBalances(id);
  const remove = useMutation({
    mutationFn: () => itemsApi.delete(id),
    onSuccess: () => { toast.success(tr('Item deleted')); leave(router, '/inventory/items'); refresh(); },
  });

  const byGodown = new Map<string, number>();
  for (const b of balances) byGodown.set(b.godown_id, (byGodown.get(b.godown_id) ?? 0) + Number(b.quantity));
  const total = [...byGodown.values()].reduce((sum, q) => sum + q, 0);
  const qty = (n: number) => `${Number(n.toFixed(3))} ${item?.unit}`;

  return (
    <Screen title={item?.name ?? tr('Item')} loading={isPending} error={item ? null : error} refreshing={isRefetching} onRefresh={() => { refetch(); refresh(); }}>
      {item ? (
        <>
          <Card title={tr('Stock at last sync')}>
            {[...byGodown].map(([godownId, q]) => <KeyValue key={godownId} label={godowns.find((g) => g.id === godownId)?.name ?? tr('Inactive godown')} value={qty(q)} />)}
            <KeyValue bold label={tr('Total')} value={qty(total)} />
          </Card>
          <Row style={{ marginBottom: 10 }}>
            <Button style={{ flex: 1 }} variant="secondary" icon="list" title={tr('Movements')} onPress={() => router.push(`/inventory/items/${id}/movements`)} />
            {item.is_batch_tracked ? <Button style={{ flex: 1 }} variant="secondary" icon="package" title={tr('Batches')} onPress={() => router.push(`/inventory/items/${id}/batches`)} /> : null}
          </Row>
          <Card>
            <KeyValue label={tr('Status')} value={item.is_active ? tr('Active') : tr('Inactive')} />
            <KeyValue label={tr('Group')} value={groups.find((g) => g.id === item.item_group_id)?.name} />
            <KeyValue label={tr('SKU')} value={item.sku} />
            {item.barcodes?.length ? <KeyValue label={tr('Barcodes')} value={item.barcodes.map((b) => (b.unit ? `${b.barcode} (${b.unit})` : b.barcode)).join('\n')} /> : null}
            <KeyValue label={tr('HSN code')} value={item.hsn_code} />
            <KeyValue label={tr('Selling price')} value={money(item.selling_price)} />
            <KeyValue label={tr('Purchase price')} value={money(item.purchase_price)} />
            <KeyValue label={tr('MRP')} value={money(item.mrp)} />
            <KeyValue label={tr('GST')} value={tr('{igst}% (CGST {cgst}% + SGST {sgst}%)', { igst: Number(item.igst), cgst: Number(item.cgst), sgst: Number(item.sgst) })} />
            <KeyValue label={tr('Reorder level')} value={item.reorder_level ? `${item.reorder_level} ${item.unit}` : null} />
            <KeyValue label={tr('Batch tracking')} value={item.is_batch_tracked ? tr('Yes') : tr('No')} />
          </Card>
          {item.alternate_units?.length ? (
            <Card title={tr('Alternate units')}>
              {item.alternate_units.map((u) => (
                <Row key={u.id} style={{ paddingVertical: 4 }}>
                  <Txt style={{ flex: 1 }}>1 {u.unit} = {Number(u.conversion_factor)} {item.unit}</Txt>
                  <Txt muted size={13} right>{[u.selling_price == null ? null : tr('{selling_price} per {unit}', { selling_price: money(u.selling_price), unit: item.unit }), u.is_default_purchase && tr('default buy'), u.is_default_sale && tr('default sell')].filter(Boolean).join(', ')}</Txt>
                </Row>
              ))}
            </Card>
          ) : null}
          <Row>
            <CanAccess permission="inventory.edit"><Button style={{ flex: 1 }} icon="edit-2" title={tr('Edit')} onPress={() => router.push(`/inventory/items/${id}/edit`)} /></CanAccess>
            <CanAccess permission="inventory.delete">
              <Button style={{ flex: 1 }} icon="trash-2" variant="danger" title={tr('Delete')} loading={remove.isPending}
                onPress={() => confirm(tr('Delete {name}?', { name: item.name }), tr('This item will no longer be available for new documents.'), tr('Delete'), () => remove.mutate())} />
            </CanAccess>
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
