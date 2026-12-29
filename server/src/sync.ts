// Sync and backup: the requests. A brew log is kept as records that were locked on someone's device,
// under names that say nothing about them, and handed to the other devices linked to the same account.
// An account has no name, email or password. docs/sync.md says how the keys work.
//
//   POST   /sync/accounts   { code, recovery, wrapped, device }   turns it on, with a Cloud code
//   POST   /sync/recover    { device }                Bearer <the recovery key's token>
//   POST   /sync/join       { device }                Bearer <the link code's token>
//   GET    /sync/records?since=<n>                    what changed after that
//   POST   /sync/records    { changes: [{ id, base, data }] }
//   GET    /sync/earlier?at=<ms>&id=<name>            what records were before they changed, after that one
//   POST   /sync/links      { code, wrapped }         a code that links another device, for ten minutes
//   PUT    /sync/recovery   { recovery, wrapped }     a new recovery key
//   POST   /sync/time       { code }                  adds a code's days to the ones there are
//   GET    /sync/devices    PUT /sync/devices/me { name }    DELETE /sync/devices/:id
//   GET    /sync/space                                how much is kept, and how much can be
//   PUT    /sync/photos/:name                         a photo, locked. GET and DELETE too
//   POST   /sync/photos/:name                         brings a deleted one back
//   DELETE /sync/account                              deletes everything here
//
// Whoever runs the server can pause an account, or hold what it has (accounts.ts). A pause leaves its
// devices, its recovery key and GET /sync/space, and the rest answers 'paused'.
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
/** The most one photo can be, locked. BrewHive's own are 16 megapixels at most: about 10 MB. */
export const MAX_PHOTO = 25 * 1024 * 1024;
export const MAX_PHOTOS = 20_000;
/** How long earlier copies and deleted photos are kept. BrewHive goes back 30 days, and those start at different times around the world. */
export const KEEP_DAYS = 32;
/** For each account's earlier copies. The oldest go first. */
export const MAX_EARLIER = 20 * 1024 * 1024;
/** One copy of a record is kept for each. Days start on one in every time zone. */
const QUARTER_HOUR = 15 * 60_000;
/** Files deleted at once. R2 takes 1,000. */
const FORGET_AT_ONCE = 500;
/** New devices are counted over this many days, for `limits`. */
export const LINK_DAYS = 30;
/** Less than this isn't counted as a download: it would cost more to count than to send. */
const WORTH_COUNTING = 100_000;

const NAME = /^[A-Za-z0-9_-]{22}$/;
const HASH = /^[A-Za-z0-9_-]{43}$/;
/** A data key locked: 1 + 12 + 32 + 16 bytes. */
const WRAPPED = /^[A-Za-z0-9_-]{82}$/;
const LOCKED = /^[A-Za-z0-9_-]+$/;
const DAY = 24 * 60 * 60 * 1000;

/** Where the photos are, each under its account's id, a slash and its name. */
export interface PhotoFiles {
  /** Keeps `size` bytes, whole or not at all. False when that isn't how many came. */
  put(path: string, body: ReadableStream<Uint8Array>, size: number): Promise<boolean>;
  get(path: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
  /** Fine with ones that aren't there. */
  remove(paths: string[]): Promise<void>;
}

/** So that one account isn't much use to a crowd. */
export interface SyncLimits {
  devices: number;
  /** Devices linked or recovered in LINK_DAYS, whether or not they were removed since. */
  links: number;
  /** The most one photo can be, locked. */
  photo: number;
  /** Bytes of photos in a day. The rest still syncs after that. */
  downloads: number;
}

export interface SyncServer {
  store: SyncStore;
  /** Missing: MAX_DEVICES and MAX_PHOTO, and nothing is counted. */
  limits?: SyncLimits;
  /** Missing: photos stay on their devices, and the rest syncs. `bytes` is the most for each account, and `allBytes` for everyone together. */
  photos?: { files: PhotoFiles; bytes: number; allBytes: number };
  /** False when this visitor has tried too often just now. Only for turning on, recovering and linking. */
  allow?: (visitor: string) => Promise<boolean>;
  /** A code that always works, for your own server. Missing: only the codes in the database. */
  ownCode?: string;
  maxBytes?: number;
  maxEarlier?: number;
  now?: () => Date;
}

/** Whether it's a request for handleSync. */
export const isSync = (request: Request): boolean => /^\/sync(\/|$)/.test(new URL(request.url).pathname);

/** A Cloud code as it's compared: however it was typed. */
export const plainCode = (code: string): string => code.toUpperCase().replace(/[^0-9A-Z]/g, '');

/** What an account goes by when its owner writes to whoever runs the server: the start of its id. */
export const accountNumber = (id: string): string => `${id.slice(0, 4)}-${id.slice(4, 8)}`.toUpperCase();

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

const NO_LIMIT = Number.MAX_SAFE_INTEGER;
const done = () => new Response(null, { status: 204, headers: HEADERS });
const nowOf = (server: SyncServer) => server.now?.() ?? new Date();
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
/** The first day whose earlier copies and deleted photos can still be had. */
const keptSince = (server: SyncServer) => nowOf(server).getTime() - KEEP_DAYS * DAY;
const daysBefore = (server: SyncServer, days: number) => dayOf(new Date(nowOf(server).getTime() - days * DAY));
const paused = (account: string) => json(423, { error: 'paused', account: accountNumber(account) });
/** What a paused account can still do: see how it stands, and sort out who's in it. */
const WHILE_PAUSED = /^(GET \/(space|devices)|PUT \/(recovery|devices\/me)|DELETE \/devices\/[\w-]+)$/;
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
  const isPaused = device.account.paused >= today;
  if (isPaused && !WHILE_PAUSED.test(asked)) return paused(account);

