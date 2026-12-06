import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, isZip, makeZip, readZip } from './zip.ts';

const text = async (b: Blob) => new TextDecoder().decode(await b.arrayBuffer());

test('crc32 of a known string', () => {
  assert.equal(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')), 0x414fa339);
  assert.equal(crc32(new Uint8Array()), 0);
});

test('a zip reads back what went in', async () => {
  const photo = new Uint8Array(5000).map((_, i) => (i * 7) % 256);
  const zip = await makeZip([
    { name: 'brewhive-backup.json', data: '{"app":"brewhive","name":"Mjöd"}' },
    { name: 'photos/a.jpg', data: new Blob([photo]) },
    { name: 'photos/empty.jpg', data: new Uint8Array() },
  ]);
  assert.ok(await isZip(zip));
  const entries = await readZip(zip);
  assert.deepEqual(entries.map((e) => e.name), ['brewhive-backup.json', 'photos/a.jpg', 'photos/empty.jpg']);
  assert.equal(await text(await entries[0].read()), '{"app":"brewhive","name":"Mjöd"}');
  assert.deepEqual(new Uint8Array(await (await entries[1].read()).arrayBuffer()), photo);
  assert.equal((await entries[2].read()).size, 0);
});

test('not a zip', async () => {
  assert.equal(await isZip(new Blob(['{"app":"brewhive"}'])), false);
  await assert.rejects(readZip(new Blob(['hello'])), /not a BrewHive backup/);
});

test('a damaged file is refused', async () => {
  const zip = new Uint8Array(await (await makeZip([{ name: 'a.txt', data: 'hello there' }])).arrayBuffer());
  zip[36] ^= 0xff; // 30-byte header and the 5-letter name, then a.txt's contents
  const [entry] = await readZip(new Blob([zip]));
  await assert.rejects(entry.read(), /damaged/);
});
