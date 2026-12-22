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

/** A one-file zip whose contents are deflated, saying it unpacks to `says` bytes. */
async function deflatedZip(name: string, data: Uint8Array<ArrayBuffer>, says = data.length): Promise<Blob> {
  const packed = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const zip = new Uint8Array(await (await makeZip([{ name, data: packed }])).arrayBuffer());
  const v = new DataView(zip.buffer);
  const dir = v.getUint32(zip.length - 6, true);
  v.setUint16(8, 8, true);
  v.setUint16(dir + 10, 8, true);
  v.setUint32(dir + 16, crc32(data), true);
  v.setUint32(dir + 24, says, true);
  return new Blob([zip]);
}

test('a compressed file reads back', async () => {
  const data = new Uint8Array(100_000).fill(65);
  const [entry] = await readZip(await deflatedZip('a.txt', data));
  assert.equal(entry.size, data.length);
  assert.deepEqual(new Uint8Array(await (await entry.read()).arrayBuffer()), data);
});

test('a file that unpacks to more than the zip says is stopped', async () => {
  const [entry] = await readZip(await deflatedZip('a.txt', new Uint8Array(20_000_000), 1000));
  assert.equal(entry.size, 1000);
  await assert.rejects(entry.read(), /damaged/);
});
