import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { appFile } from './files.ts';

const base = mkdtempSync(join(tmpdir(), 'brewhive-files-'));
const dir = join(base, 'dist');
mkdirSync(join(dir, 'assets'), { recursive: true });
writeFileSync(join(dir, 'index.html'), '<p>BrewHive</p>');
writeFileSync(join(dir, 'assets', 'index-abc.js'), 'let a;');
writeFileSync(join(dir, '.env.txt'), 'secret');
writeFileSync(join(dir, 'links.db'), 'secret');
writeFileSync(join(base, 'outside.txt'), 'secret');
mkdirSync(join(base, 'dist-other'));
writeFileSync(join(base, 'dist-other', 'a.txt'), 'secret');
const get = (path: string, method = 'GET') => appFile(new Request(`https://brew.example.com${path}`, { method }), dir);

test('the app is at the root, and asked for again each time', async () => {
  for (const path of ['/', '/index.html', '/?a=1']) {
    const r = (await get(path))!;
    assert.equal(await r.text(), '<p>BrewHive</p>');
    assert.match(r.headers.get('content-type')!, /text\/html/);
    assert.equal(r.headers.get('cache-control'), 'no-cache');
  }
});

test('built files are kept by browsers for good', async () => {
  const r = (await get('/assets/index-abc.js'))!;
  assert.match(r.headers.get('content-type')!, /javascript/);
  assert.match(r.headers.get('cache-control')!, /immutable/);
});

test('everything else is left to the rest of the server', async () => {
  for (const path of ['/r/k7Qm2xV9', '/sync/records', '/recipes', '/links/abc', '/assets', '/%E0%A4%A']) assert.equal(await get(path), null, path);
  assert.equal(await get('/', 'POST'), null);
});

test('nothing outside the folder, hidden, or of a kind the app has none of', async () => {
  for (const path of ['/%2e%2e%2foutside.txt', '/..%2foutside.txt', '/..%2fdist-other%2fa.txt', '/assets/..%2f..%2foutside.txt', '/.env.txt', '/links.db', '/index.html%00.txt']) assert.equal(await get(path), null, path);
});
