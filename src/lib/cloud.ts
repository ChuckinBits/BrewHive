// Talking to BrewHive Cloud: keeping a recipe there, encrypted unless it's made public, getting one
// back and deleting it.
// Nothing here runs until someone makes, opens or deletes a short link.

import type { ShortLink } from '../db/types.ts';
import { cloudConfig } from './cloudAddress.ts';
import { demoFetch } from './cloudDemo.ts';
import { isDemo } from './demo.ts';
import { idOf, lock, newDeleteCode, newPublicId, newSecret, publicIdIn, sha256, unlock } from './shortLink.ts';

const { address, publicAddress, linkStart } = cloudConfig({ VITE_CLOUD_URL: import.meta.env.VITE_CLOUD_URL, VITE_SHORT_LINK_START: import.meta.env.VITE_SHORT_LINK_START });
const WAIT_MS = 15_000;

const PUBLIC_START = `${publicAddress}/r/`;

export const shortLinkFor = (secret: string): string => linkStart + secret;
export const linkUrl = (link: Pick<ShortLink, 'secret' | 'public'>): string => (link.public ? PUBLIC_START + link.secret : shortLinkFor(link.secret));
/** The public link in some pasted text. Only this BrewHive's own: it can't talk to anyone else's server. */
export const publicLinkIn = (pasted: string): string | null => publicIdIn(pasted, PUBLIC_START.replace('https://', ''));

/** `why` is the server's word for it, or 'offline' or 'unreachable' when there was no answer. */
export class CloudError extends Error {
  readonly why: string;
  constructor(why: string) {
    super(MESSAGES[why] ?? MESSAGES.busy);
    this.why = why;
  }
}

const MESSAGES: Record<string, string> = {
  offline: 'You’re offline. A short link needs the internet, so try again once you’re back online.',
  unreachable: 'BrewHive Cloud can’t be reached right now. Check your internet and try again.',
  insecure: 'Short links need a secure (https) address, and this copy of BrewHive isn’t on one.',
  fast: 'That’s a lot of short links at once. Wait a minute, then try again.',
  full: 'BrewHive Cloud has made all the short links it can today. Try again tomorrow, or share the long link.',
  big: 'This recipe is too big for a short link. Send the recipe file instead.',
  missing: 'This link doesn’t open a recipe.',
  code: 'This device can’t delete that link: its delete code doesn’t match.',
  busy: 'BrewHive Cloud is having trouble right now. Try again in a little while.',
};

async function ask(path: string, options: RequestInit = {}, at = address): Promise<Response> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  let response: Response;
  try {
    // The preview can't reach the internet, so it has a stand-in on the device.
    response = isDemo() ? await demoFetch(path, options) : await fetch(at + path, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(WAIT_MS) });
  } catch {
    throw new CloudError(navigator.onLine === false ? 'offline' : 'unreachable');
  }
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new CloudError(body?.error ?? 'busy');
}

/** Encrypts a recipe's code here, sends it, and gives back what the device keeps to use and delete the link. */
export async function makeShortLink(code: string, about: { version?: number; contents: string }): Promise<ShortLink> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  const secret = newSecret();
  const deleteCode = newDeleteCode();
  const { id, data } = await lock(code, secret);
  await ask('/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, data, deleteHash: await sha256(deleteCode) }) });
  return { secret, deleteCode, madeAt: new Date().toISOString(), ...about };
}

/** Sends a recipe's code as it is, for anyone with the link to read. */
export async function makePublicLink(code: string, about: { version?: number; contents: string }): Promise<ShortLink> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  const link: ShortLink = { secret: newPublicId(), deleteCode: newDeleteCode(), madeAt: new Date().toISOString(), ...about, public: true };
  try {
    // Asked at the address the link will have, so none is made while that address isn't working.
    await ask('/public', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: link.secret, recipe: code, deleteHash: await sha256(link.deleteCode) }) }, publicAddress);
  } catch (e) {
    // It may have got there with only the answer lost, and nobody could delete it later.
    if (e instanceof CloudError && e.why === 'unreachable') await deleteShortLink(link).catch(() => {});
    throw e;
  }
  return link;
}

/** The recipe's code from a public link. */
export async function openPublicLink(id: string): Promise<string> {
  const response = await ask(`/links/${id}`, {}, publicAddress);
  const { data } = (await response.json().catch(() => ({}))) as { data?: string };
  if (typeof data !== 'string') throw new CloudError('busy');
  return data;
}

/** The recipe's code from a short link. */
export async function openShortLink(secret: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  const response = await ask(`/links/${await idOf(secret)}`);
  const { data } = (await response.json().catch(() => ({}))) as { data?: string };
  if (typeof data !== 'string') throw new CloudError('busy');
  return unlock(data, secret);
}

/** Deletes it for everyone. One that's already gone counts as deleted. */
export async function deleteShortLink(link: ShortLink): Promise<void> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  try {
    await ask(`/links/${link.public ? link.secret : await idOf(link.secret)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${link.deleteCode}` } }, link.public ? publicAddress : address);
  } catch (e) {
    if (!(e instanceof CloudError && e.why === 'missing')) throw e;
  }
}
