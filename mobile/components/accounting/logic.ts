import { dateToUtcIso, formatCurrency, fyDateBounds, toNumber } from '@/lib/utils';
import type { FinancialYear, Voucher } from '@/types';
import { msg, tr } from '@/i18n';

/** Sums are done in whole paise, so totals carry no floating point dust. */
export const paise = (n: number | string | null | undefined) => Math.round(Number(n ?? 0) * 100);
export const sum = <T,>(rows: T[], amount: (row: T) => number | string) => rows.reduce((t, r) => t + paise(amount(r)), 0) / 100;

/** Positive balances are debits. */
export const drCr = (n: number) => (paise(n) === 0 ? formatCurrency(0) : `${formatCurrency(Math.abs(n))} ${n > 0 ? tr('Dr') : tr('Cr')}`);
/** Amounts against the normal side of a report are bracketed. */
export const signed = (n: number) => (paise(n) < 0 ? `(${formatCurrency(Math.abs(n))})` : formatCurrency(Math.abs(n)));

/** Ledger report rows carry raw UTC database times with no zone, in a form not every JS engine reads. */
export function rowDate(value: string): string {
  const t = value.replace(' ', 'T');
  return t.length === 10 || /(Z|[+-]\d\d:?\d\d)$/i.test(t) ? t : `${t}Z`;
}

/**
 * Financial year dates are stored either as typed or shifted to UTC (a day early in India),
 * depending on where the year was created. Accept a date that fits either way.
 */
export function inFinancialYear(date: string, fy: FinancialYear): boolean {
  const { start, end } = fyDateBounds(fy);
  return [date, new Date(dateToUtcIso(date)).toISOString().slice(0, 10)].some((d) => d >= start && d <= end);
}

