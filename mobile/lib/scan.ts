import type { Batch, Item } from '@/types';

/** What a barcode, QR code or DataMatrix on a pack says. */
export interface Scan {
  /** The text exactly as read. */
  raw: string;
  /** The code to look the item up by and to remember. Null when it is not the same on every pack. */
  code: string | null;
  names: string[];
  batch: string | null;
  /** YYYY-MM-DD */
  made: string | null;
  expiry: string | null;
}

export const MAX_CODE = 100;

/**
 * The same product number is read with 12, 13 or 14 digits depending on the code and the phone.
 * Keep in step with ItemBarcode::normalize() in the API.
 */
export const normalizeCode = (code: string | null | undefined) => (code ?? '').trim()
  .replace(/^0{6}(?=\d{8}$)/, '').replace(/^0{1,2}(?=\d{12}$)|^0(?=\d{13}$)/, '');

const key = (code: string | null | undefined) => normalizeCode(code).toLowerCase();

const iso = (year: number, month: number, day: number): string | null => {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > last) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};
/** A date without a day means the whole month: made from the 1st, good until the last. */
const monthDate = (year: number, month: number, end: boolean) => iso(year, month, end ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 1);
const fullYear = (year: string) => (year.length === 2 ? 2000 + Number(year) : Number(year));

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Dates as Indian packs print them: 12/2026, DEC-26, 31/12/2026, 31 Dec 2026, 2026-12-31. */
export function parsePackDate(text: string, end: boolean): string | null {
  const t = text.trim().toLowerCase();
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?!\d)/.exec(t);
  if (m) return m[3] ? iso(Number(m[1]), Number(m[2]), Number(m[3])) : monthDate(Number(m[1]), Number(m[2]), end);
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/.exec(t);
  if (m) return iso(fullYear(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/.exec(t);
  if (m) return monthDate(fullYear(m[2]), Number(m[1]), end);
  m = /^(?:(\d{1,2})[-/. ]*)?([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})(?!\d)/.exec(t);
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0;
  if (!m || !month) return null;
  return m[1] ? iso(fullYear(m[3]), month, Number(m[1])) : monthDate(fullYear(m[3]), month, end);
}

const validGtin = (code: string) => {
  const digits = [...code.padStart(14, '0')].map(Number);
  return digits.slice(0, 13).reduce((sum, d, i) => sum + d * (i % 2 ? 1 : 3), digits[13]) % 10 === 0;
};

const gs1Date = (yymmdd: string, end: boolean) => {
  const [year, month, day] = [2000 + Number(yymmdd.slice(0, 2)), Number(yymmdd.slice(2, 4)), Number(yymmdd.slice(4, 6))];
  return day ? iso(year, month, day) : monthDate(year, month, end);
};

/** Fields that always have this many characters. Any other field runs to the separator. */
const FIXED: Record<string, number> = { '00': 18, '01': 14, '02': 14, 11: 6, 12: 6, 13: 6, 15: 6, 16: 6, 17: 6, 20: 2 };

/** The fields of a GS1 code, or null if it is not one. */
function gs1Fields(raw: string): Map<string, string> | null {
  const fields = new Map<string, string>();
  // The same fields as a web address: https://example.com/01/08901234567894/10/ABC?17=261231
  const link = /^https?:\/\/[^/]+\/(?:.*\/)?01\/(\d{8,14})(\/[^?#]*)?(?:\?([^#]*))?/i.exec(raw);
  if (link) {
    const decode = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
    fields.set('01', link[1].padStart(14, '0'));
    const path = (link[2] ?? '').split('/').slice(1);
    for (let i = 0; i + 1 < path.length; i += 2) fields.set(path[i], decode(path[i + 1]));
    for (const pair of (link[3] ?? '').split('&')) { const [ai, v] = pair.split('='); if (v) fields.set(ai, decode(v)); }
    return validGtin(fields.get('01')!) ? fields : null;
  }
  // As printed under the bars: (01)08901234567894(17)261231(10)ABC
  if (/^\(\d{2,4}\)/.test(raw)) {
    for (const m of raw.matchAll(/\((\d{2,4})\)([^(]*)/g)) fields.set(m[1], m[2].trim());
    return fields.has('01') ? fields : null;
  }
  let rest = raw.replace(/^\][A-Za-z]\d/, '').replace(/^\x1d/, '');
  if (!/^01\d{14}/.test(rest) || !validGtin(rest.slice(2, 16))) return null;
  while (rest) {
    const ai = rest.slice(0, 2);
    const length = FIXED[ai];
    if (length) {
      fields.set(ai, rest.slice(2, 2 + length));
      rest = rest.slice(2 + length).replace(/^\x1d/, '');
    } else {
      const end = rest.indexOf('\x1d');
      fields.set(ai, rest.slice(2, end < 0 ? undefined : end));
      rest = end < 0 ? '' : rest.slice(end + 1);
    }
  }
  return fields;
}

/** Labels Indian manufacturers use in QR codes. Each must be followed by a colon or an equals sign. */
const LABELS: [string, string][] = [
  ['code', String.raw`(?:unique\s+)?product\s+(?:identification\s+)?code|unique\s+product\s+id(?:entification)?(?:\s+(?:code|no))?|upic?|gtin`],
  ['brand', String.raw`brand(?:\s*name)?|(?:product|drug|medicine|item)(?:\s*name)?|name\s+of\s+(?:the\s+)?(?:product|drug)|trade\s*name`],
  ['generic', String.raw`(?:proper\s*(?:and|&)\s*)?generic(?:\s*name)?(?:\s+of\s+(?:the\s+)?drug)?`],
  ['batch', String.raw`batch(?:\s*(?:no|number))?|b\.?\s*no|lot(?:\s*(?:no|number))?`],
  ['made', String.raw`(?:mfg|mfd|manufactur(?:e|ing|ed))\.?\s*(?:date|dt|on)?|date\s+of\s+(?:manufactur(?:e|ing)|mfg)|dom`],
  ['expiry', String.raw`exp(?:iry)?\.?\s*(?:date|dt)?|date\s+of\s+expiry|use\s+before|doe`],
  ['other', String.raw`(?:name\s+(?:and|&)\s+address\s+of\s+(?:the\s+)?)?(?:manufacturer|mfr|manufactured\s+by|mfg\.?\s*by|mfd\.?\s*by|marketed\s+by)(?:\s*(?:name|address|name\s*(?:and|&)\s*address))?|address|(?:mfg|manufacturing|drug)?\.?\s*lic(?:en[cs]e)?\.?\s*(?:no|number)?|m\.?\s*l\.?\s*no|mrp|serial(?:\s*(?:no|number))?|s\.?\s*no|composition`],
];

function labelledFields(raw: string): Map<string, string> {
  const pattern = new RegExp(`(?<![a-z0-9])(?:${LABELS.map(([, p], i) => `(?<g${i}>${p})`).join('|')})\\.?\\s*[:=]`, 'gi');
  const found = [...raw.matchAll(pattern)];
  const fields = new Map<string, string>();
  found.forEach((m, n) => {
    const name = LABELS.find((_, i) => m.groups?.[`g${i}`] !== undefined)![0];
    const value = raw.slice(m.index + m[0].length, found[n + 1]?.index).trim().split(/[\n\r|;]/)[0].replace(/^[\s\-]+|[\s,\-]+$/g, '');
    if (value && !fields.has(name)) fields.set(name, value);
  });
  return fields;
}

export function parseScan(text: string): Scan {
  const raw = text.trim();
  const none: Scan = { raw, code: null, names: [], batch: null, made: null, expiry: null };

  const gs1 = gs1Fields(raw);
  if (gs1) {
    const date = (ai: string, end: boolean) => (/^\d{6}$/.test(gs1.get(ai) ?? '') ? gs1Date(gs1.get(ai)!, end) : null);
    return { ...none, code: normalizeCode(gs1.get('01')), batch: gs1.get('10') || null, made: date('11', false), expiry: date('17', true) };
  }
  // Other web addresses may be different on every pack
  if (/^(https?:\/\/|www\.)/i.test(raw)) return none;

  const fields = labelledFields(raw);
  if (fields.size > 1) {
    const code = fields.get('code');
    return {
      ...none,
      code: code && code.length <= MAX_CODE ? normalizeCode(code) : null,
      names: [fields.get('brand'), fields.get('generic')].filter((n): n is string => !!n),
      batch: fields.get('batch') ?? null,
      made: parsePackDate(fields.get('made') ?? '', false), expiry: parsePackDate(fields.get('expiry') ?? '', true),
    };
  }
  // Several values with no labels: which one is the product code is anyone's guess
  const parts = raw.split(/[\n\r|;,\t]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 2) return { ...none, names: parts };
  return { ...none, code: raw.length <= MAX_CODE ? normalizeCode(raw) || null : null };
}

export interface CodeMatch { item: Item; /** The pack the code is printed on, when known. */ unit: string | null }

/** The item with exactly this barcode, else with this SKU. */
export function matchScan(items: Item[], scan: Pick<Scan, 'raw' | 'code'>): CodeMatch | undefined {
  const wanted = new Set([key(scan.raw), key(scan.code)].filter(Boolean));
  for (const item of items) {
    const barcode = item.barcodes?.find((b) => wanted.has(key(b.barcode)));
    if (barcode) return { item, unit: barcode.unit };
  }
  const item = items.find((i) => wanted.has(key(i.sku)));
  return item && { item, unit: null };
}

export const findBatch = (batches: Batch[], itemId: string, number: string | null) => {
  const wanted = number?.trim().toLowerCase();
  return wanted ? batches.find((b) => b.item_id === itemId && b.batch_number.trim().toLowerCase() === wanted) : undefined;
};

/** Words that say little about which medicine it is. */
const COMMON = new Set(['tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps', 'syrup', 'syp', 'suspension', 'injection', 'inj', 'cream', 'gel',
  'ointment', 'drops', 'strip', 'of', 'and', 'the', 'ip', 'bp', 'usp', 'mg', 'mcg', 'ml', 'gm', 'kg', 'new', 'with', 'for']);
/** "Dolo-650mg" is dolo, 650 and mg. */
const words = (text: string) => text.toLowerCase().match(/[a-z]+|\d+(?:\.\d+)?/g) ?? [];
const isNumber = (word: string) => /^\d/.test(word);

/** True for the same word, allowing one wrongly read letter in a longer word. Numbers must be exact. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (isNumber(a) || isNumber(b) || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

/** Items whose name appears in the text, the closest first. Only suggestions: strengths of one brand look alike. */
export function closestItems(items: Item[], texts: string[], limit = 8): Item[] {
  const read = [...new Set(texts.flatMap(words))];
  if (!read.length) return [];
  return items.flatMap((item) => {
    let [found, all, name] = [0, 0, false];
    for (const word of new Set(words(item.name))) {
      const weight = COMMON.has(word) ? 0.5 : isNumber(word) ? 3 : Math.min(word.length, 6);
      all += weight;
      if (!read.some((r) => sameWord(word, r))) continue;
      found += weight;
      name ||= !isNumber(word) && !COMMON.has(word) && word.length > 2;
    }
    return name && found / all >= 0.5 ? [{ item, score: found / all, found }] : [];
  }).sort((a, b) => b.score - a.score || b.found - a.found).slice(0, limit).map((m) => m.item);
}
