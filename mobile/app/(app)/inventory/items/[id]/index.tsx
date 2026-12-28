import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import { leave } from '@/components/inventory/leave';
import { useItemGroups, useRefreshMasters, useStockBalances } from '@/components/inventory/masters';
import { Button, CanAccess, Card, KeyValue, Row, Screen, Txt, confirm } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { toast } from '@/lib/toast';
import { formatCurrency } from '@/lib/utils';

const money = (n: number | null) => (n == null ? null : formatCurrency(Number(n)));

export default function ItemDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const refresh = useRefreshMasters();
  const { data: item, isPending, error, refetch, isRefetching } = useQuery({ queryKey: ['items', id], queryFn: async () => (await itemsApi.get(id)).data.data });
  const { data: groups = [] } = useItemGroups();
  const { data: godowns = [] } = useGodowns();
  const { data: balances = [] } = useStockBalances(id);
  const remove = useMutation({
    mutationFn: () => itemsApi.delete(id),
    onSuccess: () => { toast.success('Item deleted'); leave(router, '/inventory/items'); refresh(); },
  });

  const byGodown = new Map<string, number>();
  for (const b of balances) byGodown.set(b.godown_id, (byGodown.get(b.godown_id) ?? 0) + Number(b.quantity));
  const total = [...byGodown.values()].reduce((sum, q) => sum + q, 0);
  const qty = (n: number) => `${Number(n.toFixed(3))} ${item?.unit}`;

  return (
    <Screen title={item?.name ?? 'Item'} loading={isPending} error={item ? null : error} refreshing={isRefetching} onRefresh={() => { refetch(); refresh(); }}>
      {item ? (
        <>
          <Card title="Stock at last sync">
            {[...byGodown].map(([godownId, q]) => <KeyValue key={godownId} label={godowns.find((g) => g.id === godownId)?.name ?? 'Inactive godown'} value={qty(q)} />)}
            <KeyValue bold label="Total" value={qty(total)} />
          </Card>
          <Row style={{ marginBottom: 10 }}>
            <Button style={{ flex: 1 }} variant="secondary" icon="list" title="Movements" onPress={() => router.push(`/inventory/items/${id}/movements`)} />
            {item.is_batch_tracked ? <Button style={{ flex: 1 }} variant="secondary" icon="package" title="Batches" onPress={() => router.push(`/inventory/items/${id}/batches`)} /> : null}
          </Row>
          <Card>
            <KeyValue label="Status" value={item.is_active ? 'Active' : 'Inactive'} />
            <KeyValue label="Group" value={groups.find((g) => g.id === item.item_group_id)?.name} />
            <KeyValue label="SKU" value={item.sku} />
            <KeyValue label="HSN code" value={item.hsn_code} />
            <KeyValue label="Selling price" value={money(item.selling_price)} />
            <KeyValue label="Purchase price" value={money(item.purchase_price)} />
            <KeyValue label="MRP" value={money(item.mrp)} />
            <KeyValue label="GST" value={`${Number(item.igst)}% (CGST ${Number(item.cgst)}% + SGST ${Number(item.sgst)}%)`} />
            <KeyValue label="Reorder level" value={item.reorder_level ? `${item.reorder_level} ${item.unit}` : null} />
            <KeyValue label="Batch tracking" value={item.is_batch_tracked ? 'Yes' : 'No'} />
          </Card>
          {item.alternate_units?.length ? (
            <Card title="Alternate units">
              {item.alternate_units.map((u) => (
                <Row key={u.id} style={{ paddingVertical: 4 }}>
                  <Txt style={{ flex: 1 }}>1 {u.unit} = {Number(u.conversion_factor)} {item.unit}</Txt>
                  <Txt muted size={13} right>{[u.selling_price == null ? null : `${money(u.selling_price)} per ${item.unit}`, u.is_default_purchase && 'default buy', u.is_default_sale && 'default sell'].filter(Boolean).join(', ')}</Txt>
                </Row>
              ))}
            </Card>
          ) : null}
          <Row>
            <CanAccess permission="inventory.edit"><Button style={{ flex: 1 }} icon="edit-2" title="Edit" onPress={() => router.push(`/inventory/items/${id}/edit`)} /></CanAccess>
            <CanAccess permission="inventory.delete">
              <Button style={{ flex: 1 }} icon="trash-2" variant="danger" title="Delete" loading={remove.isPending}
                onPress={() => confirm(`Delete ${item.name}?`, 'This item will no longer be available for new documents.', 'Delete', () => remove.mutate())} />
            </CanAccess>
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
