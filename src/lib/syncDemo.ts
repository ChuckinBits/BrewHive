// The sync server's stand-in for hosted previews (demo.ts), which can't reach the internet. It's the real
// server's code (server/src/sync.ts), with what it keeps in this browser. A pretend computer links when a
// code is shown, and typing BREW BREW BREW links to a brew log that's already there. The app itself is
// built without this file (sync.ts).

import { handleSync } from '../../server/src/sync.ts';
import type { Account, Change, LinkedDevice, Row, SyncStore } from '../../server/src/syncStore.ts';
import { fromBase64Url } from './shortLink.ts';
import { join, nameThisDevice, newAccount, turnOn, type SyncAccount } from './syncAccount.ts';
import { syncApi } from './syncApi.ts';
import { syncNow } from './syncEngine.ts';
import { linkOpener, lockDataKey, recordKeys } from './syncKeys.ts';
import { memoryDevice } from './syncMemory.ts';
import { keyOf } from './syncScope.ts';

export const DEMO_LINK = 'BREW BREW BREW';
const KEY = 'brewhive-demo-sync';

interface Kept {
  accounts: (Account & { recovery: string; wrapped: string })[];
  devices: { id: string; account: string; token: string; name: string; seen: string }[];
  links: { account: string; code: string; wrapped: string; expires: number }[];
  records: (Row & { account: string })[];
}
let kept: Kept | null = null;
function all(): Kept {
  if (kept) return kept;
  try {
    kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null;
  } catch {
    // Starts over.
  }
  return (kept ??= { accounts: [], devices: [], links: [], records: [] });
}
function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(all()));
  } catch {
    // Storage is off or full here: it lasts until the page is reloaded.
  }
}

const recordsOf = (account: string) => all().records.filter((r) => r.account === account);
const store: SyncStore = {
  // Any code turns it on here.
  useCode: async () => 0,
  async addAccount(a) {
    if (!all().accounts.some((x) => x.recovery === a.recovery)) all().accounts.push({ id: a.id, until: a.until, recovery: a.recovery, wrapped: a.wrapped });
    return all().accounts.find((x) => x.recovery === a.recovery)!;
  },
  async byRecovery(recovery) {
    const a = all().accounts.find((x) => x.recovery === recovery);
    return a ? { account: a.id, wrapped: a.wrapped } : null;
  },
  async setRecovery(account, recovery, wrapped) {
    Object.assign(all().accounts.find((a) => a.id === account)!, { recovery, wrapped });
  },
  async removeAccount(account) {
    kept = { accounts: all().accounts.filter((a) => a.id !== account), devices: all().devices.filter((d) => d.account !== account), links: all().links.filter((l) => l.account !== account), records: all().records.filter((r) => r.account !== account) };
  },
  async addDevice(d) {
    all().devices.push({ id: d.id, account: d.account, token: d.token, name: '', seen: d.day });
    return true;
  },
  async device(token): Promise<LinkedDevice | null> {
    const d = all().devices.find((x) => x.token === token);
    return d ? { id: d.id, seen: d.seen, account: all().accounts.find((a) => a.id === d.account)! } : null;
  },
  async sawDevice(id, day) {
    all().devices.find((d) => d.id === id)!.seen = day;
  },
  async nameDevice(id, name) {
    all().devices.find((d) => d.id === id)!.name = name;
  },
  devices: async (account) => all().devices.filter((d) => d.account === account).map(({ id, name, seen }) => ({ id, name, seen })),
  async removeDevice(account, id) {
    all().devices = all().devices.filter((d) => d.account !== account || d.id !== id);
  },
  async addLink(l) {
    all().links = [...all().links.filter((x) => x.account !== l.account), l];
  },
  async takeLink(code, now) {
    const link = all().links.find((l) => l.code === code && l.expires > now);
    if (!link) return null;
    all().links = all().links.filter((l) => l !== link);
    return { account: link.account, wrapped: link.wrapped };
  },
  async forgetLinks() {},
  size: async (account) => ({ records: recordsOf(account).length, bytes: 0 }),
  async write(account, changes: Change[]) {
    let seq = Math.max(0, ...recordsOf(account).map((r) => r.seq));
    const saved: { id: string; seq: number }[] = [];
    for (const c of changes) {
      const old = recordsOf(account).find((r) => r.id === c.id);
      if ((old?.seq ?? 0) !== c.base) continue;
      all().records = [...all().records.filter((r) => r !== old), { account, id: c.id, seq: ++seq, data: c.data }];
      saved.push({ id: c.id, seq });
    }
    return saved;
  },
  numbers: async (account, ids) => recordsOf(account).filter((r) => ids.includes(r.id)).map(({ id, seq }) => ({ id, seq })),
  read: async (account, since) => ({ records: recordsOf(account).filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq).map(({ id, seq, data }) => ({ id, seq, data })), more: false }),
};

const PLACE = 'https://preview.invalid';
const ask = async (url: string, options: RequestInit): Promise<Response> => {
  const { pathname, search } = new URL(url);
  const response = await handleSync(new Request(PLACE + pathname + search, { method: options.method, headers: options.headers, body: options.body }), { store, ownCode: '' });
  if (options.method !== 'GET') save();
  return response;
};
const direct = syncApi(PLACE, ask);

export async function demoSync(url: string, options: RequestInit): Promise<Response> {
  if (url.endsWith('/join')) await haveExample();
  // As long as a slow connection takes, so there's time to see how syncing looks.
  if (/\/records\b/.test(url)) await new Promise((r) => setTimeout(r, 700));
  return ask(url, options);
}

const brew = (id: string, name: string, icon: string, notes: string) => {
  const now = new Date().toISOString();
  return { id, name, recipeId: null, beverageType: 'mead' as const, style: 'Cyser', startDate: now.slice(0, 10), status: 'primary', volumeL: 3.7854, volumeUnit: 'gal', og: 1.095, targetFG: 1.005, ingredients: [], notes, rating: null, icon, createdAt: now, updatedAt: now, deletedAt: null };
};

/** Syncs some batches from a device that's only pretend. */
async function sendFrom(account: SyncAccount, name: string, batches: ReturnType<typeof brew>[]): Promise<void> {
  const pretend = direct.as(account.token);
  await nameThisDevice(pretend, account, name);
  const device = memoryDevice();
  const keys = await recordKeys(fromBase64Url(account.dataKey));
  await syncNow(device, pretend, keys);
  for (const b of batches) device.records.set(keyOf('batches', b.id), b);
  await syncNow(device, pretend, keys);
  save();
}

/** A brew log to link to, with a code that always works. */
async function haveExample(): Promise<void> {
  const opener = (await linkOpener(DEMO_LINK))!;
  if (all().links.some((l) => l.code === opener.hash)) return;
  const { account } = await turnOn(direct, '', await newAccount());
  await sendFrom(account, 'Old phone', [brew('demo-sync-1', 'Orchard Cyser', 'apple', 'From the pretend phone in this preview.'), brew('demo-sync-2', 'Harvest Cyser', 'apple', 'From the pretend phone in this preview.')]);
  await direct.as(account.token).addLink(opener.hash, await lockDataKey(fromBase64Url(account.dataKey), opener));
}

/** A pretend computer that types the code shown here, and has a batch of its own. */
export async function pretendComputer(code: string): Promise<void> {
  const account = await join(direct, code);
  await sendFrom(account, 'Pretend computer', [brew(`demo-computer-${Date.now()}`, 'Made on the computer', 'honey', 'This came from the pretend computer in this preview.')]);
}
