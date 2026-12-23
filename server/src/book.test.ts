import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, inflateSync } from 'node:zlib';
import { FLAVOR_COLORS, joinIcon } from '../../src/icons/flavorColors.ts';
import { FLAVORS } from '../../src/icons/flavors.ts';
import { bookBody, bookPng, picturePath } from './book.ts';
import { COVERS, COVER_SIZE } from './covers.ts';

/** Reads a PNG's pieces, checking each one's checksum. */
function read(png: Uint8Array) {
  const file = Buffer.from(png);
  assert.equal(file.subarray(0, 8).toString('latin1'), '\x89PNG\r\n\x1a\n');
  const chunks: Record<string, Buffer> = {};
  for (let at = 8; at < file.length; ) {
    const end = at + 8 + file.readUInt32BE(at);
    assert.equal(file.readUInt32BE(end), crc32(file.subarray(at + 4, end)));
    chunks[file.toString('latin1', at + 4, at + 8)] = file.subarray(at + 8, end);
    at = end + 4;
  }
  const pixels = inflateSync(chunks.IDAT);
  assert.equal(pixels.length, COVER_SIZE * (COVER_SIZE + 1));
  assert.ok(Math.max(...new Set(pixels)) < chunks.PLTE.length / 3);
  return (x: number, y: number) => chunks.PLTE.subarray(pixels[y * (COVER_SIZE + 1) + 1 + x] * 3).toString('hex', 0, 3);
}

test('every icon, in each of its colors, has a picture (if not, run npm run build:covers)', () => {
  const icons = FLAVORS.flatMap((f) => (FLAVOR_COLORS[f.id] ?? [{ id: null }]).map((c) => joinIcon(f.id, c.id)));
  assert.deepEqual(Object.keys(COVERS).sort(), [...icons].sort());
  for (const icon of icons) read(bookPng(icon, '4a2a5e')!);
});

test('the cover is the recipe’s own color, and the rest keeps its own', () => {
  for (const color of ['4a2a5e', 'ffffff', '000000', 'e85d75']) {
    const at = read(bookPng('blackberry', color)!);
    assert.equal(at(150, 330), color);
    assert.equal(at(5, 5), 'f6ead6');
    assert.equal(at(142, 165), 'fff4dc');
  }
});

test('a picture’s address says the icon and color, and an unknown icon is Traditional', () => {
  assert.equal(picturePath('apple~red', '#D9B44A'), '/book/apple~red/d9b44a.png');
  assert.equal(picturePath('apple~blue', '#D9B44A'), '/book/apple/d9b44a.png');
  assert.equal(picturePath('<nope>', '#D9B44A'), '/book/traditional/d9b44a.png');
  assert.equal(picturePath(undefined, '#D9B44A'), '/book/traditional/d9b44a.png');
  assert.equal(bookPng('nope', 'd9b44a'), null);
  assert.equal(bookPng('constructor', 'd9b44a'), null);
  assert.equal(bookPng('apple', 'red'), null);
});

test('nothing but known icons and a real color gets into the drawing', () => {
  const bad = '"><script>alert(1)</script>';
  assert.equal(bookBody([bad, bad], bad), bookBody(['traditional', 'traditional'], '#E8A33A'));
});
