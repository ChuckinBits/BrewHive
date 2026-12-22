// What restoring a backup would do to this device, worked out before anything is saved: what's
// added, replaced and deleted, by name, and how much stays as it is.

import type { StoreName } from '../db/idb.ts';
import { backupWins, cleanRecord } from '../db/validate.ts';
import { REMINDER_KINDS } from '../db/types.ts';
import { plural } from './format.ts';

type Rec = Record<string, unknown>;
export type BackupRecord = Rec & { id: string; createdAt?: string; updatedAt?: string; deletedAt?: string | null };

/** What restoring does to one record. "none" is a deletion of something this device never had, or had deleted already. */
export type RestoreAction = 'add' | 'replace' | 'delete' | 'keep' | 'none';

/** One line in the list of changes: a thing by name, or several small ones together, such as a batch's timeline entries. */
export interface ChangeRow {
  name: string;
  /** What it is: "recipe", "timeline of Cherry Bochet". */
  kind: string;
  count: number;
  /** Several counted together rather than one by name: what they're called. */
  unit?: { one: string; many: string };
  /** When it was last edited here and in the backup, for one replaced by name. */
  here?: string;
  backup?: string;
}

export interface RestorePlan {
  /** Things in the backup, by store: not deleted, and readable. */
  counts: Partial<Record<StoreName, number>>;
  added: ChangeRow[];
  replaced: ChangeRow[];
  deleted: ChangeRow[];
  /** In the backup, but the same here or newer here. */
  kept: number;
  /** Your batches and recipes here now, whether or not they're in the backup. */
  yours: { batches: number; recipes: number };
  /** Nothing of your own here yet: only starter ingredients nobody has touched. */
  freshDevice: boolean;
}

/** A value as text with its keys in order, so two copies of a record compare the same however they were written. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v)) ?? '';
}

/** A record's contents, without when it was made or edited. */
const contents = (r: Rec) => canonical({ ...r, createdAt: null, updatedAt: null, deletedAt: null });

/** Both copies of a record, the backup's already checked by cleanRecord, and what restoring does. */
export function restoreAction(store: StoreName, incoming: BackupRecord, mine: BackupRecord | undefined): RestoreAction {
  const gone = !!incoming.deletedAt;
  const here = !!mine && !mine.deletedAt;
  if (!backupWins(incoming, mine)) return gone ? 'none' : 'keep';
  if (gone) return here ? 'delete' : 'none';
  if (!here) return 'add';
  // Tidied the same way as the backup's copy, so a detail filled in while checking isn't a change.
  // A photo's JPEG is kept apart; a stand-in of its size lets its record through.
  const tidy = store === 'photos' ? cleanRecord(store, { ...mine, blob: new Blob([]) }) : cleanRecord(store, mine);
  const same = tidy && contents({ ...tidy, bytes: null }) === contents({ ...incoming, bytes: null });
  return same ? 'keep' : 'replace';
}

const NAMED: Partial<Record<StoreName, string>> = { recipes: 'recipe', batches: 'batch', cellar: 'cellar', ingredients: 'ingredient', equipment: 'equipment', shopping: 'shopping list', reminders: 'reminder' };
/** Small things, counted together under what they belong to. */
const GROUPED: Partial<Record<StoreName, { one: string; many: string; of?: string }>> = {
  events: { one: 'timeline entry', many: 'timeline entries', of: 'batchId' },
  photos: { one: 'photo', many: 'photos', of: 'batchId' },
  pours: { one: 'pour', many: 'pours' },
  stock: { one: 'stock entry', many: 'stock entries' },
  packaging: { one: 'packaging entry', many: 'packaging entries' },
};
/** The order things are listed in. */
const ORDER: StoreName[] = ['batches', 'recipes', 'cellar', 'events', 'photos', 'pours', 'reminders', 'ingredients', 'stock', 'shopping', 'equipment', 'packaging'];

/** A backup is a file anyone can edit: a name in it can be any length. */
const short = (name: string) => (name.length > 80 ? `${name.slice(0, 79).trimEnd()}…` : name);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const nameOf = (store: StoreName, r: Rec): string => {
  if (store === 'reminders') return short(text(r.text) || (REMINDER_KINDS.find((k) => k.id === r.kind)?.title ?? 'Reminder'));
  return short(text(r.name) || 'No name');
};

export interface StoreCopies {
  /** The backup's records, checked by cleanRecord. */
  incoming: BackupRecord[];
  /** This device's, deleted ones too. */
  mine: BackupRecord[];
}

const isUntouchedStarter = (r: BackupRecord) => r.id.startsWith('starter-') && r.createdAt === r.updatedAt;

