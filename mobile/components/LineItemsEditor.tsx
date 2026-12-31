import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useBatches, useGodowns, useItems } from '@/hooks/useMasters';
import { ItemScanner, type Found } from '@/components/scan/ItemScanner';
import { addScannedLine, applyItem, emptyLine, invoiceTotals, lineTaxable, type DraftLine } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { calcRoundOff, formatCurrency, formatDate } from '@/lib/utils';
import { Button, Card, IconButton, KeyValue, NumberInput, Row, Select, Sheet, Txt } from './ui';
import { useT } from '@/hooks/useT';

/** Item lines for invoices and orders: a list of cards, each edited in its own sheet. */
export function LineItemsEditor({ lines, onChange, side, interState, batches = true, godown = true, roundOff, error }: {
  lines: DraftLine[]; onChange: (lines: DraftLine[]) => void; side: 'sale' | 'purchase'; interState: boolean;
  /** Set false for orders, which have no batch or godown. */
  batches?: boolean; godown?: boolean;
  /** Sales invoices are rounded to whole rupees. */
  roundOff?: boolean; error?: string | null;
}) {
  const tr = useT();
  const colors = useColors();
  const { data: items = [] } = useItems();
  const { data: godowns = [] } = useGodowns();
  const [editing, setEditing] = useState<DraftLine | null>(null);
  const [scanning, setScanning] = useState(false);
  const names = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const totals = invoiceTotals(lines, interState);
  const rounded = calcRoundOff(totals.grand);
  const defaultGodown = (godowns.find((g) => g.is_default) ?? godowns[0])?.id ?? '';

  const save = (line: DraftLine) => {
    onChange(lines.some((l) => l.key === line.key) ? lines.map((l) => (l.key === line.key ? line : l)) : [...lines, line]);
    setEditing(null);
  };

  const scanned = ({ item, unit, batch, scan }: Found) => {
    const newBatch = batches && side === 'purchase' && item.is_batch_tracked && scan.batch && !batch
      ? { batch_number: scan.batch, manufacturing_date: scan.made ?? '', expiry_date: scan.expiry ?? '' } : undefined;
    onChange(addScannedLine(lines, item, { unit, batchId: batch?.id, newBatch }, { side, interState, godownId: godown ? defaultGodown : '', onePerItem: !batches }));
    return tr('Added {name}', { name: item.name });
  };

  return (
    <View>
      {lines.map((line) => (
        <Card key={line.key} onPress={() => setEditing(line)}>
          <Row>
            <Txt bold style={{ flex: 1 }}>{names.get(line.item_id)?.name ?? tr('Unknown item')}</Txt>
            <IconButton icon="trash-2" label={tr('Remove {name}', { name: names.get(line.item_id)?.name ?? 'item' })} onPress={() => onChange(lines.filter((l) => l.key !== line.key))} />
          </Row>
          <Row>
            <Txt muted size={13} style={{ flex: 1 }}>{tr('{quantity} {unit}{conversion_factor} @ ₹{rate}{discount_percent}, GST {gst_rate}%', { quantity: line.quantity || 0, unit: line.unit, conversion_factor: line.conversion_factor !== 1 ? ` (×${line.conversion_factor})` : '', rate: line.rate || 0, discount_percent: line.discount_percent ? tr(', {discount_percent}% off', { discount_percent: line.discount_percent }) : '', gst_rate: line.gst_rate || 0 })}</Txt>
            <Txt bold>{formatCurrency(lineTaxable(line))}</Txt>
          </Row>
        </Card>
      ))}
      {error ? <Txt size={13} color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
      <Row>
        <Button style={{ flex: 1 }} title={tr('Add item')} icon="plus" variant="secondary" onPress={() => setEditing(emptyLine(defaultGodown))} />
        <Button style={{ flex: 1 }} title={tr('Scan items')} icon="camera" variant="secondary" onPress={() => setScanning(true)} />
      </Row>
      {scanning ? <ItemScanner selling={side === 'sale'} batches={batches} onFound={scanned} onClose={() => setScanning(false)} /> : null}

      <Card style={{ marginTop: 12 }}>
        <KeyValue label={tr('Taxable')} value={formatCurrency(totals.taxable)} />
        {interState ? <KeyValue label={tr('IGST')} value={formatCurrency(totals.igst)} /> : (
          <><KeyValue label={tr('CGST')} value={formatCurrency(totals.cgst)} /><KeyValue label={tr('SGST')} value={formatCurrency(totals.sgst)} /></>
        )}
        {roundOff && rounded.roundOff ? <KeyValue label={tr('Round off')} value={formatCurrency(rounded.roundOff)} /> : null}
        <KeyValue bold label={tr('Total')} value={formatCurrency(roundOff ? rounded.netPayable : totals.grand)} />
      </Card>

      {editing ? (
        <LineSheet line={editing} side={side} interState={interState} showBatch={batches} showGodown={godown}
          usedItems={lines.filter((l) => l.key !== editing.key).map((l) => l.item_id)} onClose={() => setEditing(null)} onSave={save} />
      ) : null}
    </View>
  );
}

function LineSheet({ line, side, interState, showBatch, showGodown, usedItems, onClose, onSave }: {
  line: DraftLine; side: 'sale' | 'purchase'; interState: boolean; showBatch: boolean; showGodown: boolean;
  usedItems: string[]; onClose: () => void; onSave: (line: DraftLine) => void;
}) {
  const tr = useT();
  const [draft, setDraft] = useState(line);
  const { data: items = [] } = useItems();
  const { data: godowns = [] } = useGodowns();
  const { data: batches = [] } = useBatches(draft.item_id || undefined);
  const item = items.find((i) => i.id === draft.item_id);
  const set = (patch: Partial<DraftLine>) => setDraft((d) => ({ ...d, ...patch }));
  const units = item ? [{ unit: item.unit, conversion_factor: 1, selling_price: item.selling_price }, ...(item.alternate_units ?? [])] : [];

  const pickItem = (id: string) => {
    const next = items.find((i) => i.id === id);
    if (next) setDraft((d) => applyItem(d, next, side, interState));
  };
  const pickUnit = (unit: string) => {
    const u = units.find((x) => x.unit === unit);
    if (!u) return;
    set({ unit, conversion_factor: Number(u.conversion_factor), ...(side === 'sale' && u.selling_price != null ? { rate: String(Number(u.selling_price)) } : {}) });
  };

  return (
    <Sheet visible title={tr('Item')} onClose={onClose}
      footer={<Button title={tr('Done')} disabled={!draft.item_id} onPress={() => onSave(draft)} />}>
      <Select label={tr('Item')} required value={draft.item_id} onChange={pickItem}
        options={items.filter((i) => showBatch || !usedItems.includes(i.id)).map((i) => ({ value: i.id, label: i.name, subtitle: i.sku ?? i.hsn_code ?? '' }))} />
      {showGodown ? <Select label={tr('Godown')} required value={draft.godown_id} onChange={(godown_id) => set({ godown_id })} options={godowns.map((g) => ({ value: g.id, label: g.name }))} /> : null}
      {showBatch && item?.is_batch_tracked ? (
        <Select label={tr('Batch')} value={draft.batch_id} allowClear onChange={(batch_id) => set({ batch_id })} placeholder={batches.length ? tr('Select batch') : tr('No batches for this item yet')}
          options={batches.map((b) => ({ value: b.id, label: b.batch_number, subtitle: b.expiry_date ? tr('Expires {expiry_date}', { expiry_date: formatDate(b.expiry_date) }) : tr('No expiry') }))} />
      ) : null}
      <Row style={{ alignItems: 'flex-start' }}>
        <NumberInput label={tr('Quantity')} required value={draft.quantity} onChangeText={(quantity) => set({ quantity })} containerStyle={{ flex: 1 }} />
        <View style={{ flex: 1 }}>
          <Select label={tr('Unit')} value={draft.unit} onChange={pickUnit} disabled={!item}
            options={units.map((u) => ({ value: u.unit, label: u.unit, subtitle: Number(u.conversion_factor) === 1 ? tr('Base unit') : `${Number(u.conversion_factor)} ${item?.unit}` }))} />
        </View>
      </Row>
      <NumberInput label={tr('Rate per {unit} (₹)', { unit: item?.unit ?? tr('base unit') })} required value={draft.rate} onChangeText={(rate) => set({ rate })} />
      <Row style={{ alignItems: 'flex-start' }}>
        <NumberInput label={tr('Discount %')} value={draft.discount_percent} onChangeText={(discount_percent) => set({ discount_percent })} containerStyle={{ flex: 1 }} />
        <NumberInput label={tr('GST %')} value={draft.gst_rate} onChangeText={(gst_rate) => set({ gst_rate })} containerStyle={{ flex: 1 }} />
      </Row>
      <KeyValue bold label={tr('Taxable')} value={formatCurrency(lineTaxable(draft))} />
    </Sheet>
  );
}
