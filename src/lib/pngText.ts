// A line of text kept inside a PNG, in one of the format's own text chunks: how a card image carries
// its recipe. Apps that remake pictures (Instagram, most chats) drop it; the file itself keeps it.

import { crc32 } from './zip.ts';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const nameAt = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

export const isPng = (bytes: Uint8Array): boolean => SIGNATURE.every((b, i) => bytes[i] === b);

/** Where the chunks are: each one's name, and where its data starts and ends. */
function* chunks(bytes: Uint8Array): Generator<{ name: string; start: number; end: number }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = SIGNATURE.length;
  while (at + 12 <= bytes.length) {
    const start = at + 8;
    const end = start + view.getUint32(at);
    if (end + 4 > bytes.length) return;
    yield { name: nameAt(bytes, at + 4), start, end };
    at = end + 4;
  }
}

/** The PNG with `text` (plain ASCII) kept in it under `key`, right after its header. */
export function withPngText(png: Uint8Array<ArrayBuffer>, key: string, text: string): Uint8Array<ArrayBuffer> {
  const header = isPng(png) ? chunks(png).next().value : undefined;
  if (!header) return png;
  const body = latin(`tEXt${key}\0${text}`);
  const chunk = new Uint8Array(body.length + 8);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  view.setUint32(body.length + 4, crc32(body));
  const cut = header.end + 4;
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, cut));
  out.set(chunk, cut);
  out.set(png.subarray(cut), cut + chunk.length);
  return out;
}

/** The text kept under `key`, or null. */
export function pngText(png: Uint8Array, key: string): string | null {
  if (!isPng(png)) return null;
  for (const { name, start, end } of chunks(png)) {
    if (name !== 'tEXt') continue;
    const split = png.indexOf(0, start);
    if (split < start || split >= end) continue;
    const decoder = new TextDecoder('latin1');
    if (decoder.decode(png.subarray(start, split)) === key) return decoder.decode(png.subarray(split + 1, end));
  }
  return null;
}
