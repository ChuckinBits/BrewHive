// BrewHive Cloud short links: the requests the server answers. Most links are encrypted: it keeps
// recipes that were locked on someone's device, under an id that says nothing about them, and gives
// them back to whoever asks for that id. It never gets the key: that stays in the part of the link
// after the #, which browsers don't send. A link someone chose to make public isn't encrypted, so the
// server can show its recipe as a page (page.ts), which is also what chats make their previews from.
//
//   POST   /links       { id, data, deleteHash }     keeps an encrypted one (22-character ids)
//   POST   /public      { id, recipe, deleteHash }   keeps a public one (8-character ids)
//   GET    /links/:id                                gives either back: { data }
//   POST   /links/:id/added                          counts a public recipe someone added to their own
//   DELETE /links/:id   Authorization: Bearer <delete code>
//   GET    /r/:id                                    a public recipe, as a page
//   GET    /r/:id/report, POST /r/:id/report         says something's wrong with it
//   GET    /book/:icon/:color.png                    the picture chats show for a recipe
//
// Written with the web's own Request and Response, so it runs on Cloudflare (worker.ts), on Node
// (node.ts), or anywhere else that has them.

import { decodeShared, encodeShared } from '../../src/lib/recipeShare.ts';
import { PUBLIC_ID } from '../../src/lib/shortLink.ts';
import { BEVERAGE_TYPES } from '../../src/db/types.ts';
import { bookPng } from './book.ts';
import { abvOf, gist, refusalOf, searchable } from './filter.ts';
import { REASONS, deletePage, listPage, lookPage, messagePage, recipePage, reportPage, type ListView } from './page.ts';
import type { Counts, Link, LinkStore, ListingState, Search } from './store.ts';

/** The most an encrypted recipe can be: 32 KB. */
export const MAX_BYTES = 32 * 1024;
const MAX_DATA = Math.ceil((MAX_BYTES * 4) / 3);
/** New links a day, from everyone together: well inside a free database's limits. */
export const LINKS_A_DAY = 2000;
export const REPORTS_A_DAY = 200;
export const LISTINGS_A_DAY = 200;
/** Reports, each from its own connection, that take a recipe out of Public Recipes until someone has looked. */
export const HIDE_AT = 3;
/** How long the code that keeps one connection to one report is kept. */
export const REPORTER_DAYS = 30;
const NOTE_MAX = 1000;

const ID = /^[A-Za-z0-9_-]{22}$/;
const HASH = /^[A-Za-z0-9_-]{43}$/;
const DATA = /^[A-Za-z0-9_-]+$/;

export interface LinkServer {
  store: LinkStore;
  /** False when this visitor has made too many links just now. Missing: no limit for each visitor. */
  allow?: (visitor: string) => Promise<boolean>;
  linksADay?: number;
  reportsADay?: number;
  listingsADay?: number;
  /** Tells whoever runs the server that a link was reported. Missing: reports only wait in the database. */
  tell?: (message: string, look?: string) => Promise<void>;
  /** Only the server knows it. Makes the addresses of the private pages, and the codes that count one report for each connection. Missing: neither, and reports don't hide anything. */
  secret?: string;
  /** Where the Add button opens recipes, for a copy of the app hosted elsewhere: 'https://brew.example.com/#/r/'. */
  addStart?: string;
  now?: () => Date;
}

export const HEADERS = {
  // Any BrewHive can open a link, self-hosted ones too. There are no accounts to protect, and the only cookie is a view (viewFor).
  'Access-Control-Allow-Origin': '*',
  // A deleted link has to stop working at once, so nothing on the way keeps a copy.
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });
/** `error` is a word the app has its own message for. */
export const no = (status: number, error: string) => json(status, { error });

const utf8 = (text: string) => new TextEncoder().encode(text);
const base64Url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const sha256 = async (text: string): Promise<string> => base64Url(await crypto.subtle.digest('SHA-256', utf8(text)));

