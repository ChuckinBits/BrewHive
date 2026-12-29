// Keeps this device in sync while BrewHive is open: soon after something changes, when it's opened or
// comes back online, and once a minute. Does nothing until sync is turned on (components/SyncCard.tsx).

import { useSyncExternalStore } from 'react';
import { notify, subscribe } from '../db/idb.ts';
import { ensureOgEntries, ensureStarterIngredients } from '../db/store.ts';
import { changeSyncState, devicePhotos, deviceStore, readSyncState, unlinkDevice, type SyncState } from '../db/syncDevice.ts';
import { cloudConfig } from './cloudAddress.ts';
import { isDemo } from './demo.ts';
import { fromBase64Url } from './shortLink.ts';
import { SyncError, syncApi, type DeviceApi } from './syncApi.ts';
import { syncNow, waitingToSend, type SyncDeviceStore, type SyncResult } from './syncEngine.ts';
import { recordKeys } from './syncKeys.ts';
import { isPhotoWaiting, newMarks, photoWork, syncPhotos, type PhotoMarks } from './syncPhotos.ts';
import { placeOf, type SyncKey } from './syncScope.ts';
import { readEarlier, stamped, type Earlier, type GoBack } from './syncEarlier.ts';
import type { SyncRecord } from './syncMerge.ts';

const { address, own } = cloudConfig({ VITE_CLOUD_URL: import.meta.env.VITE_CLOUD_URL });
/** Your own server's name, or null on BrewHive Cloud. */
export const ownServer: string | null = own ? new URL(address).host : null;

// The preview can't reach the internet, so it has a stand-in on the device. The app is built without it.
export const api = !import.meta.env.PROD && isDemo() ? syncApi(address, async (url, options) => (await import('./syncDemo.ts')).demoSync(url, options)) : syncApi(address);

/** Where a link code's QR code goes. */
export const syncPage = (): string => `${window.location.href.split('#')[0]}#/sync`;
/** For reporting abuse, and for help with an account on BrewHive Cloud. */
export const SUPPORT = 'support@brewhive.app';

export interface SyncActivity {
  working: boolean;
  /** Changes here that haven't been sent. */
  waiting: number;
  /** Records here that are too big to send. */
  tooBig: number;
  /** Why the last try stopped (see SyncError), or null. */
  problem: string | null;
  /** How many records have synced, during the first sync. Null before it starts and once it's over. */
  done: number | null;
  /** How many photos were sent and got, out of those there are to do. Null when there are none. */
  photos: { done: number; total: number } | null;
  /** Photos that stay on this device for now, and why. */
  photosHeld: number;
  photosWhy: 'space' | 'off' | 'big' | null;
  /** The rest of the photos come tomorrow. */
  photosLater: boolean;
}
const QUIET: SyncActivity = { working: false, waiting: 0, tooBig: 0, problem: null, done: null, photos: null, photosHeld: 0, photosWhy: null, photosLater: false };
let activity = QUIET;
/** Which those are, so they aren't tried again and again. */
let tooBig = new Set<string>();
/** What's known about the photos of the account this device is linked to. */
let marks: PhotoMarks & { token: string } = { token: '', ...newMarks() };
const marksFor = (token: string) => (marks.token === token ? marks : (marks = { token, ...newMarks() }));
const watchers = new Set<() => void>();
function show(change: Partial<SyncActivity>): void {
  activity = { ...activity, ...change };
  for (const w of watchers) w();
}
export const useSyncActivity = (): SyncActivity =>
  useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => activity,
  );

const SETTLE_MS = 2000;
const EVERY_MS = 60_000;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<SyncResult | null> | null = null;
let photosRunning: Promise<void> | null = null;

/** Someone's in the middle of something: a form would save over what arrived meanwhile. */
function isEditing(): boolean {
  const on = document.activeElement;
  return /\/(new|edit)(\?|$)/.test(window.location.hash) || document.body.classList.contains('sheet-open') || on instanceof HTMLInputElement || on instanceof HTMLTextAreaElement;
}

