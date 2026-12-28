// Going back to an earlier day of a synced brew log. The server keeps what each record was before it
// changed, and only a linked device can read it. Going back never deletes anything: what was deleted
// comes back, what was changed goes back, and what was added since stays. It's saved like any other change.

import type { StoreName } from '../db/idb.ts';
import { toDateInput } from './format.ts';
import { canonical, countOf, planRestore, summarize, type BackupRecord, type ChangeRow, type StoreCopies } from './restorePlan.ts';
import type { DeviceApi, EarlierRow } from './syncApi.ts';
import { readRow } from './syncEngine.ts';
import type { RecordKeys } from './syncKeys.ts';
import type { SyncRecord } from './syncMerge.ts';
import { keyOf, placeOf, type SyncKey } from './syncScope.ts';

export const EARLIER_DAYS = 30;

type Records = ReadonlyMap<SyncKey, SyncRecord>;
/** What a record was before it changed, in the quarter hour that started `at`. */
export interface EarlierCopy {
  at: number;
  record: SyncRecord;
}
export interface Earlier {
  /** For each record that changed, oldest first. */
  copies: Map<SyncKey, EarlierCopy[]>;
  /** Some are missing up to here. */
  cut: number;
  /** Deleted photos the server still has. */
  photos: Set<SyncKey>;
}

/** Everything the server has kept. */
export async function readEarlier(api: DeviceApi, keys: RecordKeys): Promise<Earlier> {
  const copies: Earlier['copies'] = new Map();
  let cut = 0;
  let names = new Set<string>();
  let last: EarlierRow | undefined;
  for (let more = true; more; ) {
    const page = await api.earlier(last);
    if (!last) names = new Set(page.photos);
    cut = page.cut;
    for (const row of page.changes) {
      const read = await readRow(keys, row);
      if (read) copies.set(read.key, [...(copies.get(read.key) ?? []), { at: row.at, record: read.theirs }]);
    }
    last = page.changes.at(-1);
    more = page.more && !!last;
  }
  const photos = new Set<SyncKey>();
  for (const key of copies.keys()) {
    const { store, id } = placeOf(key);
    if (store === 'photos' && names.has(await keys.nameOf(keyOf('photoFiles', id)))) photos.add(key);
  }
  return { copies, cut, photos };
}

export interface GoBack {
  key: SyncKey;
  /** This device's now, or undefined when it has none. */
  was: SyncRecord | undefined;
  now: SyncRecord;
}
export interface EarlierPlan {
  /** Deleted since, and what goes along with that. */
  back: GoBack[];
  changed: GoBack[];
  backRows: ChangeRow[];
  changedRows: ChangeRow[];
  addedRows: ChangeRow[];
}
export interface EarlierDay {
  /** yyyy-mm-dd, here. */
  day: string;
  /** What happened on it, in a line. */
  what: string;
}

const kept = (r: SyncRecord | undefined): r is SyncRecord => !!r && !r.deletedAt;
const contents = (r: SyncRecord) => canonical({ ...r, updatedAt: null, deletedAt: null });
const startOf = (day: string) => new Date(`${day}T00:00`).getTime();
/** By the calendar, as a day can be 23 or 25 hours. */
export function dayBefore(day: string, days = 1): string {
  const [y, m, d] = day.split('-').map(Number);
  return toDateInput(new Date(y, m - 1, d - days));
}

type Item = Record<string, unknown>;
/** Lists other things point into, or that are the only way to something: what was added to them since stays. */
const STAYS: Partial<Record<StoreName, Record<string, string>>> = {
  recipes: { versions: 'number', shortLinks: 'secret' },
  batches: { shortLinks: 'secret' },
  settings: { ingredientCategories: 'id' },
};

/** The record to go back to, or null when there's nothing to do. */
function goneBack(key: SyncKey, before: SyncRecord, now: SyncRecord | undefined, photos: Set<SyncKey>): SyncRecord | null {
  // It was deleted then, and has come back since: that's something added.
  if (before.deletedAt) return null;
  const { store } = placeOf(key);
  if (store === 'photos' && !kept(now) && !photos.has(key)) return null;
  const next: SyncRecord = { ...before };
  for (const [field, by] of Object.entries(STAYS[store] ?? {})) {
    const [then, since] = [before[field], now?.[field]].map((l) => (Array.isArray(l) ? (l as Item[]) : []));
    const added = since.filter((x) => !then.some((t) => t[by] === x[by]));
    if (added.length) next[field] = [...then, ...added];
  }
  // Going back doesn't change what BrewHive Cloud has counted.
  if (store === 'settings' && now?.likes) next.likes = now.likes;
  if (store === 'recipes' && Array.isArray(next.versions) && next.versions.length) {
    const versions = (next.versions as Item[]).slice().sort((a, b) => Number(a.number) - Number(b.number));
    next.versions = versions;
    next.currentVersion = versions.at(-1)!.number;
  }
  return kept(now) && contents(next) === contents(now) ? null : next;
}