  if (asked === 'GET /records') {
    const since = Number(searchParams.get('since') ?? 0);
    if (!Number.isSafeInteger(since) || since < 0) return no(400, 'bad');
    const page = await server.store.read(account, since);
    await countBig(page.records);
    return json(200, page);
  }
  if (asked === 'POST /records') return write(request, device, server, today);
  if (asked === 'GET /earlier') {
    const at = Number(searchParams.get('at') ?? 0);
    const id = searchParams.get('id') ?? '';
    if (!Number.isSafeInteger(at) || at < 0 || (id && !NAME.test(id))) return no(400, 'bad');
    // A held account has older ones too, which nobody gets.
    const first = keptSince(server);
    const page = await server.store.earlier(account, at < first ? { at: first, id: '' } : { at, id });
    await countBig(page.changes);
    return json(200, { ...page, photos: at ? [] : await server.store.deletedPhotos(account, dayOf(new Date(first))) });
  }
  if (asked === 'GET /devices') {
    const devices = await server.store.devices(account);
    return json(200, { devices: devices.map((d) => ({ ...d, me: d.id === device.id })), until: device.account.until });
  }
  if (asked === 'GET /space') {
    const [log, photos] = await Promise.all([server.store.size(account), server.store.photoSpace(account)]);
    const most = Math.min(server.photos?.bytes ?? 0, server.photos?.allBytes ?? 0);
    return json(200, { records: log.records, bytes: log.bytes, photos: photos.photos, photoBytes: photos.bytes, photoMost: most >= NO_LIMIT ? null : most, account: accountNumber(account), paused: isPaused });
  }
  const photo = /^(PUT|GET|DELETE|POST) \/photos\/([^/]+)$/.exec(asked);
  if (photo) {
    if (!server.photos) return no(404, 'off');
    if (!NAME.test(photo[2])) return no(400, 'bad');
    return onePhoto(photo[1], photo[2], request, device, server, today);
  }
  if (asked === 'DELETE /account') {
    if (device.account.held) {
      await server.store.hideAccount(account, today);
      return done();
    }
    await server.store.removeAccount(account);
    // The daily tidying gets any that are left.
    await forgetPhotos(server).catch((e) => console.error(e instanceof Error ? e.message : 'Photos are left to delete'));
    return done();
  }
  const other = /^DELETE \/devices\/([\w-]{1,60})$/.exec(asked)?.[1];
  if (other) {
    await server.store.removeDevice(account, other === 'me' ? device.id : other);
    return done();
  }

  if (asked === 'POST /time') return addTime(request, device, server, visitor, today);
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

  async function countBig(rows: { data: string }[]): Promise<void> {
    const bytes = rows.reduce((n, r) => n + r.data.length, 0);
    if (server.limits && bytes >= WORTH_COUNTING) await server.store.countDownload(account, today, bytes);
  }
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
  if ((await server.store.addDevice({ id: newId(), account: account.id, token: device, day: dayOf(now) }, server.limits?.devices ?? MAX_DEVICES)) === 'full') return no(409, 'devices');
  return json(201, { until: account.until });
}

/** A new code for an account that has one: its days start when the ones there are end. */
async function addTime(request: Request, device: LinkedDevice, server: SyncServer, visitor: string, today: string): Promise<Response> {
  if (server.allow && !(await server.allow(`sync ${visitor}`))) return no(429, 'fast');
  const body = await bodyOf(request);
  if (body instanceof Response) return body;
  if (typeof body.code !== 'string') return no(400, 'bad');
  const { id, until } = device.account;
  const added = await server.store.addCode(await sha256(plainCode(body.code)), id, today);
  // One without an end has nothing to add to, and the code stays good for someone else.
  if (!added) return until ? no(403, 'code') : no(409, 'endless');
  return json(200, added);
}