/** How long to wait for another window that's syncing. It may be paused, and then it never finishes. */
const TURN_MS = 30_000;
/** One tab at a time, where the browser can say so. Null when another one keeps the turn. */
async function alone<T>(run: () => Promise<T>): Promise<T | null> {
  if (!navigator.locks) return run();
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), TURN_MS);
  let mine = false;
  try {
    return (await navigator.locks.request('brewhive-sync', { signal: waiting.signal }, () => {
      mine = true;
      clearTimeout(timer);
      return run();
    })) as T;
  } catch (e) {
    if (mine || !waiting.signal.aborted) throw e;
    show({ problem: 'window' });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The device's own database, except that nothing from other devices is saved while BrewHive is in the
 * background: a phone can pause it there at any moment, and halfway through a save it would keep the
 * database locked. What's here is still sent, so a change made just before leaving gets there.
 */
function deviceInFront({ token, syncedAt }: SyncState): SyncDeviceStore & { saved: boolean } {
  const device = deviceStore(token);
  let synced = new Set<string>();
  return {
    /** Whether anything came in that screens should show. */
    saved: false,
    async read() {
      const all = await device.read();
      synced = new Set(all.synced.keys());
      if (!syncedAt) show({ done: synced.size });
      return { ...all, notYet: isPhotoWaiting(all, marksFor(token)) };
    },
    async save(write) {
      if (write.records.length && document.visibilityState === 'hidden') throw new SyncError('background');
      const done = await device.save(write);
      if (done && write.records.length) this.saved = true;
      if (done && !syncedAt) {
        for (const { key } of write.synced) synced.add(key);
        show({ done: synced.size, problem: null });
      }
      return done;
    },
  };
}

/**
 * Syncs now, then carries on with the photos without being waited for. Null when sync is off, or it
 * didn't work, which useSyncActivity says.
 */
export function syncThisDevice(): Promise<SyncResult | null> {
  running ??= alone(round)
    .then((result) => {
      if (result) photosRunning ??= photosAlone(photoRound).finally(() => (photosRunning = null));
      return result;
    })
    .finally(() => {
      running = null;
    });
  return running;
}
/** For the button: tries again what couldn't be done before. */
export function syncAgain(): Promise<SyncResult | null> {
  marks.stopped = null;
  marks.later = false;
  marks.stuck.clear();
  marks.missing.clear();
  return syncThisDevice();
}

/**
 * Photos can take minutes, so they have a turn of their own and records sync meanwhile. A window that keeps
 * it too long may be paused, so then it's taken: at worst both send the same photo, which is fine.
 */
async function photosAlone(run: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return run();
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), TURN_MS);
  let mine = false;
  const go = () => {
    mine = true;
    clearTimeout(timer);
    return run();
  };
  try {
    await navigator.locks.request('brewhive-sync-photos', { signal: waiting.signal }, go);
  } catch {
    // Taken by another window later on is fine too.
    if (!mine) await navigator.locks.request('brewhive-sync-photos', { steal: true }, go).catch(() => {});
  } finally {
    clearTimeout(timer);
  }
}

/** How often screens hear about photos that came, as they read everything again each time. */
const TELL_MS = 2000;
/** A server that was full or keeps no photos is asked again after this. */
const PHOTOS_AGAIN_MS = 10 * 60_000;
/** After photos failed, a change to something else doesn't start them again before this. */
let photosAgainAt = 0;

