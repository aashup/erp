import { toQR } from 'toqr';
import { msg, tr } from '@/i18n';

export type BarcodeFormat = 'QR' | 'CODE128' | 'CODE39' | 'EAN13' | 'EAN8' | 'UPC';
export const FORMATS: { value: BarcodeFormat; label: string; subtitle: string }[] = [
  { value: 'QR', label: msg('QR code'), subtitle: msg('Any characters') },
  { value: 'CODE128', label: 'CODE 128', subtitle: msg('Letters, digits and symbols') },
  { value: 'CODE39', label: 'CODE 39', subtitle: msg('Uppercase letters and digits') },
  { value: 'EAN13', label: 'EAN-13', subtitle: msg('Exactly 12 digits; the check digit is added') },
  { value: 'EAN8', label: 'EAN-8', subtitle: msg('Exactly 7 digits; the check digit is added') },
  { value: 'UPC', label: 'UPC-A', subtitle: msg('Exactly 11 digits; the check digit is added') },
];

/** Numbered codes, zero-padded to the same length, as on the web's label pages. */
export function buildCodes(prefix: string, start: number, postfix: string, quantity: number): string[] {
  const width = String(start + quantity - 1).length;
  return Array.from({ length: quantity }, (_, i) => `${prefix}${String(start + i).padStart(width, '0')}${postfix}`);
}

/** Widths of the bars and gaps in turn, starting with a bar, in modules (the narrowest bar is 1). */
type Runs = number[];

// Values 0–105 (three each are start codes), then the stop pattern
const CODE128 = ('212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231' +
  '213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311' +
  '112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111' +
  '111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212' +
  '124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232').match(/.{6}/g)!;
const CODE128_STOP = '2331112';

const CODE39: Record<string, string> = {
  0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000', 7: '000100101', 8: '100100100', 9: '001100100',
  A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000', F: '001011000', G: '000001101', H: '100001100', I: '001001100', J: '000011100',
  K: '100000011', L: '001000011', M: '101000010', N: '000010011', O: '100010010', P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110',
  U: '110000001', V: '011000001', W: '111000000', X: '010010001', Y: '110010000', Z: '011010000',
  '-': '010000101', '.': '110000100', ' ': '011000100', '$': '010101000', '/': '010100010', '+': '010001010', '%': '000101010', '*': '010010100',
};

// EAN digits as gap, bar, gap, bar ("L" set). The "G" set is the same read backwards.
const EAN_L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
const EAN13_SETS = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const digits = (s: string) => [...s].map(Number);

export function checkDigit(code: string): number {
  const sum = digits(code).reverse().reduce((t, d, i) => t + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

function ean(left: string, sets: string, right: string): Runs {
  const l = digits(left).map((d, i) => (sets[i] === 'G' ? [...EAN_L[d]].reverse().join('') : EAN_L[d])).join('');
  return digits(`111${l}11111${digits(right).map((d) => EAN_L[d]).join('')}111`);
}

/** The code as printed (with its check digit) and its bars. Throws a message for the user if the format cannot hold it. */
export function encodeBarcode(format: Exclude<BarcodeFormat, 'QR'>, code: string): { text: string; runs: Runs } {
  if (format === 'CODE128') {
    if (!/^[ -~]+$/.test(code)) throw new Error(tr('CODE 128 cannot hold these characters'));
    const values = [104, ...[...code].map((c) => c.charCodeAt(0) - 32)];
    const check = values.reduce((t, v, i) => t + v * (i || 1), 0) % 103;
    return { text: code, runs: digits([...values, check].map((v) => CODE128[v]).join('') + CODE128_STOP) };
  }
  if (format === 'CODE39') {
    if (!/^[0-9A-Z\-. $/+%]+$/.test(code)) throw new Error(tr('CODE 39 holds only capital letters, digits and - . $ / + %'));
    return { text: code, runs: [...`*${code}*`].flatMap((c, i) => [...(i ? [1] : []), ...[...CODE39[c]].map((w) => (w === '1' ? 3 : 1))]) };
  }
  const length = { EAN13: 12, EAN8: 7, UPC: 11 }[format];
  if (!new RegExp(`^\\d{${length}}$`).test(code)) throw new Error(tr('Each code must be exactly {length} digits. This one is “{code}”', { length, code }));
  const full = code + checkDigit(code);
  if (format === 'EAN8') return { text: full, runs: ean(full.slice(0, 4), 'LLLL', full.slice(4)) };
  const thirteen = format === 'UPC' ? `0${full}` : full; // UPC-A is an EAN-13 that starts with 0
  return { text: full, runs: ean(thirteen.slice(1, 7), EAN13_SETS[Number(thirteen[0])], thirteen.slice(7)) };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** @param size width in pixels. A QR code is square, so `height` applies only to barcodes. */
export function labelSvg(format: BarcodeFormat, code: string, size: number, height: number): string {
  let path = '';
  if (format === 'QR') {
    const cells = toQR(code);
    const n = Math.sqrt(cells.length);
    cells.forEach((on, i) => { if (on) path += `M${(i % n) + 4} ${Math.floor(i / n) + 4}h1v1h-1z`; });
    return `<svg viewBox="0 0 ${n + 8} ${n + 8}" style="width:100%;max-width:${size}px" shape-rendering="crispEdges"><path d="${path}"/></svg>`;
  }
  const { runs } = encodeBarcode(format, code);
  let x = 10; // scanners need a blank margin of ten modules
  runs.forEach((w, i) => { if (i % 2 === 0) path += `M${x} 0h${w}v1h-${w}z`; x += w; });
  return `<svg viewBox="0 0 ${x + 10} 1" preserveAspectRatio="none" style="width:100%;max-width:${size}px;height:${height}px" shape-rendering="crispEdges"><path d="${path}"/></svg>`;
}

export function labelsHtml({ format, codes, columns, size, height, showText }: {
  format: BarcodeFormat; codes: string[]; columns: number; size: number; height: number; showText: boolean;
}): string {
  const tags = codes.map((code) => {
    const text = format === 'QR' ? code : encodeBarcode(format, code).text;
    return `<div class="tag">${labelSvg(format, code, size, height)}${showText ? `<div class="text">${escapeHtml(text)}</div>` : ''}</div>`;
  });
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}body{background:#fff;font-family:sans-serif}
.grid{display:grid;grid-template-columns:repeat(${columns},1fr);gap:6px;padding:10px}
.tag{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px;border:1px solid #ccc;page-break-inside:avoid;break-inside:avoid}
.text{font-size:10px;margin-top:4px;word-break:break-all;text-align:center}@page{margin:0.5cm}
</style></head><body><div class="grid">${tags.join('')}</div></body></html>`;
}
