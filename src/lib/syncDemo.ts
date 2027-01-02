// The sync server's stand-in for hosted previews (demo.ts), which can't reach the internet. It's the real
// server's code (server/src/sync.ts), with what it keeps in this browser. A pretend computer links when a
// code is shown, and typing BREW BREW BREW links to a brew log that's already there. The app itself is
// built without this file (sync.ts).

import { handleSync, type PhotoFiles } from '../../server/src/sync.ts';
import type { Account, Change, EarlierRow, LinkedDevice, Row, SyncStore } from '../../server/src/syncStore.ts';
import { fromBase64Url } from './shortLink.ts';
import { join, nameThisDevice, newAccount, turnOn, type SyncAccount } from './syncAccount.ts';
import { syncApi } from './syncApi.ts';
import { syncNow } from './syncEngine.ts';
import { linkOpener, lockDataKey, recordKeys } from './syncKeys.ts';
import { memoryDevice } from './syncMemory.ts';
import { keyOf } from './syncScope.ts';

export const DEMO_LINK = 'BREW BREW BREW';
const KEY = 'brewhive-demo-sync';
const DEMO_DAYS = 23;

interface Kept {
  accounts: (Account & { recovery: string; wrapped: string; pausedFrom?: number })[];
  devices: { id: string; account: string; token: string; name: string; seen: string }[];
  links: { account: string; code: string; wrapped: string; expires: number }[];
  records: (Row & { account: string })[];
  photos?: { account: string; id: string; size: number; ready: boolean; deleted?: boolean }[];
  earlier?: (EarlierRow & { account: string })[];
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

const photosOf = (account: string) => (all().photos ??= []).filter((p) => p.account === account);
/** The photos themselves, until the page is closed: they'd fill what a page can keep this way. */
const files = new Map<string, Uint8Array<ArrayBuffer>>();
const photoFiles: PhotoFiles = {
  async put(path, body, size) {
    files.set(path, new Uint8Array(await new Response(body).arrayBuffer()));
    return files.get(path)!.length === size;
  },
  async get(path) {
    const file = files.get(path);
    return file ? { body: new Response(file).body!, size: file.length } : null;
  },
  async remove(paths) {
    for (const path of paths) files.delete(path);
  },
};
const PHOTOS_EACH = 1_000_000_000;

const recordsOf = (account: string) => all().records.filter((r) => r.account === account);
const store: SyncStore = {
  // Any code turns it on here, with few enough days left to see how that looks.
  useCode: async () => DEMO_DAYS,
  // And any other adds a year.
  async addCode(_, account, day) {
    const a = all().accounts.find((x) => x.id === account)!;
    if (!a.until) return null;
    const until = new Date(a.until > day ? a.until : day);
    until.setUTCDate(until.getUTCDate() + 365);
    a.until = until.toISOString().slice(0, 10);
    return { days: 365, until: a.until, again: false };
  },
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
    kept = { accounts: all().accounts.filter((a) => a.id !== account), devices: all().devices.filter((d) => d.account !== account), links: all().links.filter((l) => l.account !== account), records: all().records.filter((r) => r.account !== account), photos: (all().photos ?? []).filter((p) => p.account !== account), earlier: (all().earlier ?? []).filter((e) => e.account !== account) };
  },
  async addDevice(d) {
    all().devices.push({ id: d.id, account: d.account, token: d.token, name: '', seen: d.day });
    return 'added';
  },
  async device(token): Promise<LinkedDevice | null> {
    const d = all().devices.find((x) => x.token === token);
    if (!d) return null;
    const { id, until, pausedFrom = Infinity } = all().accounts.find((a) => a.id === d.account)!;
    return { id: d.id, seen: d.seen, account: { id, until, paused: Date.now() > pausedFrom ? '9999-12-31' : '', held: false } };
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
  standing: async () => ({ paused: '', held: false }),
  async hideAccount() {},
  goneAccounts: async () => [],
  countLink: async () => true,
  countDownload: async () => true,
  async forgetUsage() {},
  size: async (account) => ({ records: recordsOf(account).length, bytes: recordsOf(account).reduce((n, r) => n + r.data.length, 0) }),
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
  async keepEarlier(account, changes, at) {
    const list = (all().earlier ??= []);
    for (const { id, base } of changes) {
      const old = recordsOf(account).find((r) => r.id === id && r.seq === base);
      if (old && !list.some((e) => e.account === account && e.id === id && e.at === at)) list.push({ account, id, at, data: old.data });
    }
  },
  earlier: async (account) => ({ changes: (all().earlier ?? []).filter((e) => e.account === account).sort((a, b) => a.at - b.at).map(({ id, at, data }) => ({ id, at, data })), more: false, cut: 0 }),
  async forgetEarlier() {},
  photoSize: async (account, id) => photosOf(account).find((p) => p.id === id && p.ready && !p.deleted && files.has(`${account}/${id}`))?.size ?? null,
  async expectPhoto({ account, id, size }) {
    await store.forgetPhotos([{ account, id }], '');
    all().photos!.push({ account, id, size, ready: false });
    return true;
  },
  async havePhoto(account, id) {
    for (const p of photosOf(account)) if (p.id === id) p.ready = true;
  },
  async deletePhoto(account, id) {
    for (const p of photosOf(account)) if (p.id === id) p.deleted = true;
  },
  async bringBackPhoto(account, id) {
    const photo = photosOf(account).find((p) => p.id === id && p.deleted && files.has(`${account}/${id}`));
    if (photo) delete photo.deleted;
    return !!photo;
  },
  deletedPhotos: async (account) => photosOf(account).filter((p) => p.deleted && files.has(`${account}/${p.id}`)).map((p) => p.id),
  makeRoom: async () => false,
  async dropDeleted() {},
  unreadyPhotos: async () => [],
  async forgetPhotos(gone) {
    all().photos = (all().photos ?? []).filter((p) => !gone.some((g) => g.account === p.account && g.id === p.id));
  },
  async photoSpace(account) {
    const here = photosOf(account).filter((p) => !p.deleted);
    return { photos: here.length, bytes: here.reduce((n, p) => n + p.size, 0), gone: { photos: 0, bytes: 0 } };
  },
};

const PLACE = 'https://preview.invalid';
/** The example's changes are made on earlier days. */
let daysAgo = 0;
const ask = async (url: string, options: RequestInit): Promise<Response> => {
  const { pathname, search } = new URL(url);
  const request = new Request(PLACE + pathname + search, { method: options.method, headers: options.headers, body: options.body });
  // A browser says how long a body is only once it's sent.
  if (options.body instanceof ArrayBuffer) Object.defineProperty(request, 'headers', { value: new Headers([...request.headers, ['Content-Length', String(options.body.byteLength)]]) });
  const response = await handleSync(request, { store, photos: { files: photoFiles, bytes: PHOTOS_EACH, allBytes: PHOTOS_EACH }, ownCode: '', now: () => new Date(Date.now() - daysAgo * 86_400_000) });
  if (options.method !== 'GET') save();
  return response;
};
const direct = syncApi(PLACE, ask);

export async function demoSync(url: string, options: RequestInit): Promise<Response> {
  if (url.endsWith('/join')) await haveExample();
  // As long as a slow connection takes, so there's time to see how syncing looks.
  if (/\/(records|photos)\b/.test(url)) await new Promise((r) => setTimeout(r, 700));
  const response = await ask(url, options);
  // For seeing what a pause looks like: the code PAUSED turns sync on, and soon after it's paused.
  if (url.endsWith('/accounts') && response.ok && /"code":"\s*paused/i.test(String(options.body))) {
    all().accounts.at(-1)!.pausedFrom ??= Date.now() + 8000;
    save();
  }
  // And with ENDED, its time ran out yesterday.
  if (url.endsWith('/accounts') && response.ok && /"code":"\s*ended/i.test(String(options.body))) {
    const until = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    all().accounts.at(-1)!.until = until;
    save();
    return Response.json({ until }, { status: 201 });
  }
  return response;
}

/** Something to see arrive: a glass of mead. */
async function pretendPhoto(): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 900 });
  const ctx = canvas.getContext('2d')!;
  const fill = (from: string, to: string) => {
    const color = ctx.createLinearGradient(0, 0, 0, 900);
    color.addColorStop(0, from);
    color.addColorStop(1, to);
    ctx.fillStyle = color;
  };
  fill('#5b4636', '#2c2019');
  ctx.fillRect(0, 0, 1200, 900);
  fill('#ffd98a', '#d98a1c');
  ctx.beginPath();
  ctx.ellipse(600, 380, 210, 250, 0, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = '#ffe9b8';
  ctx.beginPath();
  ctx.ellipse(600, 380, 210, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#efe4d2';
  ctx.fillRect(590, 628, 20, 150);
  ctx.beginPath();
  ctx.ellipse(600, 785, 130, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  return new Promise((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error('No picture'))), 'image/jpeg', 0.85));
}

