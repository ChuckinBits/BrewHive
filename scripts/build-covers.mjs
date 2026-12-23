// Draws the pictures chats show for public links (server/src/covers.ts): one for each icon in each of its
// colors. Run it after changing an icon or the book, then commit the file:
//
//   npm run build:covers
//
// The cover can be any color, so each picture is drawn with a black one and a white one. The difference is
// how much of the cover's color shows at each pixel, and the server fills it in (server/src/book.ts).

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { FLAVOR_COLORS, joinIcon } from '../src/icons/flavorColors.ts';
import { FLAVORS } from '../src/icons/flavors.ts';
import { bookBody } from '../server/src/book.ts';

const SIZE = 400;
const icons = FLAVORS.flatMap((f) => (FLAVOR_COLORS[f.id] ?? [{ id: null }]).map((c) => joinIcon(f.id, c.id)));
// The book, from 14,17 to 83,125 on its canvas, in the middle of a square.
const svg = (icon, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="-14 9 124 124"><rect x="-14" y="9" width="124" height="124" fill="#F6EAD6"/>${bookBody([icon], color)}</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
const draw = async (icon, color) =>
  Buffer.from(
    await page.evaluate(
      async ([markup, size]) => {
        const image = new Image();
        image.src = 'data:image/svg+xml,' + encodeURIComponent(markup);
        await image.decode();
        const ctx = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, size, size);
        let text = '';
        for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192));
        return btoa(text);
      },
      [svg(icon, color), SIZE],
    ),
    'base64',
  );

/** Each pixel's color and share of the cover's, in 256 or fewer: close ones become the one there's most of. */
function reduce(dark, light) {
  const counts = new Map();
  const keys = new Uint32Array(SIZE * SIZE);
  for (let i = 0; i < keys.length; i++) {
    const p = i * 4;
    const share = Math.max(0, Math.round((light[p] + light[p + 1] + light[p + 2] - dark[p] - dark[p + 1] - dark[p + 2]) / 3));
    keys[i] = ((dark[p] << 24) | (dark[p + 1] << 16) | (dark[p + 2] << 8) | share) >>> 0;
    counts.set(keys[i], (counts.get(keys[i]) ?? 0) + 1);
  }
  const common = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([key]) => key);
  for (let step = 4; ; step += 2) {
    const buckets = new Map();
    const bucket = (key) => [24, 16, 8, 0].map((s) => Math.round(((key >>> s) & 255) / step)).join();
    for (const key of common) if (!buckets.has(bucket(key))) buckets.set(bucket(key), key);
    if (buckets.size > 256) continue;
    const kept = [...buckets.values()];
    const index = new Map(kept.map((key, i) => [key, i]));
    return { colors: Buffer.from(kept.flatMap((key) => [key >>> 24, (key >>> 16) & 255, (key >>> 8) & 255, key & 255])), at: keys.map((key) => index.get(buckets.get(bucket(key)))) };
  }
}

const lines = [];
for (const icon of icons) {
  const { colors, at } = reduce(await draw(icon, '#000000'), await draw(icon, '#ffffff'));
  const rows = Buffer.alloc(SIZE * (SIZE + 1)); // each row starts with a 0, for no filter
  for (let y = 0; y < SIZE; y++) rows.set(at.subarray(y * SIZE, (y + 1) * SIZE), y * (SIZE + 1) + 1);
  lines.push(`  '${icon}': { colors: '${colors.toString('base64')}', pixels: '${deflateSync(rows, { level: 9 }).toString('base64')}' },`);
}
await browser.close();
const file = new URL('../server/src/covers.ts', import.meta.url);
writeFileSync(file, `// Made by scripts/build-covers.mjs: run \`npm run build:covers\` instead of changing it here.
// For each icon, a picture of its book. \`colors\` is 4 bytes a color: red, green, blue, and how much of the
// cover's color to add. \`pixels\` is the picture's compressed data.

export const COVER_SIZE = ${SIZE};

export const COVERS: Record<string, { colors: string; pixels: string }> = {
${lines.join('\n')}
};
`);
console.log(`${icons.length} pictures`);
