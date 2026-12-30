import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import type { OcrExtractedItem, OcrScanResponse } from '@/api/ocr';
import { useRefreshMasters, useUnits } from '@/components/inventory/masters';
import { Button, CanAccess, Card, DateField, IconButton, Input, KeyValue, NumberInput, Row, Screen, Select, Sheet, Toggle, Txt } from '@/components/ui';
import { useGodowns, useItems, useParties } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { applyItem, emptyLine, invoiceTotals, linesError, linesPayload, type DraftLine } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, formatCurrency, toNumber } from '@/lib/utils';
import type { Item, Party } from '@/types';
import { BatchFields } from './BatchFields';
import { bestMatch, onceError } from './shared';
import { useCreateInvoice } from './useCreateInvoice';
import { VendorSelect } from './VendorSelect';

const text = (n: number | null | undefined) => (n == null ? '' : String(n));
/** The reader can return anything, so only a real date is used. */
const readDate = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : '');

/** Mount only when items and vendors are loaded: matches are made once, then belong to the user. */
export function OcrReview({ result, onRestart }: { result: OcrScanResponse; onRestart: () => void }) {
  const colors = useColors();
  const data = result.extracted_data;
  const { data: savedItems = [] } = useItems();
  const { data: vendors = [] } = useParties('vendor');
  const { data: godowns = [] } = useGodowns();
  const [addedItems, setAddedItems] = useState<Item[]>([]);
  const items = [...savedItems, ...addedItems.filter((a) => !savedItems.some((i) => i.id === a.id))];

  const [matched] = useState(() => {
    const gstin = data.vendor_gstin?.trim().toUpperCase();
    return (gstin && vendors.find((v) => v.gstin?.toUpperCase() === gstin)?.id) || bestMatch(data.vendor_name ?? '', vendors);
  });
  const [f, setF] = useState({
    party_id: matched, vendor_invoice_number: data.vendor_invoice_number ?? '', invoice_date: readDate(data.invoice_date),
    due_date: readDate(data.due_date), is_inter_state: !!data.is_inter_state, notes: data.notes ?? '', godown_id: '',
  });
  const [vendor, setVendor] = useState<Party | undefined>(() => vendors.find((v) => v.id === matched));
  const [read] = useState(() => new Map<string, OcrExtractedItem>());
  const [lines, setLines] = useState<DraftLine[]>(() => (data.items ?? []).map((ocr) => {
    const item = savedItems.find((i) => i.id === bestMatch(ocr.item_name ?? '', savedItems));
    const line = {
      ...emptyLine(), item_id: item?.id ?? '', unit: item?.unit ?? '', quantity: text(ocr.quantity), rate: text(ocr.rate),
      discount_percent: text(ocr.discount_percent), gst_rate: text(ocr.gst_rate),
    };
    read.set(line.key, ocr);
    return line;
  }));
  const [creating, setCreating] = useState<DraftLine | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const save = useCreateInvoice();

  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const setLine = (key: string, patch: Partial<DraftLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pickItem = (line: DraftLine, item: Item) => setLine(line.key, read.has(line.key)
    ? { item_id: item.id, unit: item.unit, conversion_factor: 1, batch_id: '' }
    : { ...applyItem(line, item, 'purchase', f.is_inter_state), unit: item.unit, conversion_factor: 1 });

  const godown = f.godown_id || (godowns.find((g) => g.is_default) ?? godowns[0])?.id || '';
  const full = lines.map((l) => ({ ...l, godown_id: godown }));
  const totals = invoiceTotals(lines, f.is_inter_state);
  const differs = data.grand_total != null && Math.abs(Number(data.grand_total) - totals.grand) > 1;

  const submit = () => {
    const found = [
      !f.party_id && 'Choose the vendor',
      !f.invoice_date && 'Enter the invoice date',
      ...lines.flatMap((l, i) => [
        !l.quantity.trim() && `Item ${i + 1}: the quantity could not be read`,
        !l.rate.trim() && `Item ${i + 1}: the rate could not be read`,
        !l.gst_rate.trim() && `Item ${i + 1}: the GST rate could not be read`,
      ]),
      linesError(full, items, { batchRequired: true }),
    ].filter((e): e is string => !!e);
    setErrors(found);
    if (found.length) return;
    save.mutate({
      payload: {
        party_id: f.party_id, invoice_date: dateToUtcIso(f.invoice_date), due_date: f.due_date || null,
        vendor_invoice_number: f.vendor_invoice_number.trim() || null, is_inter_state: f.is_inter_state,
        notes: f.notes.trim() || null, lines: linesPayload(full),
      },
      summary: { title: vendor?.name ?? 'Vendor', amount: totals.grand, date: f.invoice_date },
    });
  };

  return (
    <Screen title="Check scanned invoice" footer={<>
      {errors.map((e) => <Txt key={e} color={colors.danger}>{e}</Txt>)}
      {save.error ? <Txt color={colors.danger}>{errorMessage(save.error)}</Txt> : null}
      <Button title="Save invoice" loading={save.isPending} onPress={submit} style={{ marginTop: errors.length || save.error ? 8 : 0 }} />
    </>}>
      <Card style={{ backgroundColor: colors.warningLight }}>
        <Txt bold color={colors.warning}>{result.status === 'success' ? 'Compare every value with the paper invoice' : 'Some values could not be read. Check carefully.'}</Txt>
        {(data.warnings ?? []).map((w, i) => <Txt key={i} size={13} color={colors.warning}>{w}</Txt>)}
      </Card>

      <Card>
        {data.vendor_name || data.vendor_gstin ? <Txt muted size={13} style={{ marginBottom: 8 }}>On the invoice: {[data.vendor_name, data.vendor_gstin].filter(Boolean).join(', ')}</Txt> : null}
        <VendorSelect value={f.party_id} onChange={(party_id, party) => { set({ party_id }); setVendor(party); }} />
        <Input label="Vendor invoice number" value={f.vendor_invoice_number} onChangeText={(vendor_invoice_number) => set({ vendor_invoice_number })} autoCorrect={false} />
        <DateField label="Invoice date" required value={f.invoice_date} onChange={(invoice_date) => set({ invoice_date })} />
        <DateField label="Due date" allowClear value={f.due_date} onChange={(due_date) => set({ due_date })} />
        <Select label="Godown" required value={godown} onChange={(godown_id) => set({ godown_id })} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
        <Toggle label="Inter-state purchase" hint="IGST instead of CGST and SGST" value={f.is_inter_state} onChange={(is_inter_state) => set({ is_inter_state })} />
      </Card>

      {lines.map((line, i) => {
        const ocr = read.get(line.key);
        const unit = items.find((x) => x.id === line.item_id)?.unit;
        return (
          <Card key={line.key} style={!line.item_id && { borderColor: colors.warning }}>
            <Row>
              <Txt bold style={{ flex: 1 }}>{ocr ? `${i + 1}. ${ocr.item_name}` : `${i + 1}. Added by you`}</Txt>
              <IconButton icon="trash-2" label={`Remove item ${i + 1}`} onPress={() => setLines((all) => all.filter((l) => l.key !== line.key))} />
            </Row>
            {ocr?.hsn_code ? <Txt muted size={13} style={{ marginBottom: 8 }}>HSN {ocr.hsn_code}</Txt> : null}
            <Select label={`Item ${i + 1}`} required value={line.item_id} placeholder="Match to your item"
              onChange={(id) => { const item = items.find((x) => x.id === id); if (item) pickItem(line, item); }}
              options={items.map((x) => ({ value: x.id, label: x.name, subtitle: x.sku ?? x.hsn_code ?? '' }))} />
            {ocr && !line.item_id ? (
              <CanAccess permission="inventory.create">
                <Button small variant="secondary" icon="plus" title={`Create item ${ocr.item_name}`} onPress={() => setCreating(line)} style={{ marginBottom: 12 }} />
              </CanAccess>
            ) : null}
            <Row style={{ alignItems: 'flex-start' }}>
              <NumberInput label={`Quantity${unit ? ` (${unit})` : ''}`} accessibilityLabel={`Quantity ${i + 1}`} value={line.quantity} onChangeText={(quantity) => setLine(line.key, { quantity })} containerStyle={{ flex: 1 }} />
              <NumberInput label={`Rate${unit ? ` per ${unit}` : ''} (₹)`} accessibilityLabel={`Rate ${i + 1}`} value={line.rate} onChangeText={(rate) => setLine(line.key, { rate })} containerStyle={{ flex: 1 }} />
            </Row>
            <Row style={{ alignItems: 'flex-start' }}>
              <NumberInput label="Discount %" accessibilityLabel={`Discount ${i + 1}`} value={line.discount_percent} onChangeText={(discount_percent) => setLine(line.key, { discount_percent })} containerStyle={{ flex: 1 }} />
              <NumberInput label="GST %" accessibilityLabel={`GST ${i + 1}`} value={line.gst_rate} onChangeText={(gst_rate) => setLine(line.key, { gst_rate })} containerStyle={{ flex: 1 }} />
            </Row>
          </Card>
        );
      })}
      <Button title="Add a missing item" icon="plus" variant="secondary" onPress={() => setLines((all) => [...all, emptyLine()])} style={{ marginBottom: 12 }} />
      <BatchFields lines={lines} onChange={setLines} />

      <Card>
        <KeyValue label="Taxable" value={formatCurrency(totals.taxable)} />
        <KeyValue label="GST" value={formatCurrency(totals.cgst + totals.sgst + totals.igst)} />
        <KeyValue bold label="Total" value={formatCurrency(totals.grand)} />
        {data.grand_total != null ? <KeyValue label="Total on the invoice" value={formatCurrency(Number(data.grand_total))} /> : null}
        {differs ? <Txt size={13} color={colors.danger}>The totals do not match. Check the quantities, units, rates and GST.</Txt> : null}
      </Card>
      <Input label="Notes" multiline value={f.notes} onChangeText={(notes) => set({ notes })} />
      <Button title="Scan another photo" variant="secondary" disabled={save.isPending} onPress={onRestart} />

      {creating ? <ItemSheet ocr={read.get(creating.key)!} onClose={() => setCreating(null)} onCreated={(item) => {
        setAddedItems((a) => [...a, item]);
        setLine(creating.key, { item_id: item.id, unit: item.unit, rate: text(toNumber(item.purchase_price)), gst_rate: text(toNumber(item.igst)) });
        setCreating(null);
      }} /> : null}
    </Screen>
  );
}

function ItemSheet({ ocr, onClose, onCreated }: { ocr: OcrExtractedItem; onClose: () => void; onCreated: (item: Item) => void }) {
  const colors = useColors();
  const refreshMasters = useRefreshMasters();
  const { data: units = [] } = useUnits();
  const [f, setF] = useState({ name: ocr.item_name ?? '', hsn_code: ocr.hsn_code ?? '', unit: '', purchase_price: text(ocr.rate), selling_price: '0', gst: text(ocr.gst_rate) });
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const gst = toNumber(f.gst);
  const save = useMutation({
    mutationFn: () => itemsApi.create({
      name: f.name.trim(), hsn_code: f.hsn_code.trim() || null, unit: f.unit, purchase_price: toNumber(f.purchase_price), selling_price: toNumber(f.selling_price),
      igst: gst, cgst: gst / 2, sgst: gst / 2, is_batch_tracked: false,
    }),
    onSuccess: (res) => { toast.success('Item created'); onCreated(res.data.data); refreshMasters(); },
    onError: (e) => setError(onceError(e)),
  });
  const submit = () => {
    const problem = !f.name.trim() ? 'Enter a name' : !f.unit ? 'Choose a unit' : !f.gst.trim() || gst < 0 || gst > 100 ? 'Enter a GST rate from 0 to 100' : '';
    setError(problem);
    if (!problem) save.mutate();
  };
  return (
    <Sheet visible title="New item" onClose={onClose} footer={<Button title="Create item" loading={save.isPending} onPress={submit} />}>
      <Txt muted style={{ marginBottom: 12 }}>This adds the item to your item list for good. Check the values read from the photo.</Txt>
      <Input label="Item name" required value={f.name} onChangeText={(name) => set({ name })} />
      <Input label="HSN code" value={f.hsn_code} onChangeText={(hsn_code) => set({ hsn_code })} maxLength={10} />
      <Select label="Unit" required value={f.unit} onChange={(unit) => set({ unit })} options={units.map((u) => ({ value: u.value, label: u.label }))} />
      <NumberInput label="Purchase price (₹)" value={f.purchase_price} onChangeText={(purchase_price) => set({ purchase_price })} />
      <NumberInput label="Selling price (₹)" value={f.selling_price} onChangeText={(selling_price) => set({ selling_price })} />
      <NumberInput label="New item GST %" required value={f.gst} onChangeText={(v) => set({ gst: v })} />
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Sheet>
  );
}
