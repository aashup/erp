import type { Batch, Company, Item, Party, SalesInvoice } from '@/types';
import type { OutboxEntry } from './outbox';
import { calcGST, calcRoundOff, formatCurrency, formatDate, formatTime, toNumber } from './utils';
import { tr } from '@/i18n';

export interface CartLine {
  key: string;
  item_id: string;
  name: string;
  batch_id: string | null;
  quantity: number;
  unit: string;
  conversion_factor: number;
  /** Per the chosen unit, not per base unit: /pos/checkout does not multiply it by the conversion factor. */
  rate: number;
  discount_percent: number;
  gst_rate: number;
}

export interface Cart {
  lines: CartLine[];
  customer: Party | null;
  interState: boolean;
  notes: string;
}

export const WALK_IN = 'Walk-in Customer';

/** Round to paise the way the database does: 1.005 becomes 1.01, not 1.00. */
export const round2 = (n: number) => Math.round(Number((n * 100).toPrecision(13))) / 100;

/** Units an item can be sold in. An alternate unit's price is stored per base unit. */
export function saleUnits(item: Item) {
  const price = Number(item.selling_price ?? 0);
  return [
    { unit: item.unit, conversion_factor: 1, rate: price },
    ...(item.alternate_units ?? []).filter((u) => u.unit !== item.unit).map((u) => {
      const factor = Number(u.conversion_factor);
      return { unit: u.unit, conversion_factor: factor, rate: round2(Number(u.selling_price ?? price) * factor) };
    }),
  ];
}

/** One more of an item: on its plain line if there is one, otherwise a new line. */
export function addToCart(lines: CartLine[], item: Item, key: string): CartLine[] {
  const same = lines.find((l) => l.item_id === item.id && l.unit === item.unit && !l.batch_id);
  if (same) return lines.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l));
  return [...lines, {
    key, item_id: item.id, name: item.name, batch_id: null, quantity: 1, ...saleUnits(item)[0],
    discount_percent: 0, gst_rate: Number(item.igst ?? 0),
  }];
}

export function lineAmounts(line: CartLine, interState: boolean) {
  const taxable = line.quantity * line.rate * (1 - line.discount_percent / 100);
  const gst = calcGST(taxable, line.gst_rate, interState);
  // The server stores each line in paise and adds those up, so the bill must too
  return {
    taxable: round2(taxable), cgst: round2(gst.cgst), sgst: round2(gst.sgst), igst: round2(gst.igst),
    total: round2(taxable + gst.cgst + gst.sgst + gst.igst),
  };
}

