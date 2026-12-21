import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pngText, withPngText } from './pngText.ts';
import { crc32 } from './zip.ts';

// The smallest PNG: one transparent pixel.
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

test('text goes into a PNG and comes back out, with the picture as it was', () => {
  const out = withPngText(png, 'brewhive-recipe', '1abc-_');
  assert.equal(pngText(out, 'brewhive-recipe'), '1abc-_');
  assert.equal(pngText(out, 'other'), null);
  assert.equal(pngText(png, 'brewhive-recipe'), null);
  // Its header first and its last chunk last, with the new chunk's checksum right.
  assert.deepEqual([...out.subarray(0, 33)], [...png.subarray(0, 33)]);
  assert.deepEqual([...out.subarray(-(png.length - 33))], [...png.subarray(33)]);
  const length = out.length - png.length - 12;
  assert.equal(new DataView(out.buffer).getUint32(33), length);
  assert.equal(new DataView(out.buffer).getUint32(41 + length), crc32(out.subarray(37, 41 + length)));
});

test('anything else is left alone, and a cut-off PNG has no text', () => {
  const other = Uint8Array.from([1, 2, 3]);
  assert.equal(withPngText(other, 'k', 'v'), other);
  assert.equal(pngText(other, 'k'), null);
  assert.equal(pngText(withPngText(png, 'k', 'v'.repeat(50)).subarray(0, 60), 'k'), null);
});
