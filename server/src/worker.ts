// The server on Cloudflare Workers, with its database on D1. See wrangler.jsonc.

import { forget, handle } from './links.ts';
import { sqlStore, type Sql } from './store.ts';
import { forgetSync, handleSync, isSync, type PhotoFiles, type SyncLimits, type SyncServer } from './sync.ts';
import { syncStore } from './syncStore.ts';
import { teller } from './tell.ts';

/** The parts of Cloudflare's own types used here. */
interface Database {
  prepare(statement: string): { bind(...values: (string | number)[]): { all(): Promise<{ results: Record<string, unknown>[] }> } };
}
interface Bucket {
  put(key: string, body: ReadableStream<Uint8Array>): Promise<{ size: number }>;
  get(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
  delete(keys: string[]): Promise<void>;
}
interface Env {
  DB: Database;
  /** A database of its own for sync and backup. Missing: they're off. */
  SYNC_DB?: Database;
  /** Where sync keeps photos, on R2. Missing: they stay on their devices. */
  SYNC_PHOTOS?: Bucket;
  /** Cloudflare's rate limiter. It counts in memory near the visitor, so no address is ever stored. */
  NEW_LINKS?: { limit(of: { key: string }): Promise<{ success: boolean }> };
  /** Where to say a link was reported, on Discord or Telegram: see tell.ts. Set as a secret, as anyone who has it can post there. */
  REPORT_WEBHOOK?: string;
  /** See addStart in links.ts. */
  ADD_START?: string;
}

/** A home on IPv6 has billions of addresses, all starting the same: they count as one visitor. */
export function visitorOf(address: string): string {
  if (!address.includes(':')) return address;
  const [start, end] = address.split('::');
  const head = start.split(':').filter(Boolean);
  const tail = end === undefined ? [] : end.split(':').filter(Boolean);
  const all = end === undefined ? head : [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail];
  return all.slice(0, 4).join(':');
}

const sqlOf = (db: Database): Sql => async (statement, ...values) => (await db.prepare(statement).bind(...values).all()).results;
const storeOf = (env: Env) => sqlStore(sqlOf(env.DB));

const GB = 1_000_000_000;
/** For each account's photos: about 5,000 at the Standard size. */
const PHOTOS_EACH = 1 * GB;
/** For everyone's together. R2 is free up to 10 GB, so photos alone can't start a bill. */
const PHOTOS_ALL = 9 * GB;
const LIMITS: SyncLimits = { devices: 6, links: 10, photo: 12_000_000, downloads: 3 * GB };

const bucketFiles = (bucket: Bucket): PhotoFiles => ({
  async put(path, body, size) {
    const kept = await bucket.put(path, body);
    if (kept.size === size) return true;
    await bucket.delete([path]);
    return false;
  },
  get: (path) => bucket.get(path),
  remove: (paths) => bucket.delete(paths),
});
const syncOf = (env: Env, allow?: SyncServer['allow']): SyncServer | null =>
  env.SYNC_DB ? { store: syncStore(sqlOf(env.SYNC_DB)), photos: env.SYNC_PHOTOS && { files: bucketFiles(env.SYNC_PHOTOS), bytes: PHOTOS_EACH, allBytes: PHOTOS_ALL }, limits: LIMITS, allow } : null;

export default {
  /** Once a day (triggers in wrangler.jsonc). */
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const sync = syncOf(env);
    await Promise.all([forget({ store: storeOf(env) }), sync && forgetSync(sync)]);
  },
  fetch(request: Request, env: Env): Promise<Response> {
    const store = storeOf(env);
    const limiter = env.NEW_LINKS;
    const allow = limiter && (async (visitor: string) => (await limiter.limit({ key: visitor })).success);
    const visitor = visitorOf(request.headers.get('cf-connecting-ip') ?? '');
    if (isSync(request)) return handleSync(request, syncOf(env, allow), visitor);
    return handle(
      request,
      {
        store,
        allow,
        tell: env.REPORT_WEBHOOK ? teller(env.REPORT_WEBHOOK) : undefined,
        secret: env.REPORT_WEBHOOK,
        addStart: env.ADD_START,
      },
      visitor,
    );
  },
};
