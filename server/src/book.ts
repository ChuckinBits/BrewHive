// The book BrewHive draws for a recipe, with its icons and color: as SVG for its page, and as a PNG for
// chats, which don't show SVG. The same drawing as Book in src/components/Vessels.tsx.

import { getFlavor } from '../../src/icons/flavorColors.ts';
import { placeIcons } from '../../src/icons/stack.ts';
import { COVERS, COVER_SIZE } from './covers.ts';

const INK = '#2A1F14';
const HEX = /^#?[0-9a-f]{6}$/i;

/** The book, without its <svg>, on the app's 96 x 132 canvas. Icons and colors it doesn't know become ones it does. */
export function bookBody(icons: string[], color: string): string {
  const cover = HEX.test(color) ? color : '#E8A33A';
  const drawn = placeIcons(icons, 30, 32, 45).map(({ id, x, y, size }) => {
    const flavor = getFlavor(id);
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 48 48" stroke="${INK}" stroke-width="${flavor.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${flavor.body}</svg>`;
  });
  return [
    `<rect x="22" y="24" width="60" height="100" rx="3" fill="#FFF8EA" stroke="${INK}" stroke-width="1.75"/>`,
    '<path d="M78 30V120M74 30V120" stroke="#D9CBB2" stroke-width="1" fill="none"/>',
    `<rect x="14" y="18" width="60" height="106" rx="4" fill="${cover}" stroke="${INK}" stroke-width="2"/>`,
    '<path d="M18 18h5v106h-5a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z" fill="#000000" opacity="0.2"/>',
    `<circle cx="47" cy="60" r="21" fill="#FFF4DC" stroke="${INK}" stroke-width="1.5"/>`,
    ...drawn,
    '<rect x="32" y="93" width="30" height="3.5" rx="1.75" fill="#FFFFFF" opacity="0.6"/>',
    '<rect x="38" y="101" width="18" height="3.5" rx="1.75" fill="#FFFFFF" opacity="0.4"/>',
  ].join('');
}

/** The address of a recipe's picture. It says only an icon and a color, so it's the same for every recipe that has them. */
export const picturePath = (icon: string | undefined, color: string): string => `/book/${getFlavor(icon).id}/${color.slice(1).toLowerCase()}.png`;

let crcTable: Uint32Array | undefined;
function crc(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const unpack = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * The book as a PNG with its main icon, or null for a picture there isn't. Drawing takes longer than a
 * free server gets, so each icon's picture is drawn ahead of time (scripts/build-covers.mjs) and only its
 * list of colors is written here: each is a color, plus how much of the cover's color shows through.
 */
export function bookPng(icon: string, color: string): Uint8Array<ArrayBuffer> | null {
  const cover = Object.hasOwn(COVERS, icon) && COVERS[icon];
  if (!cover || !/^[0-9a-f]{6}$/.test(color)) return null;
  const rgb = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16));
  const colors = unpack(cover.colors);
  const palette = new Uint8Array((colors.length / 4) * 3);
  for (let i = 0; i < colors.length / 4; i++) for (let c = 0; c < 3; c++) palette[i * 3 + c] = Math.min(255, Math.round(colors[i * 4 + c] + (rgb[c] * colors[i * 4 + 3]) / 255));
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, COVER_SIZE);
  view.setUint32(4, COVER_SIZE);
  head.set([8, 3, 0, 0, 0], 8);
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('PLTE', palette), chunk('IDAT', unpack(cover.pixels)), chunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}
