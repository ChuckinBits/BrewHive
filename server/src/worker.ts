// The server on Cloudflare Workers, with its database on D1. See wrangler.jsonc.

import { forget, handle } from './links.ts';
import { sqlStore } from './store.ts';
import { teller } from './tell.ts';

/** The parts of Cloudflare's own types used here. */
interface Env {
  DB: { prepare(statement: string): { bind(...values: (string | number)[]): { all(): Promise<{ results: Record<string, unknown>[] }> } } };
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

const storeOf = (env: Env) => sqlStore(async (statement, ...values) => (await env.DB.prepare(statement).bind(...values).all()).results);

export default {
  /** Once a day (triggers in wrangler.jsonc). */
  scheduled(_event: unknown, env: Env): Promise<void> {
    return forget({ store: storeOf(env) });
  },
  fetch(request: Request, env: Env): Promise<Response> {
    const store = storeOf(env);
    const limiter = env.NEW_LINKS;
    return handle(
      request,
      {
        store,
        allow: limiter && (async (visitor) => (await limiter.limit({ key: visitor })).success),
        tell: env.REPORT_WEBHOOK ? teller(env.REPORT_WEBHOOK) : undefined,
        secret: env.REPORT_WEBHOOK,
        addStart: env.ADD_START,
      },
      visitorOf(request.headers.get('cf-connecting-ip') ?? ''),
    );
  },
};
