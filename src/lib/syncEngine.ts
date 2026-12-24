// One round of syncing: takes what other devices changed, merges it with what changed here, and sends
// the result. The device keeps each record as it last synced, so what changed here is found by comparing,
// and nothing that saves a record has to know about sync. It can stop at any point and carry on later.

import { cleanRecord } from '../db/validate.ts';
import { canonical } from './restorePlan.ts';
import { SyncError, type DeviceApi, type SyncRow } from './syncApi.ts';
import type { RecordKeys } from './syncKeys.ts';
import { mergeRecords, type Clash, type SyncRecord } from './syncMerge.ts';
import { SYNC_STORES, cleanPhoto, cleanShared, keyOf, placeOf, type SyncKey } from './syncScope.ts';

/** What a record is sent as. Goes up when an older BrewHive would misread records, which then waits for an update. */
export const SYNC_FORMAT = 1;

/** A record as it last synced, and the number the server gave that. */
export interface Synced {
  seq: number;
  record: SyncRecord;
}

export interface SyncWrite {
  /** Records to save, with what each was when it was read (undefined: not there). */
  records: { key: SyncKey; was: SyncRecord | undefined; now: SyncRecord }[];
  synced: { key: SyncKey; synced: Synced }[];
  /** How far this device has read. */
  cursor?: number;
}

/** The device's own storage. */
export interface SyncDeviceStore {
  /** Everything that can sync (see syncScope.ts), deleted records too. `notYet` are ones to send later: see syncPhotos.ts. */
  read(): Promise<{ records: Map<SyncKey, SyncRecord>; synced: Map<SyncKey, Synced>; cursor: number; staysHere: (key: SyncKey, record: SyncRecord) => boolean; notYet?: (key: SyncKey, record: SyncRecord) => boolean }>;
  /** Saves all of it or none. False, saving nothing, when a record isn't as it was read any more. */
  save(write: SyncWrite): Promise<boolean>;
}

export interface SyncResult {
  received: number;
  sent: number;
  /** Things changed on two devices, for asking which to keep. */
  clashes: Clash[];
  /** Records from other devices that couldn't be read. */
  unreadable: number;
  /** Records here that are too big to send. */
  tooBig: SyncKey[];
}

const MAX_RECORD = 512 * 1024;
const MAX_BATCH_BYTES = 1_000_000;
const MAX_BATCH = 200;
/**
 * Records from other devices saved at once. While a save is going, nothing else can open those stores, so a
 * page that's paused halfway holds up every other BrewHive page: small ones leave little time for that.
 */
const SAVE_AT_ONCE = 25;
/** Each time round, someone else changed something meanwhile. */
const MAX_ROUNDS = 20;

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export async function syncNow(device: SyncDeviceStore, api: DeviceApi, keys: RecordKeys): Promise<SyncResult> {
  const result: SyncResult = { received: 0, sent: 0, clashes: [], unreadable: 0, tooBig: [] };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    // Something was saved here while it was working: read it again.
    if (!(await receive(device, api, keys, result))) continue;
    if (await send(device, api, keys, result)) return result;
  }
  throw new SyncError('busy');
}

/** What's on a batch's timeline, which keeps the batch when it was deleted elsewhere meanwhile. */
const isLogged = (key: SyncKey) => ['events', 'photos'].includes(placeOf(key).store);

/** What changed here since it last synced. */
export function waitingToSend({ records, synced, staysHere }: Awaited<ReturnType<SyncDeviceStore['read']>>): [SyncKey, SyncRecord][] {
  return [...records].filter(([key, record]) => !staysHere(key, record) && !same(record, synced.get(key)?.record));
}