/** What changed from `start` until `end`, or until now. */
function changesFrom({ copies, photos }: Earlier, records: Records, start: number, end = Infinity): { back: GoBack[]; changed: GoBack[] } {
  const back: GoBack[] = [];
  let changed: GoBack[] = [];
  for (const [key, list] of copies) {
    const then = list.filter((c) => c.at >= start && c.at < end);
    if (!then.length) continue;
    const was = list.find((c) => c.at >= end)?.record ?? records.get(key);
    // Made since: it wasn't there before, so it stays as it is now, or as it last was if it was deleted.
    const isNew = Date.parse(String(then[0].record.createdAt)) >= start;
    if (isNew && kept(was)) continue;
    const before = isNew ? then.filter((c) => kept(c.record)).at(-1) : then[0];
    const now = before && goneBack(key, before.record, was, photos);
    if (now) (kept(was) ? changed : back).push({ key, was, now });
  }
  // A batch's photo that stayed, as a recipe's cover or a bottle's label, goes back with its batch.
  const batches = new Set(back.map((b) => b.key));
  const withBatch = ({ key, was, now }: GoBack) => placeOf(key).store === 'photos' && was!.batchId !== now.batchId && batches.has(keyOf('batches', String(now.batchId)));
  back.push(...changed.filter(withBatch));
  changed = changed.filter((c) => !withBatch(c));
  return { back, changed };
}

/** Changes by name, small ones counted together. */
function rowsOf(changes: Pick<GoBack, 'key' | 'was' | 'now'>[], records: Records): ChangeRow[] {
  const stores: Partial<Record<StoreName, StoreCopies>> = { batches: { incoming: [], mine: [] } };
  // So that none counts as older than what's here.
  const later = '9999-12-31T00:00:00.000Z';
  for (const { key, was, now } of changes) {
    const of = (stores[placeOf(key).store] ??= { incoming: [], mine: [] });
    of.incoming.push({ ...now, updatedAt: later } as BackupRecord);
    if (was) of.mine.push(was as BackupRecord);
  }
  // For the names of the batches things are on.
  const there = new Set(stores.batches!.mine.map((b) => b.id));
  for (const [key, r] of records) if (placeOf(key).store === 'batches' && !there.has(r.id)) stores.batches!.mine.push(r as BackupRecord);
  const { added, replaced } = planRestore(stores);
  const settings: ChangeRow[] = changes.some(({ key }) => placeOf(key).store === 'settings') ? [{ name: 'Settings', kind: '', count: 1 }] : [];
  // Without the dates, which say when a backup's copy was edited.
  return [...added, ...replaced, ...settings].map(({ here: _here, backup: _backup, ...row }) => row);
}

const addedFrom = (records: Records, start: number, end = Infinity): ChangeRow[] =>
  rowsOf(
    [...records].flatMap(([key, now]) => {
      const at = Date.parse(String(now.createdAt));
      return kept(now) && at >= start && at < end ? [{ key, was: undefined, now }] : [];
    }),
    records,
  );

/** What going back to before a day's changes would do. `records` is what this device has now of what syncs. */
export function planEarlier(earlier: Earlier, records: Records, day: string): EarlierPlan {
  const start = startOf(day);
  const { back, changed } = changesFrom(earlier, records, start);
  return { back, changed, backRows: rowsOf(back, records), changedRows: rowsOf(changed, records), addedRows: addedFrom(records, start) };
}

/** The days something was changed or deleted on, newest first. Not when it's all as it was before again. */
export function earlierDays(earlier: Earlier, records: Records, today: string): EarlierDay[] {
  const days: EarlierDay[] = [];
  for (let n = 0; n < EARLIER_DAYS; n++) {
    const day = dayBefore(today, n);
    const [start, end] = [startOf(day), startOf(dayBefore(day, -1))];
    if (start <= earlier.cut) break;
    const { back, changed } = changesFrom(earlier, records, start, end);
    if (!back.length && !changed.length) continue;
    const left = changesFrom(earlier, records, start);
    if (!left.back.length && !left.changed.length) continue;
    const said = [
      [rowsOf(back, records), 'deleted'],
      [rowsOf(changed, records), 'changed'],
      [addedFrom(records, start, end), 'added'],
    ] as const;
    const what = said.flatMap(([rows, did]) => (countOf(rows) ? [`${summarize(rows, 2)} ${did}`] : [])).join('. ');
    days.push({ day, what });
  }
  return days;
}

/** Ready to save, as changes made at `at`. */
export const stamped = (changes: GoBack[], at: string): GoBack[] => changes.map((c) => (placeOf(c.key).store === 'settings' ? c : { ...c, now: { ...c.now, updatedAt: at } }));
