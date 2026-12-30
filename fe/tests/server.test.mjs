/** The part of the desktop app that answers the window's requests (electron/main/server.ts). */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHandler, normalizeServerUrl } from '../electron/main/server.ts';

const root = mkdtempSync(join(tmpdir(), 'erp-server-'));
const distDir = join(root, 'dist');
mkdirSync(join(distDir, 'assets'), { recursive: true });
writeFileSync(join(root, 'secret.json'), '{}');
writeFileSync(join(distDir, 'index.html'), '<html><script>start()</script></html>');
writeFileSync(join(distDir, 'assets/app.js'), 'app()');

const handler = (fetch) => createHandler({ distDir, serverUrl: () => 'https://erp.example', fetch });
const files = handler(() => assert.fail('no request expected'));

test('serves the app, and index.html for its screens', async () => {
  const js = await files(new Request('app://erp/assets/app.js'));
  assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal(await js.text(), 'app()');
  const page = await files(new Request('app://erp/sales/invoices'));
  assert.match(await page.text(), /start\(\)/);
  const hash = createHash('sha256').update('start()').digest('base64');
  assert.ok(page.headers.get('content-security-policy').includes(`script-src 'self' 'sha256-${hash}'`));
});

test('never serves files outside the app', async () => {
  for (const path of ['..%2fsecret.json', '%2e%2e/secret.json', 'assets/..%2f..%2fsecret.json', 'missing.js']) {
    assert.equal((await files(new Request(`app://erp/${path}`))).status, 404, path);
  }
  assert.equal((await files(new Request('app://other/index.html'))).status, 404);
});

test('sends API requests to the chosen server', async () => {
  let sent;
  const answer = await handler(async (url, init) => {
    sent = { url, init };
    return new Response('{"ok":1}', { status: 422, headers: { 'Content-Encoding': 'gzip', 'X-Test': 'yes' } });
  })(new Request('app://erp/api/v1/parties?page=2', {
    method: 'POST', body: '{"name":"राम"}', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
  }));
  assert.equal(sent.url, 'https://erp.example/api/v1/parties?page=2');
  assert.equal(sent.init.headers.get('authorization'), 'Bearer t');
  assert.equal(new TextDecoder().decode(sent.init.body), '{"name":"राम"}');
  assert.equal(answer.status, 422);
  assert.equal(answer.headers.get('content-encoding'), null);
  assert.equal(answer.headers.get('x-test'), 'yes');
  assert.deepEqual(await answer.json(), { ok: 1 });
});

test('a server that cannot be reached is a network error, not an answer', async () => {
  const answer = await handler(async () => { throw new Error('offline'); })(new Request('app://erp/api/v1/items'));
  assert.equal(answer.type, 'error');
});

test('accepts only server addresses that are safe to sign in to', () => {
  assert.equal(normalizeServerUrl(' erp.example.com/ '), 'https://erp.example.com');
  assert.equal(normalizeServerUrl('http://192.168.1.10:8000/api'), 'http://192.168.1.10:8000');
  assert.equal(normalizeServerUrl('http://localhost:8000'), 'http://localhost:8000');
  for (const bad of ['http://erp.example.com', 'http://192.168.1.10.evil.com', 'https://a:b@erp.example.com', 'ftp://x', 'file:///etc', '']) {
    assert.equal(normalizeServerUrl(bad), null, bad);
  }
});