/** True once there's nothing more to take. */
async function receive(device: SyncDeviceStore, api: DeviceApi, keys: RecordKeys, result: SyncResult): Promise<boolean> {
  const { records, synced, cursor: start, staysHere } = await device.read();
  let cursor = start;
  for (let more = true; more; ) {
    const page = await api.read(cursor);
    more = page.more && page.records.length > 0;
    cursor = page.records.at(-1)?.seq ?? cursor;
    for (let at = 0; at < page.records.length; at += SAVE_AT_ONCE) {
      if (!(await take(page.records.slice(at, at + SAVE_AT_ONCE)))) return false;
    }
  }
  return true;

  /** Merges some of what came in and saves it. False when something here changed meanwhile. */
  async function take(rows: SyncRow[]): Promise<boolean> {
    const incoming: { key: SyncKey; seq: number; theirs: SyncRecord }[] = [];
    let unreadable = 0;
    for (const row of rows) {
      const read = await readRow(keys, row);
      if (!read) unreadable++;
      // What this device sent itself comes back too.
      else if ((synced.get(read.key)?.seq ?? 0) < row.seq) incoming.push({ ...read, seq: row.seq });
    }

    const clashes: Clash[] = [];
    const next = new Map<SyncKey, SyncRecord>();
    const now = (key: SyncKey) => next.get(key) ?? records.get(key);
    const changedHere = (key: SyncKey) => {
      const mine = now(key);
      return !!mine && !staysHere(key, mine) && !same(mine, synced.get(key)?.record);
    };
    for (const { key, theirs } of incoming) {
      const mine = now(key);
      if (!mine || !changedHere(key)) {
        next.set(key, theirs);
        continue;
      }
      const merged = mergeRecords(placeOf(key).store, synced.get(key)?.record, mine, theirs);
      next.set(key, merged.record);
      clashes.push(...merged.clashes);
      if (merged.renumbered.size) followVersions(theirs.id, merged.renumbered);
    }
    keepBatchesInUse();

    /** Batches started here from a version that got a new number. */
    function followVersions(recipeId: string, renumbered: Map<number, number>) {
      for (const key of records.keys()) {
        if (placeOf(key).store !== 'batches') continue;
        const batch = now(key)!;
        const before = synced.get(key)?.record;
        const chosenHere = before?.recipeId !== batch.recipeId || before?.recipeVersion !== batch.recipeVersion;
        const number = renumbered.get(batch.recipeVersion as number);
        if (batch.recipeId === recipeId && number && chosenHere) next.set(key, { ...batch, recipeVersion: number });
      }
    }
    /** A batch deleted on one device stays when something was logged on it on another meanwhile. */
    function keepBatchesInUse() {
      const isIncoming = new Set(incoming.map((i) => i.key));
      for (const { key, theirs } of incoming) {
        if (!isLogged(key) || theirs.deletedAt || now(key)?.deletedAt) continue;
        const batchKey = keyOf('batches', String(theirs.batchId));
        const batch = now(batchKey);
        const before = synced.get(batchKey)?.record;
        // Deleted here since the last sync, and still there on the other device.
        if (batch?.deletedAt && before && !before.deletedAt && !isIncoming.has(batchKey)) next.set(batchKey, { ...batch, deletedAt: null, updatedAt: String(theirs.updatedAt) });
      }
      const deleted = new Set(incoming.filter(({ key, theirs }) => placeOf(key).store === 'batches' && theirs.deletedAt && now(key)?.deletedAt).map(({ theirs }) => theirs.id));
      if (!deleted.size) return;
      for (const [key, record] of records) {
        const batchId = String(record.batchId);
        if (!isLogged(key) || now(key)!.deletedAt || !deleted.has(batchId)) continue;
        // As it was here, not with what just came in: a photo that left the batch as it was deleted isn't a reason to keep it.
        if (staysHere(key, record) || same(record, synced.get(key)?.record)) continue;
        const batch = now(keyOf('batches', batchId))!;
        // Not when it was deleted here too: that came after what was logged.
        if (records.get(keyOf('batches', batchId))?.deletedAt) continue;
        next.set(keyOf('batches', batchId), { ...batch, deletedAt: null, updatedAt: String(record.updatedAt) });
        deleted.delete(batchId);
      }
    }

    const cursor = rows.at(-1)!.seq;
    const write: SyncWrite = {
      records: [...next].filter(([key, record]) => !same(record, records.get(key))).map(([key, record]) => ({ key, was: records.get(key), now: record })),
      synced: incoming.map(({ key, seq, theirs }) => ({ key, synced: { seq, record: theirs } })),
      cursor,
    };
    if (!(await device.save(write))) return false;
    for (const { key, now: record } of write.records) records.set(key, record);
    for (const s of write.synced) synced.set(s.key, s.synced);
    result.received += write.records.length;
    result.clashes.push(...clashes);
    result.unreadable += unreadable;
    return true;
  }
}

/** Null when it can't be read. It's left alone, and comes again when it's next changed. */
export async function readRow(keys: RecordKeys, row: { id: string; data: string }): Promise<{ key: SyncKey; theirs: SyncRecord } | null> {
  let sent: { v?: unknown; s?: unknown; r?: unknown };
  try {
    sent = Object(await keys.open(row.id, row.data));
  } catch {
    return null;
  }
  if (typeof sent.v === 'number' && sent.v > SYNC_FORMAT) throw new SyncError('update');
  const store = SYNC_STORES.find((s) => s === sent.s);
  if (!store) return null;
  const theirs = store === 'settings' ? cleanShared(sent.r) : store === 'photos' ? cleanPhoto(sent.r) : (cleanRecord(store, sent.r) as SyncRecord | null);
  return theirs && typeof theirs.id === 'string' ? { key: keyOf(store, theirs.id), theirs } : null;
}

/** True when everything changed here was taken. False when another device changed one of them first. */
async function send(device: SyncDeviceStore, api: DeviceApi, keys: RecordKeys, result: SyncResult): Promise<boolean> {
  const read = await device.read();
  const { synced, cursor } = read;
  const changed = waitingToSend(read).filter(([key, record]) => !read.notYet?.(key, record));
  result.tooBig = [];
  let all = true;
  let batch: { key: SyncKey; record: SyncRecord; id: string; base: number; data: string }[] = [];
  let bytes = 0;
  const flush = async (): Promise<void> => {
    if (!batch.length) return;
    const { saved, refused } = await api.write(batch.map(({ id, base, data }) => ({ id, base, data })));
    const seqs = new Map(saved.map((s) => [s.id, s.seq]));
    const taken = batch.filter((c) => seqs.has(c.id));
    await device.save({ records: [], synced: taken.map((c) => ({ key: c.key, synced: { seq: seqs.get(c.id)!, record: c.record } })) });
    result.sent += taken.length;
    // Refused, though this device has read that far: it's one it couldn't read, so its own copy replaces it.
    const replace = new Map(refused.filter((r) => r.seq <= cursor).map((r) => [r.id, r.seq]));
    if (taken.length + replace.size < batch.length) all = false;
    batch = batch.filter((c) => replace.has(c.id)).map((c) => ({ ...c, base: replace.get(c.id)! }));
    bytes = batch.reduce((n, c) => n + c.data.length, 0);
    if (batch.length) await flush();
  };
  for (const [key, record] of changed) {
    const id = await keys.nameOf(key);
    const data = await keys.lock(id, { v: SYNC_FORMAT, s: placeOf(key).store, r: record });
    if (data.length > MAX_RECORD) {
      result.tooBig.push(key);
      continue;
    }
    if (batch.length === MAX_BATCH || bytes + data.length > MAX_BATCH_BYTES) await flush();
    batch.push({ key, record, id, base: synced.get(key)?.seq ?? 0, data });
    bytes += data.length;
  }
  await flush();
  return all;
}