/** Links a device with the recovery key or a link code: gives it the data key, still locked. */
async function comeIn(recovering: boolean, request: Request, device: string, server: SyncServer): Promise<Response> {
  const token = tokenOf(request);
  const hash = token && (await sha256(token));
  const now = nowOf(server);
  const found = hash ? await (recovering ? server.store.byRecovery(hash) : server.store.takeLink(hash, now.getTime())) : null;
  if (!found) return no(404, recovering ? 'recovery' : 'link');
  const { account } = found;
  const today = dayOf(now);
  if ((await server.store.standing(account)).paused >= today) return paused(account);
  const { limits } = server;
  const id = newId();
  const added = await server.store.addDevice({ id, account, token: device, day: today }, limits?.devices ?? MAX_DEVICES);
  if (added === 'full') return no(409, 'devices');
  if (limits && added === 'added' && !(await server.store.countLink(account, today, daysBefore(server, LINK_DAYS), limits.links))) {
    await server.store.removeDevice(account, id);
    return json(409, { error: 'links', account: accountNumber(account) });
  }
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
  await server.store.keepEarlier(account, changes, Math.floor(nowOf(server).getTime() / QUARTER_HOUR) * QUARTER_HOUR, device.account.held ? Infinity : (server.maxEarlier ?? MAX_EARLIER));
  const saved = await server.store.write(account, changes.map(({ id, base, data }) => ({ id, base, data })));
  const taken = new Set(saved.map((s) => s.id));
  const refused = changes.filter((c) => !taken.has(c.id)).map((c) => c.id);
  return json(200, { saved, refused: refused.length ? await server.store.numbers(account, refused) : [] });
}

async function onePhoto(method: string, id: string, request: Request, device: LinkedDevice, server: SyncServer, today: string): Promise<Response> {
  const { files, bytes, allBytes } = server.photos!;
  const { id: account, until, held } = device.account;
  const { limits } = server;
  const path = `${account}/${id}`;
  if (method === 'GET') {
    const size = await server.store.photoSize(account, id);
    if (limits && size !== null && !(await server.store.countDownload(account, today, size, limits.downloads))) return no(429, 'later');
    const found = size === null ? null : await files.get(path);
    return found ? new Response(found.body, { headers: { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': String(found.size) } }) : no(404, 'missing');
  }
  if (method === 'DELETE') {
    // Its file stays a while, for Earlier days.
    await server.store.deletePhoto(account, id, today);
    return done();
  }
  if (until && until < today) return no(402, 'ended');
  // What a name stands for never changes, so one that's there is the same photo.
  if ((await server.store.photoSize(account, id)) !== null || (await server.store.bringBackPhoto(account, id))) return done();
  if (method === 'POST') return no(404, 'missing');
  const size = Number(request.headers.get('content-length') ?? NaN);
  if (!Number.isSafeInteger(size) || size <= 0 || !request.body) return no(400, 'bad');
  if (size > (limits?.photo ?? MAX_PHOTO)) return no(413, 'big');
  // Deleted ones can't make room in a held account, so they don't take any either.
  const over = held ? (await server.store.photoSpace(account)).gone : { photos: 0, bytes: 0 };
  const expect = () => server.store.expectPhoto({ account, id, size, day: today }, { photos: MAX_PHOTOS + over.photos, bytes: bytes + over.bytes, allBytes });
  if (!(await expect())) {
    // Deleted photos make room: this account's, then anyone's. Not when it wouldn't help.
    const used = await server.store.photoSpace(account);
    if (used.bytes + size > bytes || used.photos >= MAX_PHOTOS) return no(507, 'space');
    let room = false;
    for (const whose of held ? [null] : [account, null]) room ||= (await server.store.makeRoom(whose, size)) && (await forgetPhotos(server), await expect());
    if (!room) return no(507, 'space');
  }
  if (!(await files.put(path, request.body, size))) return no(400, 'bad');
  await server.store.havePhoto(account, id);
  return done();
}

/** Deletes the files of photos that were dropped, and of ones that never came whole. */
async function forgetPhotos(server: SyncServer): Promise<void> {
  if (!server.photos) return;
  // Not today's or yesterday's: they may still be on their way.
  const day = dayOf(new Date(nowOf(server).getTime() - DAY));
  for (let more = true; more; ) {
    const photos = await server.store.unreadyPhotos(day, FORGET_AT_ONCE);
    more = photos.length === FORGET_AT_ONCE;
    if (!photos.length) return;
    await server.photos.files.remove(photos.map((p) => `${p.account}/${p.id}`));
    await server.store.forgetPhotos(photos, day);
  }
}

/** Deletes codes that ran out, earlier copies that are too old, old counts, and what's left of deleted photos and accounts. For running once a day. */
export async function forgetSync(server: SyncServer): Promise<void> {
  const first = keptSince(server);
  await server.store.forgetLinks(nowOf(server).getTime());
  for (const account of await server.store.goneAccounts()) await server.store.removeAccount(account);
  await server.store.forgetEarlier(first);
  await server.store.dropDeleted(dayOf(new Date(first)));
  await server.store.forgetUsage(dayOf(new Date(first)));
  await forgetPhotos(server);
}
