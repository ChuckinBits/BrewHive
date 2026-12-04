import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, formatBytes } from './photos.ts';

test('photos are drawn at their quality', () => {
  assert.deepEqual(fitSize(4032, 3024, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(fitSize(3024, 4032, 2048), { width: 1536, height: 2048 });
  assert.deepEqual(fitSize(1200, 900, 1600), { width: 1200, height: 900 }, 'never made bigger');
  assert.deepEqual(fitSize(4032, 3024, null), { width: 4032, height: 3024 }, 'Full: as taken');
  const big = fitSize(8064, 6048, null);
  assert.ok(big.width * big.height <= 16_000_000 && big.width > 4500, 'Full stops at 16 megapixels: ' + JSON.stringify(big));
});

test('sizes for people', () => {
  assert.equal(formatBytes(240 * 1024), '240 KB');
  assert.equal(formatBytes(100), '1 KB');
  assert.equal(formatBytes(2.1 * 1024 * 1024), '2.1 MB');
  assert.equal(formatBytes(62.4 * 1024 * 1024), '62 MB');
});