/** The web's PAY-/REC-YYYYMMDD-… with part of the document's UUID, as its 4 random digits could repeat between phones. */
export function receiptNumber(type: 'payment' | 'receipt', id: string, today: string): string {
  return `${type === 'payment' ? 'PAY' : 'REC'}-${today.replace(/-/g, '')}-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/** Null unless the text is a positive amount with at most two decimals. */
export function readAmount(text: string): number | null {
  const clean = text.replace(/,/g, '').trim();
  const n = toNumber(clean);
  return /^\d*\.?\d{0,2}$/.test(clean) && n > 0 ? n : null;
}

export const MODES = [
  { value: 'cash', label: msg('Cash') }, { value: 'bank', label: msg('Bank transfer') }, { value: 'cheque', label: msg('Cheque') }, { value: 'upi', label: msg('UPI') }, { value: 'other', label: msg('Other') },
];

// ── Vouchers ─────────────────────────────────────────────────────────────────

export type EntryType = 'contra' | 'payment' | 'receipt' | 'journal';
export const VOUCHER_LABEL: Record<Voucher['voucher_type'], string> = {
  contra: msg('Contra'), payment: msg('Payment'), receipt: msg('Receipt'), journal: msg('Journal'), sales: msg('Sales'), purchase: msg('Purchase'), payroll: msg('Payroll'),
};

export interface EntryLine { key: string; ledger_id: string; side: 'dr' | 'cr'; amount: string; narration: string }
export interface VoucherLineInput { ledger_id: string; debit: number; credit: number; narration?: string | null }

/** Payment: credit the bank or cash account, debit each line. Receipt: the other way round. */
export function voucherLines(type: EntryType, accountId: string, lines: EntryLine[]): VoucherLineInput[] {
  const single = type === 'payment' || type === 'receipt';
  const rows = lines.map((l) => {
    const amount = readAmount(l.amount) ?? 0;
    const debit = single ? type === 'payment' : l.side === 'dr';
    return { ledger_id: l.ledger_id, debit: debit ? amount : 0, credit: debit ? 0 : amount, narration: l.narration.trim() || null };
  });
  if (!single) return rows;
  const total = sum(rows, (r) => r.debit + r.credit);
  return [{ ledger_id: accountId, debit: type === 'receipt' ? total : 0, credit: type === 'payment' ? total : 0 }, ...rows];
}

// ── Report trees ─────────────────────────────────────────────────────────────

export const TYPES = [
  { type: 'asset', label: msg('Assets') }, { type: 'liability', label: msg('Liabilities') }, { type: 'equity', label: msg('Equity') },
  { type: 'income', label: msg('Income') }, { type: 'expense', label: msg('Expenses') },
] as const;

export interface TreeRow { account_id: string; name: string; parent_id: string | null; is_group: boolean }
/** `totals` of a group add up every ledger under it. */
export interface TreeNode<R extends TreeRow> { row: R; children: TreeNode<R>[]; totals: number[] }

export function buildTree<R extends TreeRow>(rows: R[], amounts: (row: R) => number[]): TreeNode<R>[] {
  const ids = new Set(rows.map((r) => r.account_id));
  const childrenOf = new Map<string | null, R[]>();
  for (const r of rows) {
    // The API leaves out inactive and deleted groups. Their ledgers still count in its totals, so show them at the top level
    const parent = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), r]);
  }
  const sorted = (id: string | null) => (childrenOf.get(id) ?? [])
    .sort((a, b) => Number(b.is_group) - Number(a.is_group) || a.name.localeCompare(b.name));
  const node = (row: R): TreeNode<R> => {
    const children = row.is_group ? sorted(row.account_id).map(node) : [];
    const own = amounts(row).map((n) => Number(n));
    return { row, children, totals: row.is_group ? own.map((_, i) => sum(children, (c) => c.totals[i])) : own };
  };
  return sorted(null).map(node);
}

export const hasActivity = <R extends TreeRow>(n: TreeNode<R>): boolean => n.totals.some((t) => paise(t) !== 0) || n.children.some(hasActivity);

export interface FlatNode<R extends TreeRow> { node: TreeNode<R>; depth: number }
/** The rows on screen. Without `expanded`, every row (for printing). */
export function flatten<R extends TreeRow>(nodes: TreeNode<R>[], hideZero: boolean, expanded?: Set<string>, depth = 0): FlatNode<R>[] {
  return nodes.filter((n) => !hideZero || hasActivity(n)).flatMap((node) => [
    { node, depth },
    ...(!expanded || expanded.has(node.row.account_id) ? flatten(node.children, hideZero, expanded, depth + 1) : []),
  ]);
}

export const groupIds = <R extends TreeRow>(nodes: TreeNode<R>[]): string[] =>
  nodes.flatMap((n) => (n.row.is_group ? [n.row.account_id, ...groupIds(n.children)] : []));

// ── Printing ─────────────────────────────────────────────────────────────────

export const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface PrintRow { cells: (string | number)[]; bold?: boolean; indent?: number }
export interface PrintDoc { title: string; subtitle?: string; head: string[]; rows: PrintRow[]; /** Leading left-aligned columns; the rest are amounts. */ textColumns: number }

export function reportHtml({ title, subtitle, head, rows, textColumns }: PrintDoc, company: string): string {
  const cell = (tag: string, v: string | number, i: number, indent = 0) =>
    `<${tag} style="text-align:${i < textColumns ? 'left' : 'right'}${i === 0 && indent ? `;padding-left:${6 + indent * 14}px` : ''}">${escapeHtml(v)}</${tag}>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
body{font-family:sans-serif;font-size:11px;margin:24px}h1,h2,p{text-align:center;margin:2px}h1{font-size:16px}h2{font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{padding:4px 6px;border-bottom:1px solid #ddd}thead{display:table-header-group}tr{page-break-inside:avoid}
</style></head><body><h1>${escapeHtml(company)}</h1><h2>${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p>
<table><thead><tr>${head.map((h, i) => cell('th', h, i)).join('')}</tr></thead><tbody>${rows.map((r) =>
    `<tr${r.bold ? ' style="font-weight:bold"' : ''}>${r.cells.map((c, i) => cell('td', c, i, r.indent)).join('')}</tr>`).join('')}</tbody></table></body></html>`;
}
