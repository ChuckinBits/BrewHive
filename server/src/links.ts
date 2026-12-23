// BrewHive Cloud short links: the whole server. It keeps recipes that were encrypted on someone's
// device, under an id that says nothing about them, and gives them back to whoever asks for that id.
// It never gets the key: that stays in the part of the link after the #, which browsers don't send.
//
//   POST   /links       { id, data, deleteHash }   keeps one
//   GET    /links/:id                              gives it back: { data }
//   DELETE /links/:id   Authorization: Bearer <delete code>
//
// Written with the web's own Request and Response, so it runs on Cloudflare (worker.ts), on Node
// (node.ts), or anywhere else that has them.

import type { LinkStore } from './store.ts';

/** The most an encrypted recipe can be: 32 KB. */
export const MAX_BYTES = 32 * 1024;
const MAX_DATA = Math.ceil((MAX_BYTES * 4) / 3);
/** New links a day, from everyone together: well inside a free database's limits. */
export const LINKS_A_DAY = 2000;

const ID = /^[A-Za-z0-9_-]{22}$/;
const HASH = /^[A-Za-z0-9_-]{43}$/;
const DATA = /^[A-Za-z0-9_-]+$/;

export interface LinkServer {
  store: LinkStore;
  /** False when this visitor has made too many links just now. Missing: no limit for each visitor. */
  allow?: (visitor: string) => Promise<boolean>;
  linksADay?: number;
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
  const id = /^\/links\/([^/]+)$/.exec(pathname)?.[1];
  if (!id || !ID.test(id)) return no(404, 'missing');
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

async function add(request: Request, server: LinkServer, visitor: string): Promise<Response> {
  if (server.allow && !(await server.allow(visitor))) return no(429, 'fast');
  const text = await readUpTo(request, MAX_DATA + 500);
  if (text === null) return no(413, 'big');
  let body: Record<string, unknown>;
  try {
    body = Object(JSON.parse(text));
  } catch {
    return no(400, 'bad');
  }
  const { id, data, deleteHash } = body;
  if (typeof id !== 'string' || !ID.test(id) || typeof deleteHash !== 'string' || !HASH.test(deleteHash) || typeof data !== 'string' || !DATA.test(data)) return no(400, 'bad');
  if (data.length > MAX_DATA) return no(413, 'big');
  const day = (server.now?.() ?? new Date()).toISOString().slice(0, 10);
  const added = await server.store.add({ id, data, deleteHash }, day, server.linksADay ?? LINKS_A_DAY);
  if (added === 'full') return no(503, 'full');
  if (added === 'taken') {
    // The same link sent again, because the first answer never arrived: that's fine.
    const link = await server.store.get(id);
    return link?.data === data && link.deleteHash === deleteHash ? json(200, { id }) : no(409, 'taken');
  }
  return json(201, { id });
}
