// When a record was changed on two devices before they could sync: what it was when they last agreed
// is compared with both, so changes to different things are all kept. Where the same thing was changed
// on both, the newer record's is used, and the other is reported.

import type { StoreName } from '../db/idb.ts';
import type { Recipe, RecipeVersion } from '../db/types.ts';
import { canonical } from './restorePlan.ts';
import { snapshotOf } from './versions.ts';

export type SyncRecord = Record<string, unknown> & { id: string; updatedAt?: string; deletedAt?: string | null };

/** Something changed on both devices. `used` is what the record has now. */
export interface Clash {
  store: StoreName;
  id: string;
  field: string;
  used: unknown;
  other: unknown;
}

export interface Merged {
  record: SyncRecord;
  clashes: Clash[];
  /** Recipe versions this device saved that got a new number, as another device had used theirs: old to new. */
  renumbered: Map<number, number>;
}

/** Fields that only make sense together: they come from one device or the other, never half from each. */
const TOGETHER: Partial<Record<StoreName, string[][]>> = {
  recipes: [
    ['batchSizeL', 'volumeUnit'],
    ['targetFG', 'targetMode', 'targetAbv'],
  ],
  batches: [
    ['volumeL', 'volumeUnit', 'vessels', 'vesselId'],
    ['targetFG', 'targetMode', 'targetAbv'],
    ['status', 'statusBeforeArchive', 'statusBeforeSplit', 'splitAt'],
  ],
  events: [
    ['quantity', 'unit', 'amount', 'dose', 'value'],
    ['vessels', 'vesselId', 'fromVessels', 'fromVesselId', 'fromVolumeL'],
  ],
  stock: [['kind', 'quantity', 'unit', 'price']],
  packaging: [['kind', 'quantity', 'price', 'reason']],
  shopping: [['quantity', 'unit']],
  equipment: [['capacityL', 'capacityUnit']],
};
/** Lists whose items are told apart by one of their fields, so each item can be changed on its own. */
const LISTS: Record<string, string> = { ingredients: 'id', versions: 'number', shortLinks: 'secret', ingredientCategories: 'id' };
/** Not compared: they follow from the rest. */
const STAMPS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt']);

const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);
const contents = (r: SyncRecord) => canonical({ ...r, updatedAt: null, deletedAt: null });
type Item = Record<string, unknown>;
const isItems = (v: unknown, by: string): v is Item[] => Array.isArray(v) && v.every((x) => x && typeof x === 'object' && by in x) && new Set(v.map((x) => x[by])).size === v.length;

/** `base` is the record as both last had it, if they did. `theirs` is the copy that's already synced. */
export function mergeRecords(store: StoreName, base: SyncRecord | undefined, mine: SyncRecord, theirs: SyncRecord): Merged {
  const none = { clashes: [], renumbered: new Map<number, number>() };
  if (same(mine, theirs)) return { record: theirs, ...none };
  // Settings have no date, and then the synced copy is used.
  const mineNewer = (mine.updatedAt ?? '') > (theirs.updatedAt ?? '');
  if (!base) return { record: mineNewer ? mine : theirs, ...none };

  // Deleted on one device: it stays deleted, unless the other changed something in it.
  if (!!mine.deletedAt !== !!theirs.deletedAt) {
    const [gone, kept] = mine.deletedAt ? [mine, theirs] : [theirs, mine];
    // Brought back on one, rather than deleted on the other.
    if (!base.deletedAt && contents(kept) === contents(base)) return { record: gone, ...none };
  }

  const clashes: Clash[] = [];
  const out: SyncRecord = { ...theirs };
  const set = (field: string, value: unknown) => {
    if (value === undefined) delete out[field];
    else out[field] = value;
  };
  const versions = store === 'recipes' ? mergeVersions(base, mine, theirs) : null;
  // With a new version on both, this device's comes last, so the recipe is as that one has it. The other
  // is kept whole as its own version.
  const snapshotFields = new Set(versions?.renumbered.size ? Object.keys(snapshotOf(mine as unknown as Recipe)) : []);
  const mineNow = versions ? versions.mine : mine;

  const groups = TOGETHER[store] ?? [];
  const grouped = new Set(groups.flat());
  const fields = [...new Set([...Object.keys(base), ...Object.keys(mineNow), ...Object.keys(theirs)])].filter((f) => !STAMPS.has(f) && !grouped.has(f));
  for (const group of [...groups, ...fields.map((f) => [f])]) {
    const changedIn = (r: SyncRecord) => group.some((f) => !same(r[f], base[f]));
    const wholly = snapshotFields.has(group[0]);
    if (group.every((f) => same(mineNow[f], theirs[f])) || (!wholly && !changedIn(mineNow))) continue;
    if (wholly || !changedIn(theirs)) {
      for (const f of group) set(f, mineNow[f]);
      continue;
    }
    const [field] = group;
    const by = LISTS[field];
    const lists = [base[field] ?? [], mineNow[field] ?? [], theirs[field] ?? []];
    if (by && lists.every((l) => isItems(l, by))) {
      set(field, mergeItems(lists as Item[][], by, mineNewer, (used, other) => clashes.push({ store, id: mine.id, field, used, other })));
      continue;
    }
    for (const f of group) {
      if (!same(mineNow[f], theirs[f])) clashes.push({ store, id: mine.id, field: f, used: (mineNewer ? mineNow : theirs)[f], other: (mineNewer ? theirs : mineNow)[f] });
      if (mineNewer) set(f, mineNow[f]);
    }
  }
  if (Array.isArray(out.versions) && out.versions.length) {
    const list = (out.versions as RecipeVersion[]).slice().sort((a, b) => a.number - b.number);
    out.versions = list;
    out.currentVersion = list.at(-1)!.number;
  }
  out.updatedAt = mineNewer ? mine.updatedAt : theirs.updatedAt;
  // Both deleted, or neither, or changed after it was deleted, which brings it back.
  out.deletedAt = mine.deletedAt && theirs.deletedAt ? theirs.deletedAt : null;
  // Settings and very old records have neither date.
  for (const f of ['updatedAt', 'deletedAt']) if (!(f in mine) && !(f in theirs)) delete out[f];
  return { record: out, clashes, renumbered: versions?.renumbered ?? new Map() };
}

