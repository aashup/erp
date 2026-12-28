import type { Company, ThermalTemplate } from '@/types';

export const MAX_TEMPLATE = 102400; // the API's limit
export const paperLabel = (size: ThermalTemplate['paper_size']) => (size === '3inch' ? '3 inch (80mm)' : '2 inch (58mm)');

export const starterTemplate = (size: ThermalTemplate['paper_size']) => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: monospace; font-size: 10px; width: ${size === '3inch' ? '80mm' : '58mm'}; margin: 0 auto; padding: 8px; }
  .center { text-align: center; }
  .row { display: flex; justify-content: space-between; margin: 2px 0; }
  .total { border-top: 1px solid #000; font-weight: bold; font-size: 12px; padding-top: 3px; }
</style>
</head>
<body>
  <div class="center"><b>{{company_name}}</b></div>
  {{#if company_gstin}}<div class="center">GSTIN: {{company_gstin}}</div>{{/if}}
  {{#if company_phone}}<div class="center">Ph: {{company_phone}}</div>{{/if}}
  <div class="row"><span>{{invoice_number}}</span><span>{{invoice_date_formatted}}</span></div>
  {{#if customer_name}}<div>{{customer_name}}</div>{{/if}}
  {{items_table}}
  <div class="row"><span>Subtotal</span><span>{{subtotal}}</span></div>
  {{gst_summary}}
  <div class="row"><span>Round off</span><span>{{round_off}}</span></div>
  <div class="row total"><span>Total</span><span>&#8377;{{grand_total}}</span></div>
  <div class="center">Thank you!</div>
</body>
</html>`;

const SAMPLE_LINES = [{ name: 'Product A', qty: 5, rate: 1000, total: 5900 }, { name: 'Product B', qty: 5, rate: 1000, total: 5900 }];
const cell = (text: string | number, align: string, bold = '') => `<td style="text-align:${align};padding:2px;font-size:9px;${bold}">${text}</td>`;
const itemsTable = `<table style="width:100%;border-collapse:collapse;margin:10px 0"><thead><tr style="border-bottom:1px dashed #000">${
  cell('Item', 'left', 'font-weight:bold')}${cell('Qty', 'center', 'font-weight:bold')}${cell('Rate', 'right', 'font-weight:bold')}${cell('Total', 'right', 'font-weight:bold')}</tr></thead><tbody>${
  SAMPLE_LINES.map((l) => `<tr>${cell(l.name, 'left', 'font-weight:bold')}${cell(l.qty, 'center')}${cell(l.rate, 'right')}${cell(l.total, 'right')}</tr>`).join('')}</tbody></table>`;
const gstSummary = `<div style="margin:10px 0;border-top:1px dashed #000;padding-top:5px">${
  ['CGST', 'SGST'].map((t) => `<div style="display:flex;justify-content:space-between;font-size:9px"><span>${t}:</span><span>900</span></div>`).join('')}</div>`;

/** Fill an unsaved template with a made-up bill, by the same rules as the server's ThermalTemplateRenderer. */
export function previewTemplate(html: string, company?: Partial<Company> | null): string {
  const values: Record<string, string> = {
    company_name: company?.name ?? 'Your Company', company_gstin: company?.gstin ?? '', company_address: company?.address ?? '',
    company_phone: company?.phone ?? '', company_email: company?.email ?? '',
    invoice_number: 'INV-0001', invoice_date: '2026-04-01', invoice_date_formatted: '01/04/2026',
    customer_name: 'ABC Trading Company', customer_gstin: '27AABCT1234H1Z0', customer_address: '123 Main Street', customer_city: 'Mumbai', customer_phone: '9876543210',
    subtotal: '10,000.00', subtotal_raw: '10000', cgst_total: '900.00', cgst_total_raw: '900', sgst_total: '900.00', sgst_total_raw: '900',
    igst_total: '0.00', igst_total_raw: '0', round_off: '0.00', round_off_raw: '0', grand_total: '11,800.00', grand_total_raw: '11800',
    balance_due: '11,800.00', balance_due_raw: '11800', amount_in_words: 'Eleven Thousand Eight Hundred Rupees And Zero Paisa Only',
    items_table: itemsTable, items_list: itemsTable, gst_summary: gstSummary,
  };
  const falsy = new Set(['igst_total', 'round_off', 'round_off_raw']);
  // Only these can be tested with {{#if}}; anything else counts as empty
  const testable = /^(company_|customer_|cgst_total$|sgst_total$|igst_total$|round_off|balance_due)/;
  let out = html.replace(/\{\{--[\s\S]*?--\}\}/g, '');
  for (let previous = ''; previous !== out;) {
    previous = out;
    out = out.replace(/\{\{#if\s+(\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, name: string, content: string) => (testable.test(name) && !falsy.has(name) && values[name] ? content : ''));
  }
  // An unknown {{name}} is printed as typed, as on a real bill
  return out.replace(/\{\{(\w+)\}\}/g, (token, name: string) => values[name] ?? token);
}
