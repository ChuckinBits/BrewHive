import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustCrop, cropForRatio, cropPixels, fitSize, formatBytes, isWhole, shapeRatio } from './photos.ts';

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

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test('the biggest crop of a shape, in the middle', () => {
  assert.deepEqual(cropForRatio(null, 4000, 3000), { x: 0, y: 0, w: 1, h: 1 });
  const sq = cropForRatio(1, 4000, 3000);
  assert.ok(near(sq.w, 0.75) && near(sq.h, 1) && near(sq.x, 0.125), JSON.stringify(sq));
  const tall = cropForRatio(3 / 4, 4000, 3000);
  assert.ok(near(tall.w * 4000, 2250) && near(tall.h, 1), JSON.stringify(tall));
  const wide = cropForRatio(4 / 3, 3000, 4000);
  assert.ok(near(wide.w, 1) && near(wide.h * 4000, 2250) && near(wide.y, (1 - 2250 / 4000) / 2), JSON.stringify(wide));
  assert.equal(shapeRatio('original', 3000, 4000), 0.75);
  assert.equal(shapeRatio('free', 3000, 4000), null);
});

test('dragging a crop', () => {
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  // An edge, free
  const lefted = adjustCrop(whole, 'w', 400, 0, 4000, 3000, null);
  assert.ok(near(lefted.x, 0.1) && near(lefted.w, 0.9));
  // Can't leave the photo, or get too small
  assert.deepEqual(adjustCrop(whole, 'e', 500, 0, 4000, 3000, null), whole);
  const tiny = adjustCrop(whole, 'se', -5000, -5000, 4000, 3000, null);
  assert.ok(near(tiny.w * 4000, 300) && near(tiny.h * 3000, 300), 'at least a tenth of the shorter side: ' + JSON.stringify(tiny));
  // Moving stays inside
  const half = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  const moved = adjustCrop(half, 'move', 5000, -100, 4000, 3000, null);
  assert.ok(near(moved.x, 0.5) && near(moved.y, 0.25 - 100 / 3000) && near(moved.w, 0.5));
  // A corner with a shape keeps it, and the opposite corner stays
  const sq = cropForRatio(1, 4000, 3000); // 3000 × 3000 at x 500
  const smaller = adjustCrop(sq, 'se', -1000, -200, 4000, 3000, 1);
  assert.ok(near(smaller.w * 4000, 2000) && near(smaller.h * 3000, 2000), 'square still: ' + JSON.stringify(smaller));
  assert.ok(near(smaller.x, sq.x) && near(smaller.y, 0), 'top left stays');
  const bigger = adjustCrop(smaller, 'nw', -3000, 0, 4000, 3000, 1);
  assert.ok(near(bigger.w * 4000, bigger.h * 3000) && bigger.x >= 0 && bigger.y >= -1e-9, 'grows only as far as fits: ' + JSON.stringify(bigger));
  assert.ok(near(bigger.x + bigger.w, smaller.x + smaller.w) && near(bigger.y + bigger.h, smaller.y + smaller.h), 'bottom right stays');
});

test('crops in pixels', () => {
  assert.deepEqual(cropPixels({ x: 0.125, y: 0, w: 0.75, h: 1 }, 4000, 3000), { sx: 500, sy: 0, sw: 3000, sh: 3000 });
  assert.deepEqual(cropPixels({ x: 0, y: 0, w: 1, h: 1 }, 10, 10), { sx: 0, sy: 0, sw: 10, sh: 10 });
  assert.ok(isWhole(null) && isWhole({ x: 0, y: 0, w: 1, h: 1 }) && !isWhole({ x: 0.1, y: 0, w: 0.9, h: 1 }));
});
