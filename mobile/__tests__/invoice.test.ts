import { applyItem, batchWarnings, emptyLine, invoiceTotals, isInterState, linesError } from '@/lib/invoice';

const item = { id: 'i', unit: 'pcs', igst: 18, cgst: 9, sgst: 9, selling_price: 5, mrp: 6, purchase_price: 4, is_batch_tracked: true,
  alternate_units: [{ unit: 'box', conversion_factor: 10, selling_price: null, is_default_sale: true, is_default_purchase: false }] } as any;

test('rate is per base unit, with discount and split GST', () => {
  const line = { ...applyItem(emptyLine('g'), item, 'sale', false), quantity: '2', discount_percent: '10' };
  expect(line).toMatchObject({ unit: 'box', conversion_factor: 10, rate: '5', gst_rate: '18' });
  const t = invoiceTotals([line], false);
  expect(t.taxable).toBeCloseTo(90); expect(t.cgst).toBeCloseTo(8.1); expect(t.igst).toBe(0); expect(t.grand).toBeCloseTo(106.2);
  expect(invoiceTotals([line], true).igst).toBeCloseTo(16.2);
});

test('0% items stay untaxed, purchases use the purchase price', () => {
  const line = applyItem(emptyLine('g'), { ...item, igst: 0, cgst: 0, sgst: 0 }, 'purchase', true);
  expect(line).toMatchObject({ gst_rate: '0', rate: '4', unit: 'pcs' });
});

test('state decides inter-state; a missing one means local', () => {
  expect(isInterState({ state_code: '27' }, { state_code: '29' })).toBe(true);
  expect(isInterState({ state_code: '27' }, { state_code: null })).toBe(false);
  expect(isInterState({ state_code: null }, { state_code: '29' })).toBe(false);
});

test('expired and missing batches are named once each; a batch is good until the end of its last day', () => {
  const pill = { ...item, name: 'Pill' };
  const batches = [{ id: 'b', item_id: 'i', batch_number: 'AX-1', expiry_date: '2026-05-31T00:00:00.000000Z' }] as any;
  const line = { item_id: 'i', batch_id: 'b' };
  expect(batchWarnings([line, line], [pill], batches, '2026-06-01')).toEqual(['Pill: batch AX-1 expired on 31 May 2026.']);
  expect(batchWarnings([line], [pill], batches, '2026-05-31')).toEqual([]);
  expect(batchWarnings([{ item_id: 'i', batch_id: '' as any }], [pill], batches, '2026-05-31')).toEqual(['Pill: no batch chosen.']);
  expect(batchWarnings([{ item_id: 'i', batch_id: null }], [{ ...pill, is_batch_tracked: false }], batches, '2026-06-01')).toEqual([]);
});

test('problems are named', () => {
  expect(linesError([], [])).toBe('Add at least one item');
  const line = applyItem(emptyLine('g'), item, 'purchase', false);
  expect(linesError([line], [item], { batchRequired: true })).toBe('Item 1: choose a batch');
  expect(linesError([{ ...line, quantity: '' }], [item])).toBe('Item 1: enter a quantity');
});
