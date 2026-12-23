// Short links (docs/recipe-format.md). A link carries 16 random bytes after the #, and both
// the address its recipe is kept at and the key that opens it are worked out from them. The server is
// given the address, and can't work back from it to the key. A public link isn't encrypted: it ends with
// the address itself.

import type { ShortLink } from '../db/types.ts';

const SECRET = '[A-Za-z0-9_-]{22}';
const VERSION = 1;
const IV_BYTES = 12;

export const toBase64Url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromBase64Url = (code: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** What a public link ends with: 8 letters and digits, without the ones that look alike in print (0 O o, 1 I l). */
const PUBLIC_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const PUBLIC_ID = new RegExp(`^[${PUBLIC_CHARS}]{8}$`);

/** Too many to guess your way to one (about 10^14), so a public link still only reaches people it's given to. */
export function newPublicId(): string {
  let id = '';
  while (id.length < 8) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // The last few values would make some characters likelier than others.
    if (byte < 256 - (256 % PUBLIC_CHARS.length)) id += PUBLIC_CHARS[byte % PUBLIC_CHARS.length];
  }
  return id;
}

const random = (bytes: number) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
export const newSecret = (): string => random(16);
/** Shows whoever has it made the link. Not worked out from the link, as anyone it's sent to has that. */
export const newDeleteCode = (): string => random(24);

export const sha256 = async (text: string): Promise<string> => toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

/** The address its recipe is kept at, and its key. */
async function keysOf(secret: string): Promise<{ id: string; key: CryptoKey }> {
  const base = await crypto.subtle.importKey('raw', fromBase64Url(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (use: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(use) });
  return {
    id: toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(from('brewhive link id 1'), base, 128))),
    key: await crypto.subtle.deriveKey(from('brewhive link key 1'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
}

export const idOf = async (secret: string): Promise<string> => (await keysOf(secret)).id;

/** A recipe's code (recipeShare.ts) locked with the link's key: a version byte, 12 random bytes, then the rest. */
export async function lock(code: string, secret: string): Promise<{ id: string; data: string }> {
  const { id, key } = await keysOf(secret);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  // The code's first character, then its base64 as the bytes it stands for: a quarter smaller.
  const packed = fromBase64Url(code.slice(1));
  const plain = new Uint8Array(1 + packed.length);
  plain[0] = code.charCodeAt(0);
  plain.set(packed, 1);
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(1 + IV_BYTES + locked.length);
  out[0] = VERSION;
  out.set(iv, 1);
  out.set(locked, 1 + IV_BYTES);
  return { id, data: toBase64Url(out) };
}

/** The recipe's code back again. Throws when it was changed, or isn't this link's. */
export async function unlock(data: string, secret: string): Promise<string> {
  const { key } = await keysOf(secret);
  const bytes = fromBase64Url(data);
  if (bytes[0] !== VERSION) throw new Error('This recipe was shared from a newer BrewHive. Reload to update yours, then try again.');
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 1 + IV_BYTES) }, key, bytes.subarray(1 + IV_BYTES)));
  return String.fromCharCode(plain[0]) + toBase64Url(plain.subarray(1));
}

/** The short link in some pasted text, by its secret: brewhive.app/r/#…, one from a copy hosted elsewhere, or as the app's own address has it. */
export function secretIn(pasted: string): string | null {
  return new RegExp(`(?:/#|#/s/)(${SECRET})(?![A-Za-z0-9_-])`).exec(pasted)?.[1] ?? null;
}

/** The public link in some pasted text, by its id, when it starts where this BrewHive's do. */
export function publicIdIn(pasted: string, start: string): string | null {
  const at = pasted.indexOf(start);
  const id = at < 0 ? '' : (/^[A-Za-z0-9]*/.exec(pasted.slice(at + start.length))?.[0] ?? '');
  return PUBLIC_ID.test(id) ? id : null;
}

/** What a link was made for: the same recipe and choices give the same one. A batch's share id changes each time, so it's left out. */
export async function contentsOf(shared: object): Promise<string> {
  return (await sha256(JSON.stringify({ ...shared, id: '' }))).slice(0, 22);
}

/** "2 short links" from recipes and batches, for More. */
export const countLinks = (records: { shortLinks?: ShortLink[] }[]): number => records.reduce((n, r) => n + (r.shortLinks?.length ?? 0), 0);

/** What Share lets through, for the Cloud sheet. Only what the recipe has, and could go along, is given. */
export function contentsText(has: { steps?: boolean; notes?: boolean; name?: boolean }): string {
  const words = { steps: 'steps', notes: 'your notes', name: 'your name' };
  const list = (on: boolean, last: string) => {
    const w = (['steps', 'notes', 'name'] as const).filter((k) => has[k] === on).map((k) => words[k]);
    return w.length > 1 ? `${w.slice(0, -1).join(', ')} ${last} ${w.at(-1)}` : (w[0] ?? '');
  };
  const [on, off] = [list(true, 'and'), list(false, 'or')];
  if (on) return `It has what you chose in Share: ${on}${off ? `, but not ${off}` : ''}.`;
  return off ? `It has the recipe, but not ${off}, as you chose in Share.` : 'It has the recipe as you see it in Share.';
}
