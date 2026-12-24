// The keys behind sync and backup. Everything is encrypted on the device with the account's data key,
// 32 random bytes the server never sees. The server does keep copies of it, each locked with something
// it doesn't have: the recovery key, or for ten minutes a code that links another device.
// docs/sync.md has the details.

import { fromBase64Url, sha256, toBase64Url } from './shortLink.ts';

/** Digits and capitals without I, L, O and U, which are easy to misread (Crockford's base32). */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const VERSION = 1;
const IV_BYTES = 12;
const RECOVERY_BYTES = 16;
const RECOVERY_CHARS = 28;
const LINK_CHARS = 12;
/** A link code is short enough to type, so each guess at one is made slow. */
const LINK_ROUNDS = 600_000;

const utf8 = (text: string) => new TextEncoder().encode(text);
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const inFours = (text: string) => text.match(/.{1,4}/g)!.join(' ');

/** What was typed or pasted, without spaces, and with letters that aren't used read as the digits they look like. */
const typed = (text: string) => text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

/** The first 12 bits of the key's SHA-256, so a mistyped key is noticed before it's tried. */
async function checkBits(bytes: Uint8Array<ArrayBuffer>): Promise<number> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return (hash[0] << 4) | (hash[1] >> 4);
}

/** A new recovery key, as it's shown: 28 characters in fours, the last ones a check. */
export async function newRecoveryKey(): Promise<string> {
  const bytes = randomBytes(RECOVERY_BYTES);
  let value = 0n;
  for (const b of bytes) value = (value << 8n) | BigInt(b);
  value = (value << 12n) | BigInt(await checkBits(bytes));
  let text = '';
  for (let i = 0; i < RECOVERY_CHARS; i++) {
    text = LETTERS[Number(value & 31n)] + text;
    value >>= 5n;
  }
  return inFours(text);
}

/** The key's bytes, or null when it's mistyped or isn't one. */
export async function readRecoveryKey(text: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const chars = typed(text);
  if (chars.length !== RECOVERY_CHARS || [...chars].some((c) => !LETTERS.includes(c))) return null;
  let value = 0n;
  for (const c of chars) value = (value << 5n) | BigInt(LETTERS.indexOf(c));
  const check = Number(value & 4095n);
  value >>= 12n;
  const bytes = new Uint8Array(RECOVERY_BYTES);
  for (let i = RECOVERY_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(value & 255n);
    value >>= 8n;
  }
  return (await checkBits(bytes)) === check ? bytes : null;
}

/** A code that links one device, as it's shown: 12 characters in fours. */
export const newLinkCode = (): string => inFours([...randomBytes(LINK_CHARS)].map((b) => LETTERS[b & 31]).join(''));

/** The code in what was typed, or null when it can't be one. */
export function readLinkCode(text: string): string | null {
  const chars = typed(text);
  return chars.length === LINK_CHARS && [...chars].every((c) => LETTERS.includes(c)) ? chars : null;
}

export const newDataKey = (): Uint8Array<ArrayBuffer> => randomBytes(32);
/** What a device shows the server to say which one it is. The server keeps only its hash. */
export const newDeviceToken = (): string => toBase64Url(randomBytes(32));

/** What the server's given to find a locked data key, and the key that opens it. */
export interface Opener {
  /** Sent once, to get the locked copy. The server keeps only its hash. */
  token: string;
  hash: string;
  key: CryptoKey;
}

async function openerFrom(secret: Uint8Array<ArrayBuffer>, use: string): Promise<Opener> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (what: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(`brewhive ${use} ${what} 1`) });
  const token = toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(from('token'), base, 256)));
  return { token, hash: await sha256(token), key: await crypto.subtle.deriveKey(from('key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
}

/** Null when it's mistyped. */
export async function recoveryOpener(recoveryKey: string): Promise<Opener | null> {
  const bytes = await readRecoveryKey(recoveryKey);
  return bytes && openerFrom(bytes, 'recovery');
}

/** Null when it can't be a code. Slow on purpose: up to a second or so on an older phone. */
export async function linkOpener(code: string): Promise<Opener | null> {
  const chars = readLinkCode(code);
  if (!chars) return null;
  const base = await crypto.subtle.importKey('raw', utf8(chars), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8('brewhive link a device 1'), iterations: LINK_ROUNDS }, base, 256);
  return openerFrom(new Uint8Array(bits), 'link');
}

/** A version byte, 12 random bytes, then the locked rest. It only opens again with the same `about`. */
async function lockRaw(key: CryptoKey, plain: BufferSource, about: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = randomBytes(IV_BYTES);
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(about) }, key, plain));
  const out = new Uint8Array(1 + IV_BYTES + locked.length);
  out[0] = VERSION;
  out.set(iv, 1);
  out.set(locked, 1 + IV_BYTES);
  return out;
}
async function openRaw(key: CryptoKey, bytes: Uint8Array<ArrayBuffer>, about: string): Promise<Uint8Array<ArrayBuffer>> {
  if (bytes[0] !== VERSION) throw new Error('Locked by a newer BrewHive.');
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 1 + IV_BYTES), additionalData: utf8(about) }, key, bytes.subarray(1 + IV_BYTES)));
}

const lockBytes = async (key: CryptoKey, plain: Uint8Array<ArrayBuffer>, about: string): Promise<string> => toBase64Url(await lockRaw(key, plain, about));
const openBytes = async (key: CryptoKey, data: string, about: string): Promise<Uint8Array<ArrayBuffer>> => openRaw(key, fromBase64Url(data), about);

export const lockDataKey = (dataKey: Uint8Array<ArrayBuffer>, opener: Opener): Promise<string> => lockBytes(opener.key, dataKey, 'data key');
export const openDataKey = (wrapped: string, opener: Opener): Promise<Uint8Array<ArrayBuffer>> => openBytes(opener.key, wrapped, 'data key');

/** Locks and names records with the data key. */
export interface RecordKeys {
  /** The name a record has on the server, which says nothing about it: not its id, nor what kind it is. */
  nameOf(key: string): Promise<string>;
  /** Tied to its name, so the server can't hand back one record as another. */
  lock(name: string, value: unknown): Promise<string>;
  open(name: string, data: string): Promise<unknown>;
  /** The same for a photo's JPEG, with a key of its own and as bytes. */
  lockPhoto(name: string, jpeg: ArrayBuffer): Promise<ArrayBuffer>;
  openPhoto(name: string, locked: ArrayBuffer): Promise<ArrayBuffer>;
}

export async function recordKeys(dataKey: Uint8Array<ArrayBuffer>): Promise<RecordKeys> {
  const base = await crypto.subtle.importKey('raw', dataKey, 'HKDF', false, ['deriveKey']);
  const from = (use: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(`brewhive sync ${use} 1`) });
  const locker = await crypto.subtle.deriveKey(from('records'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const photoLocker = await crypto.subtle.deriveKey(from('photos'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const namer = await crypto.subtle.deriveKey(from('names'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  return {
    nameOf: async (key) => toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', namer, utf8(key))).subarray(0, 16)),
    lock: (name, value) => lockBytes(locker, utf8(JSON.stringify(value)), name),
    open: async (name, data) => JSON.parse(new TextDecoder().decode(await openBytes(locker, data, name))),
    lockPhoto: async (name, jpeg) => (await lockRaw(photoLocker, jpeg, name)).buffer,
    openPhoto: async (name, locked) => (await openRaw(photoLocker, new Uint8Array(locked), name)).buffer,
  };
}