const brew = (id: string, name: string, icon: string, notes: string) => {
  const now = new Date().toISOString();
  return { id, name, recipeId: null, beverageType: 'mead' as const, style: 'Cyser', startDate: now.slice(0, 10), status: 'primary', volumeL: 3.7854, volumeUnit: 'gal', og: 1.095, targetFG: 1.005, ingredients: [], notes, rating: null, icon, createdAt: now, updatedAt: now, deletedAt: null, coverPhotoId: null as string | null };
};

/** Syncs some batches from a device that's only pretend. */
async function sendFrom(account: SyncAccount, name: string, batches: ReturnType<typeof brew>[], jpeg?: Blob): Promise<ReturnType<typeof memoryDevice>> {
  const pretend = direct.as(account.token);
  await nameThisDevice(pretend, account, name);
  const device = memoryDevice();
  const keys = await recordKeys(fromBase64Url(account.dataKey));
  await syncNow(device, pretend, keys);
  if (jpeg) {
    // On the first batch, and its cover.
    const [batch] = batches;
    const id = `${batch.id}-photo`;
    const full = await jpeg.arrayBuffer();
    const file = await keys.nameOf(keyOf('photoFiles', id));
    await pretend.addPhoto(file, await keys.lockPhoto(file, full));
    const { createdAt, updatedAt, deletedAt } = batch;
    device.records.set(keyOf('photos', id), { id, batchId: batch.id, eventId: null, cellarId: null, recipeId: null, width: 1200, height: 900, bytes: full.byteLength, quality: 'standard', caption: 'Taken on the pretend device', takenAt: createdAt.slice(0, 16), frame: null, createdAt, updatedAt, deletedAt });
    batches[0] = { ...batch, coverPhotoId: id };
  }
  for (const b of batches) device.records.set(keyOf('batches', b.id), b);
  await syncNow(device, pretend, keys);
  save();
  return device;
}

