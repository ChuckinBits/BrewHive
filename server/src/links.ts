// BrewHive Cloud short links: the requests the server answers. Most links are encrypted: it keeps
// recipes that were locked on someone's device, under an id that says nothing about them, and gives
// them back to whoever asks for that id. It never gets the key: that stays in the part of the link
// after the #, which browsers don't send. A link someone chose to make public isn't encrypted, so the
// server can show its recipe as a page (page.ts), which is also what chats make their previews from.
//
//   POST   /links       { id, data, deleteHash }     keeps an encrypted one (22-character ids)
//   POST   /public      { id, recipe, deleteHash }   keeps a public one (8-character ids)
//   GET    /links/:id                                gives either back: { data }
//   DELETE /links/:id   Authorization: Bearer <delete code>
//   GET    /r/:id                                    a public recipe, as a page
//   GET    /r/:id/report, POST /r/:id/report         says something's wrong with it
//   GET    /book/:icon/:color.png                    the picture chats show for a recipe
//
// Written with the web's own Request and Response, so it runs on Cloudflare (worker.ts), on Node
// (node.ts), or anywhere else that has them.

import { decodeShared, encodeShared } from '../../src/lib/recipeShare.ts';
import { PUBLIC_ID } from '../../src/lib/shortLink.ts';
import { bookPng } from './book.ts';
import { REASONS, messagePage, recipePage, reportPage } from './page.ts';
import type { Link, LinkStore } from './store.ts';

/** The most an encrypted recipe can be: 32 KB. */
export const MAX_BYTES = 32 * 1024;
const MAX_DATA = Math.ceil((MAX_BYTES * 4) / 3);
/** New links a day, from everyone together: well inside a free database's limits. */
export const LINKS_A_DAY = 2000;
export const REPORTS_A_DAY = 200;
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
  /** Tells whoever runs the server that a link was reported. Missing: reports only wait in the database. */
  tell?: (message: string) => Promise<void>;
  /** Where the Add button opens recipes, for a copy of the app hosted elsewhere: 'https://brew.example.com/#/r/'. */
  addStart?: string;
  now?: () => Date;
}

const HEADERS = {
  // Any BrewHive can open a link, self-hosted ones too. There are no cookies or accounts to protect.
  'Access-Control-Allow-Origin': '*',
  // A deleted link has to stop working at once, so nothing on the way keeps a copy.
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });
/** `error` is a word the app has its own message for. */
const no = (status: number, error: string) => json(status, { error });

export async function sha256(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...hash)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A page. It runs no scripts and loads nothing, whatever is in the recipe, and search engines are asked to leave it out. */
const page = (status: number, html: string) =>
  new Response(html, {
    status,
    headers: {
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
function same(a: string, b: string): boolean {
  let different = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return different === 0;
}

/** The body as text, or null once it's past the limit, without reading the rest. */
async function readUpTo(request: Request, max: number): Promise<string | null> {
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
    if (new URL(request.url).pathname.startsWith('/r/')) return page(503, messagePage('BrewHive Cloud is having trouble', 'Try again in a little while.'));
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
  const id = /^\/links\/([^/]+)$/.exec(pathname)?.[1];
  if (!id || !(ID.test(id) || PUBLIC_ID.test(id))) return no(404, 'missing');
  if (request.method === 'GET') {
    const link = await server.store.get(id);
    return link?.data ? json(200, { data: link.data }) : no(404, 'missing');
  }
  if (request.method === 'DELETE') {
    const code = /^Bearer (\S{1,200})$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    const link = await server.store.get(id);
    if (!link?.data) return no(404, 'missing');
    if (!same(await sha256(code), link.deleteHash)) return no(403, 'code');
    await server.store.remove(id);
    return new Response(null, { status: 204, headers: HEADERS });
  }
  return no(405, 'method');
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
    return page(200, recipePage(await decodeShared(link.data), { address, code: link.data, addStart: server.addStart }));
  }
  const { name } = await decodeShared(link.data);
  if (reading) return page(200, reportPage(name, id));
  if (request.method !== 'POST') return no(405, 'method');
  if (server.allow && !(await server.allow(`report ${visitor}`))) return page(429, messagePage('That’s a lot of reports at once', 'Wait a minute, then try again.'));
  const form = new URLSearchParams((await readUpTo(request, NOTE_MAX * 12)) ?? '');
  const reason = REASONS.find((r) => r.id === form.get('reason'));
  if (!reason) return page(400, reportPage(name, id, true));
  const kept = await server.store.report({ link: id, reason: reason.id, note: (form.get('note') ?? '').trim().slice(0, NOTE_MAX) }, today(server), server.reportsADay ?? REPORTS_A_DAY);
  if (!kept) return page(503, messagePage('Your report didn’t go through', 'BrewHive Cloud has had all the reports it can take today. Try again tomorrow.'));
  // The report is safely kept by now, so a message that doesn't arrive is no reason to say it failed.
  await server.tell?.(`A public recipe link was reported (${reason.id}): ${address}`).catch(() => console.error('The report message was not delivered'));
  return page(200, messagePage('Thanks for telling us', 'Someone will look at this recipe, and take it down if it breaks the terms.'));
}