/** A code only someone with the secret can work out, and that says nothing about the text. */
async function codeFor(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64Url(await crypto.subtle.sign('HMAC', key, utf8(text)));
}
/** Different for each recipe, so it doesn't show that one connection reported two of them. */
const reporterCode = (secret: string, link: string, visitor: string) => codeFor(secret, `reporter:${link}:${visitor}`);
const lookPath = async (secret: string, link: string) => `/look/${link}/${await codeFor(secret, `look:${link}`)}`;

/** A page. It runs no scripts and loads nothing, whatever is in the recipe, and search engines are asked to leave it out. */
const page = (status: number, html: string, more: Record<string, string> = {}) =>
  new Response(html, {
    status,
    headers: {
      ...more,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
const gone = () => page(404, messagePage('This link doesn’t open a recipe', 'It may have been deleted, or part of it is missing. Ask whoever sent it for a new one.'));

/** Compares every character, so the time it takes doesn't say how much of a guess was right. */
export function same(a: string, b: string): boolean {
  let different = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return different === 0;
}

/** The body as text, or null once it's past the limit, without reading the rest. */
export async function readUpTo(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Answers one request. `visitor` is only used to limit how fast links are made, and isn't kept. */
export async function handle(request: Request, server: LinkServer, visitor = ''): Promise<Response> {
  try {
    return await answer(request, server, visitor);
  } catch (e) {
    // Such as the database's daily limit. Only the message: never the request, its id or who sent it.
    console.error(e instanceof Error ? e.message : 'Something went wrong');
    if (/^\/(r\/|look\/|recipes$)/.test(new URL(request.url).pathname)) return page(503, messagePage('BrewHive Cloud is having trouble', 'Try again in a little while.'));
    return no(503, 'busy');
  }
}

async function answer(request: Request, server: LinkServer, visitor: string): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...HEADERS, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' },
    });
  }
  if (pathname === '/' && request.method === 'GET') return json(200, { service: 'BrewHive Cloud short links', ok: true });
  if (pathname === '/links') return request.method === 'POST' ? add(request, server, visitor) : no(405, 'method');
  if (pathname === '/public') return request.method === 'POST' ? addPublic(request, server, visitor) : no(405, 'method');
  if (pathname.startsWith('/r/')) return publicPage(request, server, visitor);
  if (pathname.startsWith('/book/')) return picture(request);
  if (pathname === '/recipes' || pathname === '/recipes.json') return publicRecipes(request, server);
  if (pathname.startsWith('/look/')) return look(request, server);
  if (pathname.startsWith('/list/')) return listing(request, server, visitor);
  const addedId = /^\/links\/([^/]+)\/added$/.exec(pathname)?.[1];
  if (addedId) return countAdded(addedId, request, server, visitor);
  const id = /^\/links\/([^/]+)$/.exec(pathname)?.[1];
  if (!id || !(ID.test(id) || PUBLIC_ID.test(id))) return no(404, 'missing');
  if (request.method === 'GET') {
    const link = await server.store.get(id);
    if (!link?.data) return no(404, 'missing');
    if (PUBLIC_ID.test(id)) await countView(id, request, server);
    return json(200, { data: link.data });
  }
  if (request.method === 'DELETE') {
    const link = await owned(id, request, server);
    if (link instanceof Response) return link;
    await server.store.remove(id);
    return new Response(null, { status: 204, headers: HEADERS });
  }
  return no(405, 'method');
}

/** Programs that open a page without anyone reading it, such as chats making a preview. Only those that say so. */
const PROGRAMS = /bot\b|crawl|spider|slurp|preview|externalhit|embed|whatsapp|curl|wget|python|-user\b/i;

/** Counts are nice to know, so one that fails is no reason to say no to whoever asked. */
const count = (id: string, what: keyof Counts, server: LinkServer) => server.store.countOne(id, what).catch(() => console.error('A count was not kept'));

/** One more view of a public recipe. Which program asked is looked at here, and not kept. */
async function countView(id: string, request: Request, server: LinkServer): Promise<void> {
  if (request.method === 'GET' && !PROGRAMS.test(request.headers.get('user-agent') ?? '')) await count(id, 'views', server);
}