/** A brew log to link to, with a code that always works. */
async function haveExample(): Promise<void> {
  const opener = (await linkOpener(DEMO_LINK))!;
  if (all().links.some((l) => l.code === opener.hash)) return;
  const { account } = await turnOn(direct, '', await newAccount());
  daysAgo = 3;
  const deleted = brew('demo-sync-3', 'Orange Blossom', 'orange', 'Deleted yesterday, by mistake.');
  const phone = await sendFrom(account, 'Old phone', [brew('demo-sync-1', 'Orchard Cyser', 'apple', 'From the pretend phone in this preview.'), brew('demo-sync-2', 'Harvest Cyser', 'apple', 'From the pretend phone in this preview.'), deleted], await pretendPhoto());
  // For Earlier days
  daysAgo = 1;
  const at = new Date(Date.now() - 86_400_000).toISOString();
  phone.records.set(keyOf('batches', deleted.id), { ...deleted, updatedAt: at, deletedAt: at });
  await syncNow(phone, direct.as(account.token), await recordKeys(fromBase64Url(account.dataKey)));
  daysAgo = 0;
  await direct.as(account.token).addLink(opener.hash, await lockDataKey(fromBase64Url(account.dataKey), opener));
}

/** A pretend computer that types the code shown here, and has a batch of its own. */
export async function pretendComputer(code: string): Promise<void> {
  const account = await join(direct, code);
  await sendFrom(account, 'Pretend computer', [brew(`demo-computer-${Date.now()}`, 'Made on the computer', 'honey', 'This came from the pretend computer in this preview.')], await pretendPhoto());
}
