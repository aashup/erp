/** Thermal receipts filled in on this device (src/lib/thermalTemplateRenderer.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from '../src/lib/thermalTemplateRenderer.ts';

// Nested the way the built-in templates are (ThermalTemplateController.php)
const template = `{{-- Customer --}}{{#if customer_name}}<b>{{customer_name}}</b>
  {{#if customer_gstin}}GSTIN {{customer_gstin}}{{/if}}
  {{#if customer_phone}}Ph {{customer_phone}}{{/if}}
end{{/if}} Subtotal {{subtotal}}`;
const sale = {
  invoice_number: 'OFFLINE-1', invoice_date: '2026-12-30T11:00:00Z', total_amount: 688.4, taxable_amount: 688.4,
  cgst_total: 17.21, sgst_total: 17.21, igst_total: 0, grand_total: 723, balance_due: 0, lines: [],
};
const print = (invoice, html = template) =>
  render(html, { ...sale, ...invoice }, { name: 'Shop' }, { paperSize: '2inch' }).replace(/\s+/g, ' ').trim();

test('a receipt shows only the customer details it has', () => {
  assert.equal(print({}), 'Subtotal 688.40');
  assert.equal(print({ party: { name: 'Asha' } }), '<b>Asha</b> end Subtotal 688.40');
  assert.equal(print({ party: { name: 'Asha', phone: '98' } }), '<b>Asha</b> Ph 98 end Subtotal 688.40');
  assert.equal(print({ party: { name: 'Asha', gstin: '27A' } }), '<b>Asha</b> GSTIN 27A end Subtotal 688.40');
});

test('a bill saved offline without total_amount still has a subtotal', () => {
  assert.equal(print({ total_amount: undefined }), 'Subtotal 688.40');
});

test('a receipt prints the saved round-off, and an unrounded bill to the paisa', () => {
  const html = '{{#if round_off}}{{round_off}} {{/if}}{{grand_total}}';
  assert.equal(print({ grand_total: '879.00', round_off: '-0.28' }, html), '-0.28 879.00');
  assert.equal(print({ grand_total: '879.28', round_off: '0.00' }, html), '879.28');
});

test('a large block, such as an embedded logo, and CSS braces are kept', () => {
  const logo = `<style>a { color: red }</style>${'x{'.repeat(200_000)}`;
  assert.equal(print({}, `{{#if company_name}}${logo}{{/if}}`), logo);
});
