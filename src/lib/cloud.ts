// Talking to BrewHive Cloud: keeping an encrypted recipe there, getting one back and deleting it.
// Nothing here runs until someone makes, opens or deletes a short link.

import type { ShortLink } from '../db/types.ts';
import { cloudConfig } from './cloudAddress.ts';
import { demoFetch } from './cloudDemo.ts';
import { isDemo } from './demo.ts';
import { idOf, lock, newDeleteCode, newSecret, sha256, unlock } from './shortLink.ts';

const { address, linkStart } = cloudConfig({ VITE_CLOUD_URL: import.meta.env.VITE_CLOUD_URL, VITE_SHORT_LINK_START: import.meta.env.VITE_SHORT_LINK_START });
const WAIT_MS = 15_000;

export const shortLinkFor = (secret: string): string => linkStart + secret;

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

async function ask(path: string, options: RequestInit = {}): Promise<Response> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  let response: Response;
  try {
    // The preview can't reach the internet, so it has a stand-in on the device.
    response = isDemo() ? await demoFetch(path, options) : await fetch(address + path, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(WAIT_MS) });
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
    await ask(`/links/${await idOf(link.secret)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${link.deleteCode}` } });
  } catch (e) {
    if (!(e instanceof CloudError && e.why === 'missing')) throw e;
  }
}
