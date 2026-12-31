import { useState } from 'react';
import { View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { ItemScanner } from '@/components/scan/ItemScanner';
import { IconButton, Row, Select, Txt } from '@/components/ui';
import { useBatches, useItems } from '@/hooks/useMasters';
import { errorMessage, isOffline } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { formatDate } from '@/lib/utils';
import { useRefreshMasters, useStockBalances } from './masters';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

/** Stock entries have no client id, so sending one again after a lost answer would record it twice. */
export const stockError = (e: unknown) => (isOffline(e)
  ? tr('The server did not answer, so this may already be saved. Check the stock ledger before trying again.') : errorMessage(e));

export function useStockEntry(save: () => Promise<unknown>, success: string, onDone: () => void) {
  const refresh = useRefreshMasters();
  return useMutation({ mutationFn: save, onSuccess: () => { toast.success(success); onDone(); refresh(); } });
}

export const StockError = ({ error }: { error: unknown }) => {
  const colors = useColors();
  return (error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{stockError(error)}</Txt> : null);
};

/** Item, then its batch if the item has batches. */
export function ItemAndBatch({ itemId, batchId, onChange, itemError }: {
  itemId: string; batchId: string; onChange: (value: { item_id: string; batch_id: string }) => void; itemError?: string;
}) {
  const tr = useT();
  const { data: items = [] } = useItems();
  const { data: batches = [] } = useBatches(itemId || undefined);
  const [scanning, setScanning] = useState(false);
  const tracked = items.find((i) => i.id === itemId)?.is_batch_tracked;
  return (
    <>
      <Row style={{ gap: 0 }}>
        <View style={{ flex: 1 }}>
          <Select label={tr('Item')} required value={itemId} onChange={(item_id) => onChange({ item_id, batch_id: '' })} error={itemError}
            options={items.map((i) => ({ value: i.id, label: i.name, subtitle: i.sku ?? i.hsn_code ?? '' }))} />
        </View>
        <IconButton icon="camera" label={tr('Scan item')} onPress={() => setScanning(true)} />
      </Row>
      {scanning ? <ItemScanner once title={tr('Scan item')} onClose={() => setScanning(false)} onFound={({ item, batch }) => onChange({ item_id: item.id, batch_id: batch?.id ?? '' })} /> : null}
      {tracked ? (
        <Select label={tr('Batch')} value={batchId} onChange={(batch_id) => onChange({ item_id: itemId, batch_id })} allowClear
          placeholder={batches.length ? tr('No batch chosen') : tr('No batches for this item yet')}
          options={batches.map((b) => ({ value: b.id, label: b.batch_number, subtitle: b.expiry_date ? tr('Expires {expiry_date}', { expiry_date: formatDate(b.expiry_date) }) : tr('No expiry') }))} />
      ) : null}
    </>
  );
}

/** Stock as of the last sync. Without a batch it is the total of all batches, as the API counts it. */
export function AvailableStock({ itemId, godownId, batchId }: { itemId: string; godownId: string; batchId: string }) {
  const tr = useT();
  const { data: items = [] } = useItems();
  const { data: balances = [] } = useStockBalances(itemId);
  if (!itemId || !godownId) return null;
  const quantity = balances.filter((b) => b.godown_id === godownId && (!batchId || b.batch_id === batchId)).reduce((sum, b) => sum + Number(b.quantity), 0);
  return <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('In stock there at last sync: {quantity} {unit}', { quantity: Number(quantity.toFixed(3)), unit: items.find((i) => i.id === itemId)?.unit })}</Txt>;
}