/** Never fails: what goes wrong is shown, and it's tried again after the next sync. */
async function photoRound(): Promise<void> {
  const state = await readSyncState();
  if (!state || state.removed) return;
  const marks = marksFor(state.token);
  const device = deviceStore(state.token);
  const photos = devicePhotos(state.token);
  let looks = 0;
  let told = Date.now();
  let untold = false;
  try {
    const wasStopped = marks.stopped;
    const wasLater = marks.later;
    await syncPhotos({
      api: deviceApi(state),
      keys: await recordKeys(fromBase64Url(state.dataKey)),
      marks,
      photos: {
        ...photos,
        async save(id, jpeg) {
          front();
          const saved = await photos.save(id, jpeg);
          untold ||= saved;
          if (untold && Date.now() - told > TELL_MS) {
            notify();
            untold = false;
            told = Date.now();
          }
          return saved;
        },
      },
      async look() {
        looks++;
        const read = await device.read();
        const work = photoWork(read, await photos.here(), marks);
        showPhotos(work.held.length);
        return work;
      },
      async records() {
        // A form that's open would save over what came in, so they go with the next sync.
        if (!isEditing()) await syncThisDevice();
      },
      ready: front,
      progress: (done, total) => show({ photos: { done, total } }),
    });
    if (marks.stopped && !wasStopped) setTimeout(() => (marks.stopped = null), PHOTOS_AGAIN_MS);
    if (marks.later && !wasLater) setTimeout(() => (marks.later = false), PHOTOS_AGAIN_MS);
  } catch (e) {
    const why = e instanceof SyncError ? e.why : (e as Error | null)?.name === 'QuotaExceededError' ? 'storage' : 'failed';
    if (!(e instanceof SyncError)) console.error(e);
    // Turned off meanwhile, or in the background: nothing to say.
    photosAgainAt = Date.now() + EVERY_MS;
    if (why !== 'background' && (await readSyncState())?.token === state.token) show({ problem: why });
  } finally {
    show({ photos: null, photosLater: marks.later });
    if (untold) notify();
  }
  if (looks > 1 && (await readSyncState())?.token === state.token) show({ waiting: (await countWaiting(state)).waiting });
}
/** As in deviceInFront: nothing is saved from the background. */
function front(): void {
  if (document.visibilityState === 'hidden') throw new SyncError('background');
}
const showPhotos = (held: number) => show({ photosHeld: held, photosWhy: held ? (marks.stopped ?? 'big') : null });

async function round(): Promise<SyncResult | null> {
  const state = await readSyncState();
  if (!state || state.removed) return null;
  show({ working: true });
  const device = deviceInFront(state);
  try {
    const result = await syncNow(device, deviceApi(state), await recordKeys(fromBase64Url(state.dataKey)));
    tooBig = new Set(result.tooBig);
    if (result.received) {
      // Units decide what untouched starters are measured in, and OG entries follow their batches.
      await ensureStarterIngredients();
      await ensureOgEntries();
    }
    await changeSyncState(state.token, (now) => ({ syncedAt: new Date().toISOString(), clashes: [...now.clashes, ...result.clashes].slice(-MAX_CLASHES) }));
    show({ working: false, problem: null, done: null, tooBig: tooBig.size, waiting: (await countWaiting(state)).waiting });
    return result;
  } catch (e) {
    const why = e instanceof SyncError ? e.why : 'failed';
    // Not a problem: it carries on when BrewHive is back in front.
    if (why === 'background') {
      show({ working: false });
      return null;
    }
    if (!(e instanceof SyncError)) console.error(e);
    if (why === 'removed') await changeSyncState(state.token, () => ({ removed: true }));
    show({ working: false, problem: why, waiting: await countWaiting(state).then((n) => n.waiting, () => activity.waiting) });
    return null;
  } finally {
    if (device.saved) notify();
  }
}
const MAX_CLASHES = 50;

/** Leaves out what can't be sent, which would otherwise be tried again and again. `ready` is without photos that aren't sent yet. */
async function countWaiting(state: SyncState): Promise<{ waiting: number; ready: number }> {
  const read = await deviceStore(state.token).read();
  const waiting = waitingToSend(read).filter(([key]) => !tooBig.has(key));
  if (!waiting.some(([key]) => placeOf(key).store === 'photos')) return { waiting: waiting.length, ready: waiting.length };
  const { send, drop, held } = photoWork(read, await devicePhotos(state.token).here(), marksFor(state.token));
  return { waiting: waiting.length - held.length, ready: waiting.length - held.length - send.length - drop.length };
}
/** How many records the first sync has: what's in the synced brew log, and what this device will send. Its photos come after. */
export async function countFirst(there: Iterable<string> = []): Promise<number> {
  const here = await deviceStore('').read();
  return new Set([...there, ...waitingToSend({ ...here, synced: new Map() }).map(([key]) => key).filter((key) => placeOf(key).store !== 'photos')]).size;
}
export const deviceApi = (state: Pick<SyncState, 'token'>): DeviceApi => api.as(state.token);

