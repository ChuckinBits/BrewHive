// Sync and backup: the requests. A brew log is kept as records that were locked on someone's device,
// under names that say nothing about them, and handed to the other devices linked to the same account.
// An account has no name, email or password. docs/sync.md says how the keys work.
//
//   POST   /sync/accounts   { code, recovery, wrapped, device }   turns it on, with a Cloud code
//   POST   /sync/recover    { device }                Bearer <the recovery key's token>
//   POST   /sync/join       { device }                Bearer <the link code's token>
//   GET    /sync/records?since=<n>                    what changed after that
//   POST   /sync/records    { changes: [{ id, base, data }] }
//   POST   /sync/links      { code, wrapped }         a code that links another device, for ten minutes
//   PUT    /sync/recovery   { recovery, wrapped }     a new recovery key
//   GET    /sync/devices    PUT /sync/devices/me { name }    DELETE /sync/devices/:id
//   DELETE /sync/account                              deletes everything here
//
// All but the first three need a linked device's token: Authorization: Bearer <token>.

import { HEADERS, json, no, readUpTo, same, sha256 } from './links.ts';
import type { Change, LinkedDevice, SyncStore } from './syncStore.ts';

/** The most one record can be, as it's kept. */
export const MAX_RECORD = 512 * 1024;
/** The most one request can be. D1 takes 2 MB at once. */
export const MAX_REQUEST = 1_500_000;
export const MAX_CHANGES = 200;
export const MAX_DEVICES = 20;
/** For each account, without photos. */
export const MAX_RECORDS = 50_000;
export const MAX_BYTES_KEPT = 50 * 1024 * 1024;
export const LINK_MINUTES = 10;

const NAME = /^[A-Za-z0-9_-]{22}$/;
const HASH = /^[A-Za-z0-9_-]{43}$/;
/** A data key locked: 1 + 12 + 32 + 16 bytes. */
const WRAPPED = /^[A-Za-z0-9_-]{82}$/;
const LOCKED = /^[A-Za-z0-9_-]+$/;
const DAY = 24 * 60 * 60 * 1000;

export interface SyncServer {
  store: SyncStore;
  /** False when this visitor has tried too often just now. Only for turning on, recovering and linking. */
  allow?: (visitor: string) => Promise<boolean>;
  /** A code that always works, for your own server. Missing: only the codes in the database. */
  ownCode?: string;
  maxBytes?: number;
  now?: () => Date;
}

/** Whether it's a request for handleSync. */
export const isSync = (request: Request): boolean => /^\/sync(\/|$)/.test(new URL(request.url).pathname);

/** A Cloud code as it's compared: however it was typed. */
export const plainCode = (code: string): string => code.toUpperCase().replace(/[^0-9A-Z]/g, '');

export async function handleSync(request: Request, server: SyncServer | null, visitor = ''): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...HEADERS, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' },
    });
  }
  if (!server) return no(404, 'off');
  try {
    return await answer(request, server, visitor);
  } catch (e) {
    // Only the message: never the request or who sent it.
    console.error(e instanceof Error ? e.message : 'Something went wrong');
    return no(503, 'busy');
  }
}

const done = () => new Response(null, { status: 204, headers: HEADERS });
const nowOf = (server: SyncServer) => server.now?.() ?? new Date();
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const newId = () => crypto.randomUUID();
const fits = (value: unknown, shape: RegExp): value is string => typeof value === 'string' && shape.test(value);
const tokenOf = (request: Request) => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];

async function bodyOf(request: Request, max = 2000): Promise<Record<string, unknown> | Response> {
  const text = await readUpTo(request, max);
  if (text === null) return no(413, 'big');
  try {
    return Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    return no(400, 'bad');
  }
}

