import { applyItem, emptyLine, invoiceTotals, isInterState, linesError } from '@/lib/invoice';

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

test('problems are named', () => {
  expect(linesError([], [])).toBe('Add at least one item');
  const line = applyItem(emptyLine('g'), item, 'purchase', false);
  expect(linesError([line], [item], { batchRequired: true })).toBe('Item 1: choose a batch');
  expect(linesError([{ ...line, quantity: '' }], [item])).toBe('Item 1: enter a quantity');
});