export function cartTotals(lines: CartLine[], interState: boolean) {
  const t = { subtotal: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
  for (const line of lines) {
    const a = lineAmounts(line, interState);
    t.subtotal += line.quantity * line.rate;
    t.taxable += a.taxable; t.cgst += a.cgst; t.sgst += a.sgst; t.igst += a.igst; t.total += a.total;
  }
  const total = round2(t.total);
  return { ...t, total, discount: t.subtotal - t.taxable, ...calcRoundOff(total) };
}

/** What a bill and a held bill have in common. */
export const billPayload = (cart: Cart, godownId: string, now = new Date()) => ({
  party_id: cart.customer?.id ?? null,
  godown_id: godownId,
  is_inter_state: cart.interState,
  invoice_date: now.toISOString(),
  notes: cart.notes,
  lines: cart.lines.map(({ item_id, batch_id, quantity, unit, conversion_factor, rate, discount_percent, gst_rate }) => ({
    item_id, batch_id, quantity, unit, conversion_factor, rate, discount_percent, gst_rate,
  })),
});

export type PayMode = 'cash' | 'upi' | 'card' | 'lend';
export type PayTab = 'cash' | 'upi' | 'card' | 'split' | 'post';
export interface Payment { mode: PayMode; amount: number; reference: string }
export type PaymentBody = { post_payment: true } | { payments: Payment[]; amount_tendered: number; change_amount: number };

export interface PaymentForm {
  tab: PayTab;
  tendered: string;
  references: { upi: string; card: string };
  split: Record<PayMode, string>;
}

export const isRegistered = (party: Pick<Party, 'name'> | null | undefined) => !!party && party.name !== WALK_IN;

export const splitTotal = (split: PaymentForm['split']) => round2(Object.values(split).reduce((s, v) => s + toNumber(v), 0));

/** The payment part of a checkout, or the reason it cannot be taken yet. */
export function buildPayment(form: PaymentForm, net: number, customer: Party | null): { error: string } | { body: PaymentBody } {
  if (net < 1) return { error: tr('The bill comes to ₹0 after rounding, so there is nothing to collect.') };
  const { tab, references } = form;

  if (tab === 'post') {
    return isRegistered(customer) ? { body: { post_payment: true } } : { error: tr('Choose a customer to sell on credit.') };
  }
  if (tab === 'cash') {
    const tendered = round2(toNumber(form.tendered));
    if (tendered < net) return { error: tr('{amount} still to collect', { amount: formatCurrency(net - tendered) }) };
    return { body: { payments: [{ mode: 'cash', amount: net, reference: '' }], amount_tendered: tendered, change_amount: round2(tendered - net) } };
  }
  if (tab !== 'split') {
    return { body: { payments: [{ mode: tab, amount: net, reference: references[tab].trim() }], amount_tendered: net, change_amount: 0 } };
  }

  const payments = (['cash', 'upi', 'card', 'lend'] as const)
    .map((mode) => ({ mode, amount: round2(toNumber(form.split[mode])), reference: mode === 'upi' || mode === 'card' ? references[mode].trim() : '' }))
    .filter((p) => p.amount !== 0);
  if (payments.some((p) => p.amount < 0)) return { error: tr('Amounts cannot be negative.') };
  if (payments.some((p) => p.mode === 'lend') && !isRegistered(customer)) return { error: tr('Choose a customer to lend to.') };
  const left = round2(net - payments.reduce((s, p) => s + p.amount, 0));
  if (left > 0) return { error: tr('{amount} still to collect', { amount: formatCurrency(left) }) };
  if (left < 0) return { error: tr('{amount} more than the bill', { amount: formatCurrency(-left) }) };
  return { body: { payments, amount_tendered: payments.find((p) => p.mode === 'cash')?.amount ?? 0, change_amount: 0 } };
}

/** Handy notes to offer: the exact amount, then the next ₹10, ₹50 and ₹100. */
export const quickAmounts = (net: number) => [...new Set([net, ...[10, 50, 100].map((n) => Math.ceil(net / n) * n)])];

export interface StockBalance { id: string; item_id: string; godown_id: string; batch_id: string | null; quantity: number }

const stockKey = (itemId: string, batchId?: string | null) => (batchId ? `${itemId}:${batchId}` : itemId);

/**
 * Stock in base units, by item and by item and batch: the last synced figures less what was sold
 * on this phone and has not reached the server, including bills the server refused.
 */
export function stockInGodown(balances: StockBalance[], outbox: OutboxEntry[], godownId: string): Map<string, number> {
  const stock = new Map<string, number>();
  const add = (itemId: string, batchId: string | null | undefined, quantity: number) => {
    for (const key of new Set([stockKey(itemId), stockKey(itemId, batchId)])) stock.set(key, (stock.get(key) ?? 0) + quantity);
  };
  for (const b of balances) if (b.godown_id === godownId) add(b.item_id, b.batch_id, Number(b.quantity));
  for (const entry of outbox) {
    if (entry.kind !== 'pos-checkout' && entry.kind !== 'sales-invoice') continue;
    const payload = entry.payload as { godown_id?: string; lines?: (Partial<CartLine> & { item_id: string; godown_id?: string | null })[] };
    for (const l of payload.lines ?? []) {
      if ((l.godown_id ?? payload.godown_id) === godownId) add(l.item_id, l.batch_id, -Number(l.quantity) * Number(l.conversion_factor ?? 1));
    }
  }
  return stock;
}

/** The stock left for a line's item (or batch) when the cart needs more than that, otherwise null. */
export function shortage(line: CartLine, lines: CartLine[], stock: Map<string, number>): number | null {
  const have = stock.get(stockKey(line.item_id, line.batch_id)) ?? 0;
  const need = lines
    .filter((l) => l.item_id === line.item_id && (!line.batch_id || l.batch_id === line.batch_id))
    .reduce((s, l) => s + l.quantity * l.conversion_factor, 0);
  return need > have + 1e-6 ? have : null;
}

export const batchStock = (stock: Map<string, number>, batch: Pick<Batch, 'id' | 'item_id'>) => stock.get(stockKey(batch.item_id, batch.id)) ?? 0;

/** 12-digit UPC codes arrive with a leading 0 from iPhones. */
const plainCode = (code: string | null) => (code ?? '').trim().toLowerCase().replace(/^0(?=\d{12}$)/, '');

export function findByCode(items: Item[], code: string): Item | undefined {
  const wanted = plainCode(code);
  return wanted ? items.find((i) => plainCode(i.sku) === wanted) : undefined;
}

export function searchItems(items: Item[], text: string, groupId: string): Item[] {
  const q = text.trim().toLowerCase();
  return items.filter((i) => (!groupId || i.item_group_id === groupId)
    && (!q || [i.name, i.sku, i.hsn_code].some((v) => v?.toLowerCase().includes(q))));
}

/** Put a held bill back in the cart. */
export function cartFromHeld(bill: SalesInvoice, newKey: () => string): Cart {
  return {
    customer: isRegistered(bill.party) ? bill.party! : null,
    interState: !!bill.is_inter_state,
    notes: bill.notes ?? '',
    lines: (bill.lines ?? []).map((l) => ({
      key: newKey(), item_id: l.item_id, name: l.item?.name ?? 'Item', batch_id: l.batch_id ?? null,
      quantity: Number(l.quantity), unit: l.unit ?? l.item?.unit ?? '', conversion_factor: Number(l.conversion_factor ?? 1),
      rate: Number(l.rate), discount_percent: Number(l.discount_percent), gst_rate: Number(l.gst_rate),
    })),
  };
}

export const escapeHtml = (text: unknown) =>
  String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type CheckoutPayload = ReturnType<typeof billPayload> & { round_off: number } & PaymentBody;

const MODE_LABEL: Record<PayMode, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', lend: 'On credit' };

/** A slip for a bill that is still only on this phone, so has no invoice number. */
export function provisionalSlipHtml(bill: CheckoutPayload, opts: {
  company?: Partial<Company> | null; customer?: string | null; itemName: (id: string) => string; widthMm: number;
}): string {
  const e = escapeHtml;
  const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const row = (label: string, value: number) => `<tr><td colspan="3">${label}</td><td class="r">${money(value)}</td></tr>`;
  const lines = bill.lines.map((l) => ({ ...l, key: '', name: opts.itemName(l.item_id) }));
  const t = cartTotals(lines, bill.is_inter_state);
  const paid = 'payments' in bill
    ? bill.payments.map((p) => row(MODE_LABEL[p.mode], p.amount)).join('') + (bill.change_amount ? row('Cash given', bill.amount_tendered) + row('Change', bill.change_amount) : '')
    : row('On credit', t.netPayable);
  const { company } = opts;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { margin: 0; size: ${opts.widthMm}mm auto; }
body { font-family: monospace; font-size: 11px; margin: 0; padding: 2mm; }
h3, p { margin: 2px 0; text-align: center; } .note { border: 1px solid #000; padding: 3px; font-weight: bold; }
table { width: 100%; border-collapse: collapse; } td, th { padding: 1px 2px; text-align: left; vertical-align: top; }
.r { text-align: right; } .top td { border-top: 1px dashed #000; } .total td { border-top: 1px solid #000; font-weight: bold; }
</style></head><body>
<h3>${e(company?.name ?? '')}</h3>
${[company?.address, company?.phone && `Ph: ${company.phone}`, company?.gstin && `GSTIN: ${company.gstin}`].filter(Boolean).map((x) => `<p>${e(x)}</p>`).join('')}
<p class="note">Provisional - invoice number pending</p>
<p>${e(formatDate(bill.invoice_date, 'en-IN'))}, ${e(formatTime(bill.invoice_date, 'en-IN'))}</p>
<p>${e(opts.customer ?? WALK_IN)}</p>
<table><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amt</th></tr>
${lines.map((l) => `<tr><td>${e(l.name)}</td><td class="r">${e(l.quantity)} ${e(l.unit)}</td><td class="r">${money(l.rate)}</td><td class="r">${money(lineAmounts(l, bill.is_inter_state).taxable)}</td></tr>`).join('\n')}
<tr class="top"><td colspan="3">Taxable</td><td class="r">${money(t.taxable)}</td></tr>
${bill.is_inter_state ? row('IGST', t.igst) : row('CGST', t.cgst) + row('SGST', t.sgst)}
${t.roundOff ? row('Round off', t.roundOff) : ''}
<tr class="total"><td colspan="3">TOTAL</td><td class="r">&#8377;${money(t.netPayable)}</td></tr>
${paid}</table>
<p>Your tax invoice will follow. Thank you!</p>
</body></html>`;
}

/** A WhatsApp message with the bill's public link, addressed to the customer when a phone number is known. */
export function whatsAppUrl(bill: SalesInvoice, apiBase: string): string {
  const digits = bill.party?.phone?.replace(/\D/g, '') ?? '';
  const phone = digits.length === 10 ? `91${digits}` : digits.length === 11 && digits.startsWith('0') ? `91${digits.slice(1)}`
    : digits.length === 12 && digits.startsWith('91') ? digits : '';
  const text = [
    `*Invoice ${bill.invoice_number}*`,
    isRegistered(bill.party) ? `Customer: ${bill.party!.name}` : null,
    `Amount: ${formatCurrency(calcRoundOff(Number(bill.grand_total)).netPayable)}`,
    `Date: ${formatDate(bill.invoice_date, 'en-IN')}`,
    bill.share_token ? `\nView and download the invoice:\n${apiBase}/api/v1/public/invoices/${bill.share_token}` : null,
    '\nThank you for your business!',
  ].filter(Boolean).join('\n');
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