export function planRestore(stores: Partial<Record<StoreName, StoreCopies>>): RestorePlan {
  const plan: RestorePlan = { counts: {}, added: [], replaced: [], deleted: [], kept: 0, yours: { batches: 0, recipes: 0 }, freshDevice: true };
  const batchNames = new Map<string, string>();
  for (const b of [...(stores.batches?.mine ?? []), ...(stores.batches?.incoming ?? [])]) batchNames.set(b.id, nameOf('batches', b));

  for (const store of ORDER) {
    const copies = stores[store];
    if (!copies) continue;
    if (copies.mine.some((r) => !r.deletedAt && !isUntouchedStarter(r))) plan.freshDevice = false;
    if (store === 'batches' || store === 'recipes') plan.yours[store] = copies.mine.filter((r) => !r.deletedAt).length;
    const mine = new Map(copies.mine.map((r) => [r.id, r]));
    const groups = new Map<string, ChangeRow>();
    // Should a file have the same record twice, the last one is the one saved.
    for (const r of new Map(copies.incoming.map((r) => [r.id, r])).values()) {
      if (!r.deletedAt) plan.counts[store] = (plan.counts[store] ?? 0) + 1;
      const old = mine.get(r.id);
      const action = restoreAction(store, r, old);
      if (action === 'none') continue;
      if (action === 'keep') {
        plan.kept++;
        continue;
      }
      const list = action === 'add' ? plan.added : action === 'replace' ? plan.replaced : plan.deleted;
      const group = GROUPED[store];
      if (group) {
        const batch = group.of ? batchNames.get(text(r[group.of])) : undefined;
        const key = `${action} ${batch ?? ''}`;
        const row = groups.get(key);
        if (row) {
          row.count++;
          row.name = plural(row.count, group.one, group.many);
        } else {
          const made: ChangeRow = { name: plural(1, group.one, group.many), kind: batch ?? '', count: 1, unit: { one: group.one, many: group.many } };
          groups.set(key, made);
          list.push(made);
        }
      } else {
        // What's deleted or replaced goes by the name you know it by here.
        const row: ChangeRow = { name: nameOf(store, action === 'add' ? r : (old ?? r)), kind: NAMED[store] ?? '', count: 1 };
        if (action === 'replace') row.here = old?.updatedAt;
        if (action !== 'add') row.backup = (action === 'delete' ? r.deletedAt : r.updatedAt) ?? undefined;
        list.push(row);
      }
    }
  }
  return plan;
}

export const countOf = (rows: ChangeRow[]) => rows.reduce((n, r) => n + r.count, 0);

/** "2 batches and 1 recipe", leaving out what there are none of. */
const batchesAndRecipes = (batches: number, recipes: number) => [batches && plural(batches, 'batch', 'batches'), recipes && plural(recipes, 'recipe')].filter(Boolean).join(' and ');

/**
 * What restoring means for the batches and recipes already here, in words: "This adds to what you
 * have. 1 recipe is replaced and 1 batch is deleted. The other 10 batches and 2 recipes stay."
 */
export function whatHappensToYours(plan: RestorePlan): string {
  const said = plan.added.length ? ['This adds to what you have.'] : [];
  const { batches, recipes } = plan.yours;
  if (batches + recipes === 0) return said.join(' ');
  const count = (rows: ChangeRow[], kind: string) => rows.filter((r) => r.kind === kind && !r.unit).length;
  let [otherBatches, otherRecipes] = [batches, recipes];
  const changes: string[] = [];
  for (const [rows, verb] of [[plan.replaced, 'replaced'], [plan.deleted, 'deleted']] as const) {
    const [b, r] = [count(rows, 'batch'), count(rows, 'recipe')];
    otherBatches -= b;
    otherRecipes -= r;
    if (b + r) changes.push(`${batchesAndRecipes(b, r)} ${b + r === 1 ? 'is' : 'are'} ${verb}`);
  }
  if (changes.length === 0) said.push('None of your batches or recipes are replaced or deleted.');
  else {
    said.push(`${changes.join(' and ')}.`);
    if (otherBatches + otherRecipes) said.push(`The other ${batchesAndRecipes(otherBatches, otherRecipes)} ${otherBatches + otherRecipes === 1 ? 'stays' : 'stay'}.`);
  }
  return said.join(' ');
}

/** A few changes in a line: "Cherry Bochet, Bramble Melomel, 2 more and 12 timeline entries". */
export function summarize(rows: ChangeRow[], most = 3): string {
  const named = rows.filter((r) => !r.unit);
  const parts = named.slice(0, most).map((r) => r.name);
  if (named.length > most) parts.push(`${named.length - most} more`);
  const units = new Map<string, ChangeRow[]>();
  for (const r of rows) if (r.unit) units.set(r.unit.one, [...(units.get(r.unit.one) ?? []), r]);
  for (const same of units.values()) parts.push(plural(countOf(same), same[0].unit!.one, same[0].unit!.many));
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '');
}
