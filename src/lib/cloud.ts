// Talking to BrewHive Cloud: keeping a recipe there, encrypted unless it's made public, getting one
// back and deleting it.
// Nothing here runs until someone makes, opens or deletes a short link.

import type { Like, ShortLink } from '../db/types.ts';
import { cloudConfig } from './cloudAddress.ts';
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
  /** Why a recipe can't be listed, in a few words. Only on those. */
  readonly title?: string;
  constructor(why: string, about: { what?: string; where?: string } = {}) {
    const refusal = refusalText(why, about);
    super(refusal?.text ?? MESSAGES[why] ?? MESSAGES.busy);
    this.why = why;
    this.title = refusal?.title;
  }
}

const PLACES: Record<string, string> = { name: 'the name', style: 'the style', by: 'your name', ingredients: 'the ingredients', steps: 'the steps', notes: 'the notes', based: 'the recipe it’s based on' };
const CONTACTS: Record<string, string> = { web: 'a web address', email: 'an email address', phone: 'a phone number' };

/** What the server's filter (server/src/filter.ts) says, and what to do about it. A link keeps the recipe as it was, so a changed one needs a new link. */
function refusalText(why: string, { what = '', where = '' }: { what?: string; where?: string }): { title: string; text: string } | null {
  const place = PLACES[where] ?? 'the recipe';
  if (why === 'contact') return { title: `There’s ${CONTACTS[what] ?? 'a web address'} in ${place}`, text: 'Public Recipes can’t have web addresses, emails or phone numbers. Take it out, then list it again from Share.' };
  if (why === 'word') return { title: `A word in ${place} can’t be listed`, text: 'Change it, then list it again from Share.' };
  if (why === 'thin') return { title: 'It needs a little more to be listed', text: 'Add at least two ingredients with amounts, and a step. Steps has to be on in What’s included too. Then list it again from Share.' };
  if (why === 'abv') return { title: 'Its ABV doesn’t look right', text: 'Check the target gravities or ABV, then list it again from Share.' };
  if (why === 'copy') return { title: 'This recipe is already listed', text: 'The same one was listed before. If that was you, take it off the list first, under BrewHive Cloud Sharing on the recipe.' };
  if (why === 'off') return { title: 'This recipe can’t be listed', text: 'It was taken off Public Recipes after a report.' };
  return null;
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
  fastlikes: 'That’s a lot of taps at once. Wait a minute, then try again.',
  manylikes: 'This recipe has had many likes from your network lately, so it can’t take another for now.',
  nolikes: 'This recipe isn’t taking new likes right now.',
  listfull: 'Public Recipes has taken all the new recipes it can today. Try again tomorrow.',
  busy: 'BrewHive Cloud is having trouble right now. Try again in a little while.',
};

async function ask(path: string, options: RequestInit = {}, at = address): Promise<Response> {
  if (!globalThis.crypto?.subtle) throw new CloudError('insecure');
  let response: Response;
  try {
    // The preview can't reach the internet, so it has a stand-in on the device. The app is built without it.
    response = !import.meta.env.PROD && isDemo() ? await (await import('./cloudDemo.ts')).demoFetch(path, options) : await fetch(at + path, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(WAIT_MS) });
  } catch {
    throw new CloudError(navigator.onLine === false ? 'offline' : 'unreachable');
  }
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: string; what?: string; where?: string } | null;
  throw new CloudError(body?.error ?? 'busy', body ?? {});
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
export const openPublicLink = async (id: string): Promise<string> => (await openPublic(id)).code;
/** With how many like it, or null when it isn't in Public Recipes. */
export async function openPublic(id: string): Promise<{ code: string; likes: number | null }> {
  const response = await ask(`/links/${id}`, {}, publicAddress);
  const { data, likes } = (await response.json().catch(() => ({}))) as { data?: string; likes?: number };
  if (typeof data !== 'string') throw new CloudError('busy');
  return { code: data, likes: typeof likes === 'number' ? likes : null };
}

async function askLikes(id: string, options: RequestInit = {}): Promise<number> {
  const response = await ask(`/links/${id}/like`, options, publicAddress);
  const { likes } = (await response.json().catch(() => ({}))) as { likes?: number };
  if (typeof likes !== 'number') throw new CloudError('busy');
  return likes;
}
/** How many like a public recipe, or null when it isn't listed or there's no answer: nice to know, and no more. */
export const likesOf = (id: string): Promise<number | null> => askLikes(id).catch(() => null);
/** Likes it, or takes that back, and gives how many like it now. */
export const sendLike = ({ id, code }: Like, on: boolean): Promise<number> => askLikes(id, { method: on ? 'POST' : 'DELETE', headers: { Authorization: `Bearer ${code}` } });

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

/** Tells the server a public recipe was added, for its owner's counts. Only which one is sent, and it's fine if it doesn't arrive. */
export const countAdded = (id: string): Promise<void> => ask(`/links/${id}/added`, { method: 'POST' }, publicAddress).then(() => {}, () => {});

/** Whether a public link is in Public Recipes, or was hidden by reports or kept off by whoever runs the server. */
export interface ListingStatus {
  listed: boolean;
  state: 'ok' | 'hidden' | 'cleared' | 'off';
  /** How often it was opened and added while it was listed. */
  views: number;
  added: number;
  likes: number;
}

async function askListing(link: ShortLink, method: string): Promise<ListingStatus> {
  const response = await ask(`/list/${link.secret}`, { method, headers: { Authorization: `Bearer ${link.deleteCode}` } }, publicAddress);
  const { listed, state, views, added, likes } = (await response.json().catch(() => ({}))) as Partial<ListingStatus>;
  return { listed: listed === true, state: state ?? 'ok', views: views ?? 0, added: added ?? 0, likes: likes ?? 0 };
}
export const listingOf = (link: ShortLink): Promise<ListingStatus> => askListing(link, 'GET');
export const setListed = (link: ShortLink, on: boolean): Promise<ListingStatus> => askListing(link, on ? 'POST' : 'DELETE');

/** A recipe as Public Recipes shows it before it's opened. */
export interface PublicRecipe {
  id: string;
  name: string;
  by: string;
  type: string;
  style: string;
  abv: number | null;
  icons: string[];
  color: string;
  likes?: number;
}

export async function searchPublic(search: { q: string; type: string; sort: string; page: number }): Promise<{ recipes: PublicRecipe[]; more: boolean }> {
  const query = new URLSearchParams({ q: search.q, type: search.type, sort: search.sort, page: String(search.page) });
  const response = await ask(`/recipes.json?${query}`, {}, publicAddress);
  const found = (await response.json().catch(() => null)) as { recipes?: PublicRecipe[]; more?: boolean } | null;
  if (!Array.isArray(found?.recipes)) throw new CloudError('busy');
  return { recipes: found.recipes, more: found.more === true };
}

/** Where a public recipe can be reported, on its page. */
export const reportUrl = (id: string): string => `${PUBLIC_START}${id}/report`;