async function countAdded(id: string, request: Request, server: LinkServer, visitor: string): Promise<Response> {
  if (!PUBLIC_ID.test(id)) return no(404, 'missing');
  if (request.method !== 'POST') return no(405, 'method');
  if (server.allow && !(await server.allow(`added ${visitor}`))) return no(429, 'fast');
  await count(id, 'added', server);
  // The same answer whether it's listed or not, as that isn't for just anyone to know.
  return new Response(null, { status: 204, headers: HEADERS });
}

/** The link, for whoever has its delete code, or the answer that turns them away. */
async function owned(id: string, request: Request, server: LinkServer): Promise<Link | Response> {
  const code = /^Bearer (\S{1,200})$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  const link = await server.store.get(id);
  if (!link?.data) return no(404, 'missing');
  return same(await sha256(code), link.deleteHash) ? link : no(403, 'code');
}

/** Whether a public link is in Public Recipes and its counts, putting it there, and taking it off. */
async function listing(request: Request, server: LinkServer, visitor: string): Promise<Response> {
  const id = new URL(request.url).pathname.slice('/list/'.length);
  if (!PUBLIC_ID.test(id)) return no(404, 'missing');
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) return no(405, 'method');
  const link = await owned(id, request, server);
  if (link instanceof Response) return link;
  if (request.method === 'DELETE') await server.store.unlist(id);
  if (request.method === 'POST') {
    if (server.allow && !(await server.allow(`list ${visitor}`))) return no(429, 'fast');
    if ((await server.store.listing(id))?.state === 'off') return no(403, 'off');
    const shared = await decodeShared(link.data);
    const refusal = refusalOf(shared);
    if (refusal) return json(422, refusal);
    const about = { id, name: shared.name, by: shared.by ?? '', type: shared.type, style: shared.style ?? '', abv: abvOf(shared) };
    const words = searchable([about.name, about.by, about.style, ...shared.ingredients.map((l) => l.name)].join(' '));
    const looks = { icons: [shared.icon ?? '', ...(shared.extraIcons ?? [])].filter(Boolean), color: shared.color ?? '' };
    const done = await server.store.list({ ...about, ...looks, words, print: await sha256(gist(shared)) }, today(server), server.listingsADay ?? LISTINGS_A_DAY);
    if (done === 'copy') return no(409, 'copy');
    if (done === 'full') return no(503, 'listfull');
  }
  const now = await server.store.listing(id);
  return json(200, { listed: !!now?.wanted, state: now?.state ?? 'ok', ...(await server.store.counts(id)) });
}

/**
 * How to show Public Recipes. With no scripts to remember it, Grid or List is kept in a cookie: only the
 * word, only once one is picked, and only sent to this page. A link from elsewhere doesn't change it.
 */
function viewFor(request: Request): { view: ListView; usual: ListView; cookie: Record<string, string> } {
  const { searchParams, protocol } = new URL(request.url);
  const usual = /(?:^|;\s*)view=grid(?:;|$)/.test(request.headers.get('cookie') ?? '') ? 'grid' : 'list';
  const asked = searchParams.get('view');
  if (asked !== 'grid' && asked !== 'list') return { view: usual, usual, cookie: {} };
  const picked = asked !== usual && (request.headers.get('sec-fetch-site') ?? 'same-origin') === 'same-origin';
  const cookie = `view=${asked}; Path=/recipes; Max-Age=31536000; SameSite=Lax; HttpOnly${protocol === 'https:' ? '; Secure' : ''}`;
  return { view: asked, usual, cookie: picked ? { 'Set-Cookie': cookie } : {} };
}

/** Public Recipes: as a page, or as JSON for the app. */
async function publicRecipes(request: Request, server: LinkServer): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return no(405, 'method');
  const { pathname, searchParams } = new URL(request.url);
  const q = (searchParams.get('q') ?? '').trim().slice(0, 60);
  const search: Search = {
    words: searchable(q).split(' ').filter(Boolean).slice(0, 5),
    type: BEVERAGE_TYPES.find((t) => t.id === searchParams.get('type'))?.id,
    sort: searchParams.get('sort') === 'name' ? 'name' : 'newest',
    page: Math.min(500, Math.max(0, Math.floor(Number(searchParams.get('page')) || 1) - 1)),
  };
  const found = await server.store.search(search);
  if (pathname === '/recipes.json') return json(200, found);
  const { view, usual, cookie } = viewFor(request);
  return page(200, listPage(found, { ...search, q, view, usual }), cookie);
}

