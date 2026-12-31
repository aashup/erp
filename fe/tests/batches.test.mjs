/** Batch choice and warnings on the sales screens (src/lib/batches.ts, components/ui/BatchSelect.tsx). */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const src = join(import.meta.dirname, '../src');
const vite = await createServer({
  configFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
  resolve: { alias: { '@': src } },
});
after(() => vite.close());
const { batchWarning } = await vite.ssrLoadModule(join(src, 'lib/batches.ts'));
const { BatchSelect } = await vite.ssrLoadModule(join(src, 'components/ui/BatchSelect.tsx'));

const batches = [
  { id: 'b', batch_number: 'AX-1', expiry_date: '2026-05-31T00:00:00.000000Z', current_stock: 120 },
  { id: 'n', batch_number: 'NO-DATE', expiry_date: null, current_stock: 0 },
];
const pill = (batchId) => ({ itemId: 'i', name: 'Pill', batchId });

test('a missing or expired batch is named; a batch is good until the end of its last day', () => {
  assert.equal(batchWarning(pill(null), batches, '2026-05-31'), 'Pill: no batch chosen.');
  assert.equal(batchWarning(pill(''), batches, '2026-05-31'), 'Pill: no batch chosen.');
  assert.equal(batchWarning(pill('b'), batches, '2026-05-31'), null);
  assert.equal(batchWarning(pill('b'), batches, '2026-06-01'), 'Pill: batch AX-1 expired on 31 May 2026.');
  assert.equal(batchWarning(pill('n'), batches, '2026-06-01'), null);
});

test('the batch list shows expiry and stock, with the warning under it', () => {
  const html = renderToStaticMarkup(createElement(BatchSelect, { line: pill('b'), batches, unit: 'vial', saleDate: '2026-06-01', onChange() {} }));
  assert.match(html, /<option value="b" selected="">AX-1 · Exp: 31 May 2026 · 120 vial<\/option>/);
  assert.match(html, /Pill: batch AX-1 expired on 31 May 2026\./);
});