/** Items added on either device are kept, and one removed on one goes unless the other changed it. */
function mergeItems([base, mine, theirs]: Item[][], by: string, mineNewer: boolean, clash: (used: Item, other: Item) => void): Item[] {
  const find = (list: Item[], key: unknown) => list.find((x) => x[by] === key);
  const [first, second] = mineNewer ? [mine, theirs] : [theirs, mine];
  const out: Item[] = [];
  for (const key of new Set([...first, ...second].map((x) => x[by]))) {
    const [b, m, t] = [find(base, key), find(mine, key), find(theirs, key)];
    if (m && t) {
      if (same(m, t) || (b && same(m, b))) out.push(t);
      else if (b && same(t, b)) out.push(m);
      else {
        const [used, other] = mineNewer ? [m, t] : [t, m];
        clash(used, other);
        out.push(used);
      }
    } else {
      const only = (m ?? t)!;
      if (!b || !same(only, b)) out.push(only);
    }
  }
  return out;
}

/** Version numbers never mean two things: ones saved here since the last sync move past those another device saved. */
function mergeVersions(base: SyncRecord, mine: SyncRecord, theirs: SyncRecord): { mine: SyncRecord; renumbered: Map<number, number> } {
  const of = (r: SyncRecord) => (Array.isArray(r.versions) ? (r.versions as RecipeVersion[]) : []);
  // A recipe from before versions is version 1 on every device.
  const known = new Set(of(base).length ? of(base).map((v) => v.number) : [1]);
  const added = (r: SyncRecord) => of(r).filter((v) => !known.has(v.number));
  const [here, there] = [added(mine), added(theirs)];
  const renumbered = new Map<number, number>();
  const clashing = here.filter((v) => there.some((t) => t.number === v.number && !same(v.snapshot, t.snapshot)));
  if (!clashing.length) return { mine, renumbered };
  const first = Math.min(...clashing.map((v) => v.number));
  const past = Math.max(...of(theirs).map((v) => v.number)) - first + 1;
  for (const v of here) if (v.number >= first) renumbered.set(v.number, v.number + past);
  const number = (n: unknown) => renumbered.get(n as number) ?? n;
  const links = Array.isArray(mine.shortLinks) ? (mine.shortLinks as { secret: string; version?: number }[]) : null;
  const old = new Set((Array.isArray(base.shortLinks) ? (base.shortLinks as { secret: string }[]) : []).map((l) => l.secret));
  return {
    mine: {
      ...mine,
      versions: of(mine).map((v) => ({ ...v, number: number(v.number) })),
      currentVersion: number(mine.currentVersion),
      ...(links ? { shortLinks: links.map((l) => (l.version === undefined || old.has(l.secret) ? l : { ...l, version: number(l.version) })) } : {}),
    },
    renumbered,
  };
}
