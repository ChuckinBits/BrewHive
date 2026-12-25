// Syncing the photos themselves. Their records sync like everything else (syncEngine.ts); each JPEG is a
// file of its own on the server, sent before its record and deleted before its record says so. So a photo
// another device hears of is always there to get. One at a time, and it can stop at any point: what's left
// to do is found by looking, not kept.

import type { SyncDeviceStore } from './syncEngine.ts';
import { SyncError, type DeviceApi } from './syncApi.ts';
import type { RecordKeys } from './syncKeys.ts';
import type { SyncRecord } from './syncMerge.ts';
import { keyOf, placeOf, type SyncKey } from './syncScope.ts';

type Read = Awaited<ReturnType<SyncDeviceStore['read']>>;

/** The JPEGs on this device. */
export interface PhotoStore {
  /** The ids of those that are here. */
  here(): Promise<Set<string>>;
  read(id: string): Promise<ArrayBuffer | null>;
  /** False when it isn't wanted any more: the photo was deleted, or this device unlinked. */
  save(id: string, jpeg: ArrayBuffer): Promise<boolean>;
}

/** What this device knows until BrewHive is closed. Forgetting it only means asking again. */
export interface PhotoMarks {
  /** Sent, and deleted, on the server, though their records haven't said so yet. */
  sent: Set<string>;
  gone: Set<string>;
  /** Can't be sent: too big, or not readable here. */
  stuck: Set<string>;
  /** Not on the server after all. */
  missing: Set<string>;
  /** Why none can be sent for now: 'space', or 'off' on a server that keeps no photos. */
  stopped: 'space' | 'off' | null;
  /** No more can be had today: too many were already, by all the devices together. */
  later: boolean;
}
export const newMarks = (): PhotoMarks => ({ sent: new Set(), gone: new Set(), stuck: new Set(), missing: new Set(), stopped: null, later: false });

const kept = (r: SyncRecord | undefined) => !!r && !r.deletedAt;
const bytesOf = (r: SyncRecord) => Number(r.bytes) || 0;
/** A photo's file on the server is named after this. */
const nameOf = (keys: RecordKeys, id: string) => keys.nameOf(keyOf('photoFiles', id));

/** Whether a photo's record has to wait, as the file isn't there yet, or isn't deleted yet. */
export function isPhotoWaiting({ synced }: Pick<Read, 'synced'>, marks: PhotoMarks): (key: SyncKey, record: SyncRecord) => boolean {
  return (key, record) => {
    const { store, id } = placeOf(key);
    if (store !== 'photos') return false;
    const there = kept(synced.get(key)?.record) || marks.sent.has(id);
    return kept(record) ? !there : there && !marks.gone.has(id);
  };
}

export interface PhotoWork {
  /** To send, get and delete on the server: photo ids, newest first. */
  send: string[];
  get: { id: string; bytes: number }[];
  drop: string[];
  /** Ones that stay on this device for now, as they can't be sent. */
  held: string[];
}

export function photoWork(read: Read, here: Set<string>, marks: PhotoMarks): PhotoWork {
  const work: PhotoWork = { send: [], get: [], drop: [], held: [] };
  const waits = isPhotoWaiting(read, marks);
  const all = [...read.records].filter(([key, r]) => placeOf(key).store === 'photos' && !read.staysHere(key, r));
  for (const [key, record] of all.sort(([, a], [, b]) => (String(a.takenAt) < String(b.takenAt) ? 1 : -1))) {
    const { id } = placeOf(key);
    // The records have caught up: from here on, they say it.
    const there = read.synced.get(key)?.record;
    if (kept(there)) marks.sent.delete(id);
    else if (there) marks.gone.delete(id);
    if (waits(key, record)) {
      if (!kept(record)) work.drop.push(id);
      // One that isn't here can only be brought back: it was deleted, and going back to an earlier day (syncEarlier.ts) undid that.
      else if (marks.stuck.has(id) || (here.has(id) ? marks.stopped : !there?.deletedAt)) work.held.push(id);
      else work.send.push(id);
    } else if (kept(record) && kept(there) && !here.has(id) && !marks.missing.has(id) && !marks.later) work.get.push({ id, bytes: bytesOf(record) });
  }
  return work;
}

/** Photos sent before their records are, so a long line of them gets to the other devices bit by bit. */
const SEND_AT_ONCE = 10;

export interface PhotoRun {
  photos: PhotoStore;
  api: DeviceApi;
  keys: RecordKeys;
  marks: PhotoMarks;
  /** What there is to do now. */
  look(): Promise<PhotoWork>;
  /** Syncs the records. */
  records(): Promise<void>;
  /** Before each photo that's got. Throws when nothing should be saved now. */
  ready?(): void;
  /** How many of all of them are done. */
  progress?(done: number, total: number): void;
}

/** Deletes, sends and gets until there's nothing more to do. */
export async function syncPhotos({ photos, api, keys, marks, look, records, ready, progress }: PhotoRun): Promise<{ sent: number; got: number }> {
  let [sent, got] = [0, 0];
  let work = await look();
  const show = (left: number) => progress?.(sent + got, sent + got + left);
  while (work.drop.length || work.send.length) {
    for (const id of work.drop) await drop(id);
    const now = work.send.slice(0, SEND_AT_ONCE);
    for (const [i, id] of now.entries()) {
      show(work.send.length + work.get.length - i);
      if (await send(id)) sent++;
    }
    await records();
    work = await look();
  }
  for (const [i, { id, bytes }] of work.get.entries()) {
    show(work.get.length - i);
    ready?.();
    if (await get(id, bytes)) got++;
    if (marks.later) break;
  }
  return { sent, got };

  async function drop(id: string): Promise<void> {
    try {
      await api.removePhoto(await nameOf(keys, id));
      // There may be space again.
      marks.stopped = null;
    } catch (e) {
      if (!isOff(e)) throw e;
    }
    marks.sent.delete(id);
    marks.gone.add(id);
  }
  async function send(id: string): Promise<boolean> {
    const jpeg = await photos.read(id);
    if (jpeg && marks.stopped) return false;
    const name = await nameOf(keys, id);
    try {
      if (jpeg) await api.addPhoto(name, await keys.lockPhoto(name, jpeg));
      else await api.bringBackPhoto(name);
    } catch (e) {
      // Not on the server any more either: deleted meanwhile, or lost.
      if (isOff(e) && !jpeg) marks.stuck.add(id);
      else if (isOff(e)) marks.stopped = 'off';
      else if (e instanceof SyncError && e.why === 'space') marks.stopped = 'space';
      else if (e instanceof SyncError && e.why === 'big') marks.stuck.add(id);
      else throw e;
      return false;
    }
    marks.gone.delete(id);
    marks.sent.add(id);
    return true;
  }
  async function get(id: string, bytes: number): Promise<boolean> {
    const name = await nameOf(keys, id);
    let jpeg: ArrayBuffer;
    try {
      const locked = await api.photo(name, bytes);
      jpeg = await keys.openPhoto(name, locked);
    } catch (e) {
      if (e instanceof SyncError && e.why === 'later') marks.later = true;
      else if (e instanceof SyncError && !isOff(e)) throw e;
      else marks.missing.add(id);
      return false;
    }
    return photos.save(id, jpeg);
  }
}

/** A server that keeps no photos, or one from before they could be synced ('missing', which a photo that isn't there gives too). */
const isOff = (e: unknown) => e instanceof SyncError && (e.why === 'off' || e.why === 'missing');