async function answer(request: Request, server: SyncServer, visitor: string): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const asked = `${request.method} ${pathname.slice('/sync'.length)}`;

  if (asked === 'POST /accounts' || asked === 'POST /recover' || asked === 'POST /join') {
    if (server.allow && !(await server.allow(`sync ${visitor}`))) return no(429, 'fast');
    const body = await bodyOf(request);
    if (body instanceof Response) return body;
    if (!fits(body.device, HASH)) return no(400, 'bad');
    return asked === 'POST /accounts' ? turnOn(body, body.device, server) : comeIn(asked === 'POST /recover', request, body.device, server);
  }

  const token = tokenOf(request);
  const device = token ? await server.store.device(await sha256(token)) : null;
  // Removed from another device, or everything was deleted.
  if (!device) return no(401, 'removed');
  const today = dayOf(nowOf(server));
  if (device.seen !== today) await server.store.sawDevice(device.id, today);
  const account = device.account.id;

  if (asked === 'GET /records') {
    const since = Number(searchParams.get('since') ?? 0);
    if (!Number.isSafeInteger(since) || since < 0) return no(400, 'bad');
    return json(200, await server.store.read(account, since));
  }
  if (asked === 'POST /records') return write(request, device, server, today);
  if (asked === 'GET /devices') {
    const devices = await server.store.devices(account);
    return json(200, { devices: devices.map((d) => ({ ...d, me: d.id === device.id })), until: device.account.until });
  }
  if (asked === 'DELETE /account') {
    await server.store.removeAccount(account);
    return done();
  }
  const other = /^DELETE \/devices\/([\w-]{1,60})$/.exec(asked)?.[1];
  if (other) {
    await server.store.removeDevice(account, other === 'me' ? device.id : other);
    return done();
  }

  if (!['PUT /devices/me', 'POST /links', 'PUT /recovery'].includes(asked)) return no(404, 'missing');
  const body = await bodyOf(request);
  if (body instanceof Response) return body;
  if (asked === 'PUT /devices/me') {
    if (!fits(body.name, LOCKED) || body.name.length > 500) return no(400, 'bad');
    await server.store.nameDevice(device.id, body.name);
    return done();
  }
  if (!fits(body.wrapped, WRAPPED)) return no(400, 'bad');
  if (asked === 'POST /links') {
    if (!fits(body.code, HASH)) return no(400, 'bad');
    const expires = nowOf(server).getTime() + LINK_MINUTES * 60_000;
    await server.store.addLink({ account, code: body.code, wrapped: body.wrapped, expires });
    return json(201, { expires });
  }
  if (!fits(body.recovery, HASH)) return no(400, 'bad');
  await server.store.setRecovery(account, body.recovery, body.wrapped);
  return done();
}

async function turnOn(body: Record<string, unknown>, device: string, server: SyncServer): Promise<Response> {
  const { code, recovery, wrapped } = body;
  if (typeof code !== 'string' || !fits(recovery, HASH) || !fits(wrapped, WRAPPED)) return no(400, 'bad');
  const given = plainCode(code);
  const own = plainCode(server.ownCode ?? '');
  const days = own && same(given, own) ? 0 : await server.store.useCode(await sha256(given), recovery);
  if (days === null) return no(403, 'code');
  const now = nowOf(server);
  const account = await server.store.addAccount({ id: newId(), recovery, wrapped, until: days ? dayOf(new Date(now.getTime() + days * DAY)) : '', day: dayOf(now) });
  if (!(await server.store.addDevice({ id: newId(), account: account.id, token: device, day: dayOf(now) }, MAX_DEVICES))) return no(409, 'devices');
  return json(201, { until: account.until });
}

/** Links a device with the recovery key or a link code: gives it the data key, still locked. */
async function comeIn(recovering: boolean, request: Request, device: string, server: SyncServer): Promise<Response> {
  const token = tokenOf(request);
  const hash = token && (await sha256(token));
  const now = nowOf(server);
  const found = hash ? await (recovering ? server.store.byRecovery(hash) : server.store.takeLink(hash, now.getTime())) : null;
  if (!found) return no(404, recovering ? 'recovery' : 'link');
  if (!(await server.store.addDevice({ id: newId(), account: found.account, token: device, day: dayOf(now) }, MAX_DEVICES))) return no(409, 'devices');
  return json(200, { wrapped: found.wrapped });
}

async function write(request: Request, device: LinkedDevice, server: SyncServer, today: string): Promise<Response> {
  const { id: account, until } = device.account;
  // It can still read, so nobody's locked out of their own log.
  if (until && until < today) return no(402, 'ended');
  const body = await bodyOf(request, MAX_REQUEST);
  if (body instanceof Response) return body;
  const changes = body.changes as Change[];
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) return no(400, 'bad');
  const fine = (c: Change | null) => !!c && fits(c.id, NAME) && Number.isSafeInteger(c.base) && c.base >= 0 && fits(c.data, LOCKED);
  if (!changes.every(fine) || new Set(changes.map((c) => c.id)).size !== changes.length) return no(400, 'bad');
  if (changes.some((c) => c.data.length > MAX_RECORD)) return no(413, 'big');
  const size = await server.store.size(account);
  const adding = changes.reduce((n, c) => n + c.data.length, 0);
  if (size.bytes + adding > (server.maxBytes ?? MAX_BYTES_KEPT) || size.records + changes.filter((c) => !c.base).length > MAX_RECORDS) return no(507, 'space');
  const saved = await server.store.write(account, changes.map(({ id, base, data }) => ({ id, base, data })));
  const taken = new Set(saved.map((s) => s.id));
  const refused = changes.filter((c) => !taken.has(c.id)).map((c) => c.id);
  return json(200, { saved, refused: refused.length ? await server.store.numbers(account, refused) : [] });
}

/** Deletes codes that ran out. For running once a day. */
export const forgetSync = (server: SyncServer): Promise<void> => server.store.forgetLinks(nowOf(server).getTime());