/** What whoever runs the server opens from a report: what people said, and what to do about it. */
async function look(request: Request, server: LinkServer): Promise<Response> {
  const { pathname } = new URL(request.url);
  const [, id = ''] = /^\/look\/([^/]+)\/[\w-]+$/.exec(pathname) ?? [];
  // Without the secret there are no such pages, so nobody can make up the address of one.
  if (!server.secret || !PUBLIC_ID.test(id) || !same(pathname, await lookPath(server.secret, id))) return page(404, messagePage('Nothing here', 'Check that you have the whole address.'));
  const link = await server.store.get(id);
  if (!link?.data) return page(404, messagePage('This link was deleted', 'There’s nothing left to do about it.'));
  const { name, icon, extraIcons = [], color = '' } = await decodeShared(link.data);
  if (request.method === 'POST') {
    const form = new URLSearchParams((await readUpTo(request, 200)) ?? '');
    const states: Record<string, ListingState> = { back: 'cleared', off: 'off' };
    const act = form.get('do') ?? '';
    if (Object.hasOwn(states, act)) await server.store.setState(id, states[act]);
    else if (act === 'delete' && !form.has('sure')) return page(200, deletePage(name, pathname));
    else if (act === 'delete') {
      await server.store.remove(id);
      return page(200, messagePage('The link is deleted', 'Its page is gone, and it’s off Public Recipes. Whoever made it can still share the recipe from their own device.'));
    }
    // Then the page again, so reloading it doesn't send the choice twice.
    return new Response(null, { status: 303, headers: { Location: pathname, 'Cache-Control': 'no-store' } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return no(405, 'method');
  return page(200, lookPage({ id, name, icons: [icon ?? '', ...extraIcons], color, listing: await server.store.listing(id), reports: await server.store.reportsOf(id) }));
}

/** Deletes what's only kept for a while. For running once a day. */
export async function forget(server: LinkServer): Promise<void> {
  const now = server.now?.() ?? new Date();
  await server.store.forgetReporters(new Date(now.getTime() - REPORTER_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
}

/** What was sent to be kept, or the answer that turns it away. */
async function bodyOf(request: Request, server: LinkServer, visitor: string): Promise<Record<string, unknown> | Response> {
  if (server.allow && !(await server.allow(visitor))) return no(429, 'fast');
  const text = await readUpTo(request, MAX_DATA + 500);
  if (text === null) return no(413, 'big');
  try {
    return Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    return no(400, 'bad');
  }
}

async function add(request: Request, server: LinkServer, visitor: string): Promise<Response> {
  const body = await bodyOf(request, server, visitor);
  if (body instanceof Response) return body;
  const { id, data, deleteHash } = body;
  if (typeof id !== 'string' || !ID.test(id) || typeof deleteHash !== 'string' || !HASH.test(deleteHash) || typeof data !== 'string' || !DATA.test(data)) return no(400, 'bad');
  if (data.length > MAX_DATA) return no(413, 'big');
  return keep({ id, data, deleteHash }, server);
}

async function addPublic(request: Request, server: LinkServer, visitor: string): Promise<Response> {
  const body = await bodyOf(request, server, visitor);
  if (body instanceof Response) return body;
  const { id, recipe, deleteHash } = body;
  if (typeof id !== 'string' || !PUBLIC_ID.test(id) || typeof deleteHash !== 'string' || !HASH.test(deleteHash) || typeof recipe !== 'string') return no(400, 'bad');
  if (recipe.length > MAX_DATA) return no(413, 'big');
  let data: string;
  try {
    // Read as a recipe and packed again, so a recipe is all that's ever kept or shown.
    data = await encodeShared(await decodeShared(recipe));
  } catch {
    return no(400, 'bad');
  }
  return data.length > MAX_DATA ? no(413, 'big') : keep({ id, data, deleteHash }, server);
}

const today = (server: LinkServer) => (server.now?.() ?? new Date()).toISOString().slice(0, 10);

async function keep(given: Link, server: LinkServer): Promise<Response> {
  const { id, data, deleteHash } = given;
  const added = await server.store.add(given, today(server), server.linksADay ?? LINKS_A_DAY);
  if (added === 'full') return no(503, 'full');
  if (added === 'taken') {
    // The same link sent again, because the first answer never arrived: that's fine.
    const link = await server.store.get(id);
    return link?.data === data && link.deleteHash === deleteHash ? json(200, { id }) : no(409, 'taken');
  }
  return json(201, { id });
}

/** A recipe's icon and color as a picture, for chats. It's the same for every recipe that has them, so it can be kept. */
function picture(request: Request): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') return no(405, 'method');
  const [, icon = '', color = ''] = /^\/book\/([a-z~-]{1,40})\/([0-9a-f]{6})\.png$/.exec(new URL(request.url).pathname) ?? [];
  const png = bookPng(icon, color);
  if (!png) return no(404, 'missing');
  return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
}

async function publicPage(request: Request, server: LinkServer, visitor: string): Promise<Response> {
  const url = new URL(request.url);
  const [, id = '', report] = /^\/r\/([^/]+?)(\/report)?\/?$/.exec(url.pathname) ?? [];
  const link = PUBLIC_ID.test(id) ? await server.store.get(id) : null;
  if (!link?.data) return gone();
  const reading = request.method === 'GET' || request.method === 'HEAD';
  const address = `${url.origin}/r/${id}`;
  if (!report) {
    if (!reading) return no(405, 'method');
    await countView(id, request, server);
    return page(200, recipePage(await decodeShared(link.data), { address, id, code: link.data, addStart: server.addStart }));
  }
  const { name } = await decodeShared(link.data);
  if (reading) return page(200, reportPage(name, id, { counted: !!server.secret }));
  if (request.method !== 'POST') return no(405, 'method');
  if (server.allow && !(await server.allow(`report ${visitor}`))) return page(429, messagePage('That’s a lot of reports at once', 'Wait a minute, then try again.'));
  const form = new URLSearchParams((await readUpTo(request, NOTE_MAX * 12)) ?? '');
  const reason = REASONS.find((r) => r.id === form.get('reason'));
  if (!reason) return page(400, reportPage(name, id, { counted: !!server.secret, missed: true }));
  // One report of a recipe from each connection. The code is all that's kept of it, and only for a while.
  const { secret } = server;
  const code = secret && visitor ? await reporterCode(secret, id, visitor) : null;
  if (code && (await server.store.reported(code))) return page(200, messagePage('We already have a report from here', 'Someone will look at this recipe, and take it down if it breaks the terms.'));
  const kept = await server.store.report({ link: id, reason: reason.id, note: (form.get('note') ?? '').trim().slice(0, NOTE_MAX) }, today(server), server.reportsADay ?? REPORTS_A_DAY);
  if (!kept) return page(503, messagePage('Your report didn’t go through', 'BrewHive Cloud has had all the reports it can take today. Try again tomorrow.'));
  const hidden = code !== null && (await server.store.countReport(id, code, today(server), HIDE_AT));
  // The report is safely kept by now, so a message that doesn't arrive is no reason to say it failed.
  await server
    .tell?.(hidden ? await hiddenMessage(name, id, address, server) : `A public recipe link was reported (${reason.id}): ${address}`, secret && url.origin + (await lookPath(secret, id)))
    .catch(() => console.error('The report message was not delivered'));
  return page(200, messagePage('Thanks for telling us', 'Someone will look at this recipe, and take it down if it breaks the terms.'));
}

/** Says how many gave each reason. What they wrote is only on the private page. */
async function hiddenMessage(name: string, id: string, address: string, server: LinkServer): Promise<string> {
  const reports = await server.store.reportsOf(id);
  const counts = REASONS.map((r) => ({ id: r.id, n: reports.filter((x) => x.reason === r.id).length })).filter((r) => r.n);
  return [`Hidden from Public Recipes after ${HIDE_AT} reports`, name.replace(/\s+/g, ' '), counts.map((r) => `${r.id} ${r.n}`).join(', '), address].join('\n');
}