async function afterChange(): Promise<void> {
  const state = await readSyncState();
  if (!state || state.removed) return;
  if (isEditing()) return soon();
  const { waiting, ready } = await countWaiting(state);
  if (waiting !== activity.waiting) show({ waiting });
  // Each sync saves when it was, which is a change too: photos on their way, or that just failed, don't start another.
  if (photosRunning || Date.now() < photosAgainAt ? ready : waiting) await syncThisDevice();
}
function soon(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void afterChange().catch((e) => console.error(e)), SETTLE_MS);
}

let started = false;
/** Called once BrewHive is open. */
export function startSync(): void {
  if (started) return;
  started = true;
  const now = () => {
    if (document.visibilityState === 'visible' && !isEditing()) void syncThisDevice();
  };
  subscribe(soon);
  window.addEventListener('online', now);
  document.addEventListener('visibilitychange', now);
  setInterval(now, EVERY_MS);
  now();
}

/** Stops syncing on this device, and tells the server if it can. The brew log stays here. */
export async function stopSync(everywhere = false): Promise<void> {
  const state = await readSyncState();
  if (!state) return;
  if (everywhere) await deviceApi(state).removeAccount();
  else if (!state.removed) await deviceApi(state).removeDevice('me').catch(() => {});
  await unlinkDevice();
  show(QUIET);
}

/** Going back to an earlier day: what the server has kept, and what this device has now of what syncs. */
export async function lookEarlier(state: SyncState): Promise<{ earlier: Earlier; records: Map<SyncKey, SyncRecord> }> {
  // So that it's compared with the newest there is. Asking for the copies says why, when it can't.
  await syncThisDevice();
  const earlier = await readEarlier(deviceApi(state), await recordKeys(fromBase64Url(state.dataKey)));
  const { records, staysHere } = await deviceStore(state.token).read();
  return { earlier, records: new Map([...records].filter(([key, record]) => !staysHere(key, record))) };
}
/** Saves it here, and then it syncs. False, saving nothing, when something changed since it was looked at. */
export async function goBack(state: SyncState, changes: GoBack[]): Promise<boolean> {
  if (!(await deviceStore(state.token).save({ records: stamped(changes, new Date().toISOString()), synced: [] }))) return false;
  await ensureStarterIngredients();
  await ensureOgEntries();
  notify();
  void syncThisDevice();
  return true;
}

/** What to say about each reason sync can stop. */
export function whyText(why: string, server = ownServer ? 'Your server' : 'BrewHive Cloud'): string {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const reasons: Record<string, string> = {
    offline: offline ? 'You’re offline. Try again once you’re back online.' : `${server} can’t be reached right now. Check your internet and try again.`,
    busy: `${server} is having trouble right now. Try again in a little while.`,
    fast: 'That’s a lot of tries at once. Wait a minute, then try again.',
    off: `Sync isn’t set up on ${ownServer ? 'your server' : 'BrewHive Cloud'} yet.`,
    code: 'That code doesn’t work. Check it for a mistake. Each one can only be used once.',
    devices: 'The most devices are linked already. Remove one on another device first.',
    links: `Too many devices were linked to this account lately. Try again in a few weeks, or write to ${SUPPORT}.`,
    paused: `Sync is paused because of unusual activity on this account. Please write to ${SUPPORT}.`,
    link: 'That code doesn’t work. It may have been used, or run out after 10 minutes. Get a new one on your other device.',
    recovery: 'No synced brew log has this key. If you made a new one later, only that one works.',
    space: 'Your synced brew log is full, so new changes stay on this device.',
    storage: 'There isn’t enough space on this device for the rest of your photos. Free some up, and they come by themselves.',
    ended: 'Your time has run out, so changes stay on this device. Everything here is still yours.',
    endless: 'Your sync has no end date, so there’s nothing to add to. The code is still good.',
    update: 'Another device has a newer BrewHive. Close this one and open it again to update it.',
    removed: 'This device isn’t linked any more.',
    window: 'Another BrewHive window on this device is still syncing, or paused in the background. Close it, then try again.',
    missing: `${ownServer ? 'Your server is from before BrewHive could do this. Update it' : 'BrewHive Cloud can’t do this yet. Try again later'}.`,
    insecure: 'Sync needs a secure (https) address, and this copy of BrewHive isn’t on one.',
  };
  return reasons[why] ?? 'Something went wrong. Try again.';
}
