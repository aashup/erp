import { useQueryClient } from '@tanstack/react-query';
import { useRefreshMasters } from '@/components/inventory/masters';
import type { Tone } from '@/components/ui';
import { errorMessage, isOffline } from '@/lib/axios';
import { emptyLine, linesError, type DraftLine } from '@/lib/invoice';
import { toNumber } from '@/lib/utils';
import type { Item, PurchaseInvoice, PurchaseInvoiceLine, PurchaseOrder } from '@/types';
import { msg, tr } from '@/i18n';

export const ORDER_STATUS: Record<PurchaseOrder['status'], { label: string; tone: Tone }> = {
  draft: { label: msg('Draft'), tone: 'neutral' },
  confirmed: { label: msg('Confirmed'), tone: 'primary' },
  partially_received: { label: msg('Partially received'), tone: 'warning' },
  received: { label: msg('Received'), tone: 'success' },
  cancelled: { label: msg('Cancelled'), tone: 'danger' },
};

export const INVOICE_STATUS: Record<PurchaseInvoice['status'], { label: string; tone: Tone }> = {
  draft: { label: msg('Draft'), tone: 'neutral' },
  confirmed: { label: msg('Confirmed'), tone: 'success' },
  cancelled: { label: msg('Cancelled'), tone: 'danger' },
};

/** "10.000" from the API reads as 10. */
export const qty = (n: number | string | null | undefined) => String(toNumber(n));

export const round = (n: number, places: number) => Math.round((n + Number.EPSILON) * 10 ** places) / 10 ** places;

/** Purchases change stock, accounts and the dashboard too, so everything on screen is reloaded, with the new stock. */
export function useRefresh() {
  const queryClient = useQueryClient();
  const refreshMasters = useRefreshMasters();
  return () => { queryClient.invalidateQueries(); refreshMasters(); };
}

/** For actions the server cannot recognise as a repeat: after a timeout they may have been done. */
export const onceError = (e: unknown) => isOffline(e)
  ? tr('Cannot reach the server. If the connection dropped while saving, this may already be saved: check before trying again.')
  : errorMessage(e);

/** Orders are stored in base units: the API has no unit on an order line. */
export const orderLinesPayload = (lines: DraftLine[]) => lines.map((l) => ({
  item_id: l.item_id, quantity: round(toNumber(l.quantity) * (l.conversion_factor || 1), 3),
  rate: toNumber(l.rate), discount_percent: toNumber(l.discount_percent), gst_rate: toNumber(l.gst_rate),
}));

/** Order lines have no godown, so don't ask for one. */
export const orderLinesError = (lines: DraftLine[], items: Item[]) =>
  linesError(lines.map((l) => ({ ...l, godown_id: '-' })), items);

export function draftLines(invoice: PurchaseInvoice): DraftLine[] {
  return (invoice.lines ?? []).map((l) => ({
    ...emptyLine((l as PurchaseInvoiceLine & { godown_id?: string | null }).godown_id ?? invoice.godown_id ?? ''),
    item_id: l.item_id, batch_id: l.batch_id ?? '', quantity: qty(l.quantity), unit: l.unit ?? l.item?.unit ?? '',
    conversion_factor: Number(l.conversion_factor ?? 1), rate: qty(l.rate), discount_percent: qty(l.discount_percent), gst_rate: qty(l.gst_rate),
  }));
}

/** How alike two names are, 0 to 1: shared words over all words. Same rule as the web. */
export function fuzzyScore(a: string, b: string): number {
  const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean));
  const [x, y] = [words(a), words(b)];
  if (!x.size || !y.size) return 0;
  return [...x].filter((w) => y.has(w)).length / new Set([...x, ...y]).size;
}

/** The closest name, or '' when nothing is close enough to suggest. */
export function bestMatch(name: string, rows: { id: string; name: string }[]): string {
  let best = { id: '', score: 0 };
  for (const r of rows) {
    const score = fuzzyScore(name, r.name);
    if (score > best.score) best = { id: r.id, score };
  }
  return best.score >= 0.4 ? best.id : '';
}
