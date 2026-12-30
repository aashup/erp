import { useState } from 'react';
import { View } from 'react-native';
import { Button, KeyValue, NumberInput, Row, Select, Sheet, Txt, toNumber } from '@/components/ui';
import { useBatches, useItems } from '@/hooks/useMasters';
import { batchStock, lineAmounts, round2, saleUnits, shortage, type CartLine } from '@/lib/pos';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate } from '@/lib/utils';

/** Quantity, unit, rate, discount and batch of one bill line. */
export function LineSheet({ line, lines, stock, interState, onSave, onRemove, onClose }: {
  line: CartLine; lines: CartLine[]; stock: Map<string, number>; interState: boolean;
  onSave: (line: CartLine) => void; onRemove: () => void; onClose: () => void;
}) {
  const colors = useColors();
  const [base, setBase] = useState(line);
  const [text, setText] = useState({ quantity: String(line.quantity), rate: String(line.rate), discount: line.discount_percent ? String(line.discount_percent) : '' });
  const { data: items = [] } = useItems();
  const { data: batches = [] } = useBatches(line.item_id);
  const item = items.find((i) => i.id === line.item_id);
  const units = item ? saleUnits(item) : [];

  const draft: CartLine = {
    ...base, quantity: Math.round(toNumber(text.quantity) * 1000) / 1000, rate: round2(toNumber(text.rate)), discount_percent: round2(toNumber(text.discount)),
  };
  const errors = {
    quantity: draft.quantity < 0.001 ? 'Enter a quantity' : undefined,
    rate: draft.rate < 0 ? 'Cannot be negative' : undefined,
    discount: draft.discount_percent < 0 || draft.discount_percent > 100 ? 'Between 0 and 100' : undefined,
  };
  const left = shortage(draft, lines.map((l) => (l.key === line.key ? draft : l)), stock);

  const pickUnit = (unit: string) => {
    const u = units.find((x) => x.unit === unit);
    if (!u) return;
    setBase((b) => ({ ...b, unit, conversion_factor: u.conversion_factor }));
    setText((t) => ({ ...t, rate: String(u.rate) }));
  };

  return (
    <Sheet visible title={line.name} onClose={onClose} footer={(
      <Row>
        <Button title="Remove" variant="secondary" icon="trash-2" onPress={onRemove} />
        <Button title="Done" style={{ flex: 1 }} disabled={Object.values(errors).some(Boolean)} onPress={() => onSave(draft)} />
      </Row>
    )}>
      <Row style={{ alignItems: 'flex-start' }}>
        <NumberInput label="Quantity" required value={text.quantity} error={errors.quantity} containerStyle={{ flex: 1 }}
          onChangeText={(quantity) => setText((t) => ({ ...t, quantity }))} />
        <View style={{ flex: 1 }}>
          <Select label="Unit" value={draft.unit} onChange={pickUnit} disabled={units.length < 2} placeholder={draft.unit || 'Unit'}
            options={units.map((u) => ({ value: u.unit, label: u.unit, subtitle: u.conversion_factor === 1 ? 'Base unit' : `${u.conversion_factor} ${item?.unit}` }))} />
        </View>
      </Row>
      {left !== null ? <Txt color={colors.warning} style={{ marginBottom: 12 }}>Only {Number(left.toFixed(3))} {item?.unit} in stock</Txt> : null}
      <Row style={{ alignItems: 'flex-start' }}>
        <NumberInput label={`Rate per ${draft.unit || 'unit'} (₹)`} required value={text.rate} error={errors.rate} containerStyle={{ flex: 1 }}
          onChangeText={(rate) => setText((t) => ({ ...t, rate }))} />
        <NumberInput label="Discount %" value={text.discount} error={errors.discount} containerStyle={{ flex: 1 }}
          onChangeText={(discount) => setText((t) => ({ ...t, discount }))} />
      </Row>
      {item?.is_batch_tracked ? (
        <Select label="Batch" allowClear value={draft.batch_id} placeholder={batches.length ? 'Select batch' : 'No batches for this item yet'}
          onChange={(id) => setBase((b) => ({ ...b, batch_id: id || null }))}
          options={batches.map((b) => ({
            value: b.id, label: b.batch_number,
            subtitle: `${Number(batchStock(stock, b).toFixed(3))} ${item.unit} left, ${b.expiry_date ? `expires ${formatDate(b.expiry_date)}` : 'no expiry'}`,
          }))} />
      ) : null}
      <KeyValue label="GST" value={`${draft.gst_rate}%`} />
      <KeyValue bold label="Amount with GST" value={formatCurrency(lineAmounts(draft, interState).total)} />
    </Sheet>
  );
}
