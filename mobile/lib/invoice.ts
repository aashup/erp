import type { Batch, Company, Item, Party } from '@/types';
import { calcGST, formatDate, round2, toNumber } from './utils';
import { tr } from '@/i18n';

/** A line while it is being typed: numbers are text until saved. */
export interface DraftLine {
  key: string;
  item_id: string;
  godown_id: string;
  batch_id: string;
  quantity: string;
  unit: string;
  conversion_factor: number;
  rate: string;
  discount_percent: string;
  gst_rate: string;
  /** Read from the pack, for a batch that is not saved yet. */
  new_batch?: NewBatch;
}

export interface NewBatch { batch_number: string; manufacturing_date: string; expiry_date: string }

let nextKey = 1;
export const emptyLine = (godownId = ''): DraftLine => ({
  key: String(nextKey++), item_id: '', godown_id: godownId, batch_id: '', quantity: '1', unit: '',
  conversion_factor: 1, rate: '', discount_percent: '', gst_rate: '',
});

/** Different states mean IGST. If either state is missing, the sale counts as local. */
export function isInterState(company?: Pick<Company, 'state_code'> | null, party?: Pick<Party, 'state_code'> | null): boolean {
  return !!company?.state_code && !!party?.state_code && company.state_code !== party.state_code;
}

/** The item's own GST rate. A 0% item stays at 0%. */
export function itemGstRate(item: Item, interState: boolean): number {
  return interState ? Number(item.igst ?? 0) : Number(item.cgst ?? 0) + Number(item.sgst ?? 0);
}

/** Fill a line from the chosen item: the given unit or the default one, price for that side of the trade, GST. */
export function applyItem(line: DraftLine, item: Item, side: 'sale' | 'purchase', interState: boolean, unit?: string | null): DraftLine {
  const named = item.alternate_units?.find((u) => u.unit === unit);
  const alt = named ?? (unit === item.unit ? undefined : item.alternate_units?.find((u) => (side === 'sale' ? u.is_default_sale : u.is_default_purchase)));
  const price = side === 'sale'
    ? alt?.selling_price ?? item.selling_price ?? item.mrp ?? item.purchase_price ?? 0
    : item.purchase_price ?? 0;
  return {
    ...line, item_id: item.id, batch_id: '', new_batch: undefined,
    unit: alt?.unit ?? item.unit, conversion_factor: Number(alt?.conversion_factor ?? 1),
    rate: String(Number(price)), gst_rate: String(itemGstRate(item, interState)),
  };
}

/** One more of a scanned item: on its line if there is one, otherwise a new line. Orders have one line per item. */
export function addScannedLine(lines: DraftLine[], item: Item, scanned: { unit: string | null; batchId?: string; newBatch?: NewBatch }, opts: {
  side: 'sale' | 'purchase'; interState: boolean; godownId: string; onePerItem: boolean;
}): DraftLine[] {
  const { newBatch } = scanned;
  const line: DraftLine = { ...applyItem(emptyLine(opts.godownId), item, opts.side, opts.interState, scanned.unit), batch_id: scanned.batchId ?? '', new_batch: newBatch };
  const same = lines.find((l) => l.item_id === item.id && (opts.onePerItem
    || (l.unit === line.unit && l.batch_id === line.batch_id && l.new_batch?.batch_number === newBatch?.batch_number)));
  if (!same) return [...lines, line];
  const more = line.conversion_factor / (same.conversion_factor || 1);
  return lines.map((l) => (l === same ? { ...l, quantity: String(Math.round((toNumber(l.quantity) + more) * 1000) / 1000) } : l));
}

/** The rate is per base unit, so 2 boxes of 10 at ₹5 is 2 × 10 × 5. */
export function lineTaxable(line: Pick<DraftLine, 'quantity' | 'conversion_factor' | 'rate' | 'discount_percent'>): number {
  return toNumber(line.quantity) * (line.conversion_factor || 1) * toNumber(line.rate) * (1 - toNumber(line.discount_percent) / 100);
}

export function invoiceTotals(lines: DraftLine[], interState: boolean) {
  return lines.reduce((t, line) => {
    const { cgst, sgst, igst } = calcGST(lineTaxable(line), toNumber(line.gst_rate), interState);
    const taxable = round2(lineTaxable(line));
    return {
      taxable: t.taxable + taxable, cgst: t.cgst + cgst, sgst: t.sgst + sgst, igst: t.igst + igst,
      grand: t.grand + taxable + cgst + sgst + igst,
    };
  }, { taxable: 0, cgst: 0, sgst: 0, igst: 0, grand: 0 });
}

/** Returns a message for the first problem, or null when the lines can be saved. */
export function linesError(lines: DraftLine[], items: Item[], opts: { batchRequired?: boolean } = {}): string | null {
  if (!lines.length) return tr('Add at least one item');
  for (const [i, line] of lines.entries()) {
    const n = tr('Item {i}', { i: i + 1 });
    if (!line.item_id) return tr('{n}: choose an item', { n });
    if (!line.godown_id) return tr('{n}: choose a godown', { n });
    if (toNumber(line.quantity) < 0.001) return tr('{n}: enter a quantity', { n });
    if (toNumber(line.rate) < 0) return tr('{n}: the rate cannot be negative', { n });
    const discount = toNumber(line.discount_percent);
    if (discount < 0 || discount > 100) return tr('{n}: discount must be between 0 and 100', { n });
    if (opts.batchRequired && !line.batch_id && items.find((x) => x.id === line.item_id)?.is_batch_tracked) return tr('{n}: choose a batch', { n });
  }
  return null;
}

/** What to ask about before selling these lines: expired batches, and batch items with no batch chosen. */
export function batchWarnings(lines: { item_id: string; batch_id: string | null }[], items: Item[], batches: Batch[], saleDate: string): string[] {
  const warnings = lines.flatMap((line) => {
    const item = items.find((i) => i.id === line.item_id);
    if (!item?.is_batch_tracked) return [];
    if (!line.batch_id) return [tr('{name}: no batch chosen.', { name: item.name })];
    const batch = batches.find((b) => b.id === line.batch_id);
    return batch?.expiry_date && batch.expiry_date.slice(0, 10) < saleDate
      ? [tr('{name}: batch {batch} expired on {date}.', { name: item.name, batch: batch.batch_number, date: formatDate(batch.expiry_date) })] : [];
  });
  return [...new Set(warnings)];
}

/** Lines as the invoice and order endpoints expect them. */
export const linesPayload = (lines: DraftLine[]) => lines.map((l) => ({
  item_id: l.item_id, godown_id: l.godown_id || null, batch_id: l.batch_id || null,
  quantity: toNumber(l.quantity), unit: l.unit || null, conversion_factor: l.conversion_factor || 1,
  rate: toNumber(l.rate), discount_percent: toNumber(l.discount_percent), gst_rate: toNumber(l.gst_rate),
}));
