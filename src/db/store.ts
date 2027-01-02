// The app's data API. Screens read with the use* hooks and write with the
// save / remove functions; nothing else touches IndexedDB directly.

import { useEffect, useState } from 'react';
import { getAll, getOne, putMany, subscribe, writeTogether, type StoreName } from './idb.ts';
import { DEFAULT_CATEGORIES, type Base, type Batch, type BatchEvent, type CellarEntry, type Equipment, type IngredientCategory, type LibraryIngredient, type Pour, type Recipe, type Settings, type PackagingEntry, type Photo, type PhotoFile, type Reminder, type ShoppingItem, type ShortLink, type StockEntry, type ViewMode } from './types.ts';
import { starterIngredients } from './starterIngredients.ts';
import { upgradeSettings } from '../lib/units.ts';
import { localeCurrency } from '../lib/cost.ts';
import { newId, nowLocal } from '../lib/format.ts';
import { closedBy, doneNow, tickedBy } from '../lib/reminders.ts';
import { unusedIngredients } from '../lib/library.ts';
import { thumbnailOf } from '../lib/photos.ts';
import { withDoseTotal } from '../lib/dose.ts';
import { followParent, parentOf, sharedOg, timelineOf } from '../lib/split.ts';
import { FEATURES, hasFeature, type FeatureId } from '../lib/features.ts';
import { withVersions } from '../lib/versions.ts';

function collection<T extends Base>(store: StoreName) {
  return {
    /** Every record that has not been deleted. */
    async list(): Promise<T[]> {
      return (await getAll<T>(store)).filter((r) => !r.deletedAt);
    },
    async get(id: string): Promise<T | undefined> {
      const record = await getOne<T>(store, id);
      return record && !record.deletedAt ? record : undefined;
    },
    /** Creates the record, or updates it when `id` is given. Returns the saved record. */
    async save(data: Omit<T, keyof Base> & Partial<Base>): Promise<T> {
      const now = new Date().toISOString();
      const record = {
        ...data,
        id: data.id ?? newId(),
        createdAt: data.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
      } as unknown as T;
      await putMany(store, [record]);
      return record;
    },
    /** Soft delete: the record stays in the database, flagged, so sync can pass the deletion on. */
    async remove(id: string): Promise<void> {
      const record = await getOne<T>(store, id);
      if (!record) return;
      const now = new Date().toISOString();
      await putMany(store, [{ ...record, deletedAt: now, updatedAt: now }]);
    },
  };
}

const recipeStore = collection<Recipe>('recipes');
/**
 * Recipes. A recipe from before versions gets its versions written out the first time it's saved, from
 * the recipe as it was, so the edit being saved shows as a change to version 1. A new one starts at version 1.
 */
export const recipes = {
  ...recipeStore,
  async save(data: Parameters<typeof recipeStore.save>[0]): Promise<Recipe> {
    if (data.versions?.length) return recipeStore.save(data);
    const stored = data.id ? await recipeStore.get(data.id) : undefined;
    if (stored?.versions?.length) return recipeStore.save({ ...data, versions: stored.versions, currentVersion: stored.currentVersion });
    const base = stored ?? ({ ...data, createdAt: data.createdAt ?? new Date().toISOString() } as Recipe);
    const v = withVersions(base);
    return recipeStore.save({ ...data, versions: v.versions, currentVersion: v.currentVersion });
  },
};
/**
 * Changes the short links kept with a recipe or a batch, on the record as it is now, so nothing else
 * changed meanwhile is lost. False when it's gone.
 */
export async function changeShortLinks(kind: 'recipe' | 'batch', id: string, change: (links: ShortLink[]) => ShortLink[]): Promise<boolean> {
  const store = kind === 'recipe' ? 'recipes' : 'batches';
  const record = await getOne<Recipe | Batch>(store, id);
  if (!record || record.deletedAt) return false;
  await putMany(store, [{ ...record, shortLinks: change(record.shortLinks ?? []), updatedAt: new Date().toISOString() }]);
  return true;
}
const batchStore = collection<Batch>('batches');
const eventStore = collection<BatchEvent>('events');
/**
 * Batches. Saving one with a volume fills in the totals of doses (mg/L) that had none, on its ingredient
 * lines and the timeline entries that logged them. Saving one that was split takes changes to what it
 * shares (the OG, the start date and its ingredients) to its sub-batches.
 */
export const batches = {
  ...batchStore,
  async save(data: Parameters<typeof batchStore.save>[0]): Promise<Batch> {
    const filled: string[] = [];
    const ingredientsNow = (data.ingredients ?? []).map((line) => {
      const next = withDoseTotal(line, data.volumeL);
      if (next !== line) filled.push(line.id);
      return next;
    });
    const before = data.id ? await batchStore.get(data.id) : undefined;
    const saved = await batchStore.save(filled.length ? { ...data, ingredients: ingredientsNow } : data);
    if (filled.length) {
      for (const e of await eventStore.list()) {
        if (e.batchId !== saved.id || e.type !== 'ingredient' || !e.ingredientLineId || !filled.includes(e.ingredientLineId) || (e.quantity ?? '').trim()) continue;
        const line = saved.ingredients.find((l) => l.id === e.ingredientLineId)!;
        await eventStore.save({ ...e, quantity: line.quantity, unit: line.unit, amount: line.amount });
      }
    }
    if (before) await updateSplits(before, saved);
    return saved;
  },
};

/** Takes changes to a split batch's shared history to its sub-batches, and theirs. */
async function updateSplits(before: Batch, after: Batch): Promise<void> {
  const children = (await batchStore.list()).filter((b) => b.parentId === after.id && b.splitAt);
  if (!children.length) return;
  const all = await eventStore.list();
  for (const child of children) {
    const own = all.filter((e) => e.batchId === child.id);
    const next = followParent(before, after, child, new Set(own.flatMap((e) => e.ingredientLineId ?? [])));
    if (next !== child) await batches.save(next);
    // The OG's entry is the shared one: a sub-batch has none of its own.
    if (after.og != null) for (const e of own) if (e.og) await eventStore.remove(e.id);
  }
}
/** Timeline entries. Saving one ticks off the reminders it does, and bottling or archiving closes a batch's. */
export const events = {
  ...eventStore,
  async save(data: Parameters<typeof eventStore.save>[0]): Promise<BatchEvent> {
    const saved = await eventStore.save(data);
    await afterEntry(saved);
    return saved;
  },
};
export const cellar = collection<CellarEntry>('cellar');
export const pours = collection<Pour>('pours');
export const ingredients = collection<LibraryIngredient>('ingredients');
export const equipment = collection<Equipment>('equipment');
export const stock = collection<StockEntry>('stock');
export const shopping = collection<ShoppingItem>('shopping');
export const packaging = collection<PackagingEntry>('packaging');
export const reminders = collection<Reminder>('reminders');
const photoStore = collection<Photo>('photos');
/** A photo's JPEG and its small copy, as files to show. */
export interface PhotoBytes {
  full: Blob;
  thumb: Blob | null;
}

// Photos read lately, so a strip or a list doesn't read them again on every change. Small: a few
// dozen thumbnails, and full photos only while they're being looked at.
const recentFiles = new Map<string, { reading: Promise<PhotoBytes | null>; read?: PhotoBytes | null }>();
const RECENT_LIMIT = 80;
const forget = (id: string) => recentFiles.delete(id);
const asBlob = (bytes: ArrayBuffer | Blob | null | undefined) => (bytes ? (bytes instanceof Blob ? bytes : new Blob([bytes], { type: 'image/jpeg' })) : null);
const asBytes = async (blob: Blob | ArrayBuffer | null) => (blob ? (blob instanceof Blob ? await blob.arrayBuffer() : blob) : null);

/**
 * Photos. Their records list like everything else; their bytes are kept apart (see PhotoFile), read
 * with file(). Deleting one lets go of its bytes; the record stays, flagged, like everything else. A
 * photo a recipe has as its cover isn't deleted from a batch: it leaves the batch and stays the cover.
 */
export const photos = {
  ...photoStore,
  /** Adds a photo and its bytes together: both, or (if space runs out) neither. */
  async add(record: Omit<Photo, keyof Base | 'bytes'> & Partial<Base>, full: Blob, thumb: Blob | null): Promise<Photo> {
    // Read the bytes before the database is opened for writing: it won't wait for them.
    const fullBytes = (await asBytes(full)) as ArrayBuffer;
    const thumbBytes = await asBytes(thumb);
    const now = new Date().toISOString();
    const photo = { ...record, id: record.id ?? newId(), createdAt: record.createdAt ?? now, updatedAt: now, deletedAt: record.deletedAt ?? null, bytes: fullBytes.byteLength } as Photo;
    const file: PhotoFile = { id: photo.id, full: fullBytes, thumb: thumbBytes };
    forget(photo.id);
    await writeTogether([
      { store: 'photos', put: [photo] },
      { store: 'photoFiles', put: [file] },
    ]);
    return photo;
  },
  /** A photo from a backup, as it was (its dates kept), with its JPEG if it has one. */
  async restore(record: Photo, full: Blob | null): Promise<void> {
    forget(record.id);
    const bytes = await asBytes(full);
    await writeTogether([
      { store: 'photos', put: [{ ...record, bytes: bytes ? bytes.byteLength : 0 }] },
      bytes ? { store: 'photoFiles', put: [{ id: record.id, full: bytes, thumb: null } satisfies PhotoFile] } : { store: 'photoFiles', remove: [record.id] },
    ]);
  },
  /** A photo's JPEG and small copy, or null if it has none (deleted, or not restored). */
  file(id: string): Promise<PhotoBytes | null> {
    const known = recentFiles.get(id);
    if (known) {
      // Most recently used goes last, so the oldest is let go first.
      recentFiles.delete(id);
      recentFiles.set(id, known);
      return known.reading;
    }
    const reading = getOne<PhotoFile>('photoFiles', id).then((f) => {
      const full = asBlob(f?.full);
      return full ? { full, thumb: asBlob(f?.thumb) } : null;
    });
    const kept: { reading: Promise<PhotoBytes | null>; read?: PhotoBytes | null } = { reading };
    // One that isn't here may still come, from another device.
    reading.then((f) => (f ? (kept.read = f) : forget(id)), () => forget(id));
    recentFiles.set(id, kept);
    while (recentFiles.size > RECENT_LIMIT) forget(recentFiles.keys().next().value as string);
    return reading;
  },
  /** The same, at once, when it was read lately and hasn't changed since: for a first draw that can't wait. */
  recentFile(id: string): PhotoBytes | null {
    return recentFiles.get(id)?.read ?? null;
  },
  /** A photo's bytes as kept, without filling the cache (for a backup). */
  async rawFile(id: string): Promise<PhotoFile | undefined> {
    return getOne<PhotoFile>('photoFiles', id);
  },
  async setThumb(id: string, thumb: Blob): Promise<void> {
    const f = await getOne<PhotoFile>('photoFiles', id);
    if (!f) return;
    forget(id);
    await putMany('photoFiles', [{ ...f, thumb: await asBytes(thumb) }]);
  },
  async remove(id: string): Promise<void> {
    const record = await getOne<Photo>('photos', id);
    if (!record) return;
    const now = new Date().toISOString();
    const coverOf = (await recipes.list()).find((r) => r.coverPhotoId === id);
    if (coverOf && (record.batchId || record.eventId || record.cellarId)) {
      await putMany('photos', [{ ...record, batchId: null, eventId: null, cellarId: null, recipeId: coverOf.id, updatedAt: now }]);
      return;
    }
    forget(id);
    await writeTogether([
      { store: 'photos', put: [{ ...record, bytes: 0, deletedAt: now, updatedAt: now }] },
      { store: 'photoFiles', remove: [id] },
    ]);
  },
};

/**
 * Photos when what they belong to is deleted: a batch's go (but a bottle's label stays on the
 * bottle, and a recipe's cover stays the cover), a recipe's own cover goes, and a bottle's label
 * stays with its batch's photos.
 */
export async function releasePhotos(of: { batchId?: string; recipeId?: string; cellarId?: string }): Promise<void> {
  for (const p of await photos.list()) {
    if (of.batchId && p.batchId === of.batchId) {
      if (p.cellarId) await photos.save({ ...p, batchId: null, eventId: null });
      else await photos.remove(p.id);
    }
    else if (of.recipeId && p.recipeId === of.recipeId && !p.batchId) await photos.remove(p.id);
    else if (of.cellarId && p.cellarId === of.cellarId) {
      if (p.batchId) await photos.save({ ...p, cellarId: null });
      else await photos.remove(p.id);
    }
  }
}

/** Thumbnails for photos that have none, such as after a restore. One at a time, so it's gentle on a phone. */
export async function ensureThumbs(): Promise<void> {
  for (const p of await photos.list()) {
    try {
      const f = await photos.rawFile(p.id);
      if (!f || f.thumb) continue;
      await photos.setThumb(p.id, await thumbnailOf(new Blob([f.full], { type: 'image/jpeg' })));
    } catch {
      // Not readable here: lists show the photo itself.
    }
  }
}

/** The currency for costs: the chosen one, or the locale's. */
export function currencyOf(settings: Settings): string {
  return settings.currency ?? localeCurrency(typeof navigator !== 'undefined' ? navigator.language : 'en-US');
}

/** The ingredient categories, in order. */
export function categoriesOf(settings: Settings): IngredientCategory[] {
  return settings.ingredientCategories?.length ? settings.ingredientCategories : DEFAULT_CATEGORIES;
}

// --- The OG on the timeline

/** The OG entry's date for a start date: the start of that day, so it comes first on the timeline. */
/**
 * A batch's whole timeline, as its page shows it: its own entries and, for a sub-batch, those of the
 * batch it was split from up to the split. What the ABV and the final reading are worked out from.
 */
export async function timelineFor(batch: Batch): Promise<BatchEvent[]> {
  return timelineOf(batch, await batches.list(), await events.list()).events;
}

const ogDate = (startDate: string) => `${startDate}T00:00`;

/**
 * Keeps a batch's OG entry in step with its OG after the batch is saved: created when there is an
 * OG, its value following the OG, removed when the OG is cleared. When the start date changes, an
 * entry still on the old start date moves with it; one moved to another day stays put.
 */
export async function syncOgEntry(batch: Batch, previousStartDate?: string, /** The Brix the OG was typed as; null when it was typed as a gravity. Left out: what the entry has stands, as long as the OG does. */ typed?: number | null): Promise<void> {
  const entry = (await getAll<BatchEvent>('events')).find((e) => e.batchId === batch.id && e.og && !e.deletedAt);
  // A sub-batch reads its OG from the batch it was split from, whose entry is on its timeline already.
  if (sharedOg(batch, await batches.list()) != null) {
    if (entry) await events.remove(entry.id);
    return;
  }
  if (batch.og == null) {
    if (entry) await events.remove(entry.id);
    return;
  }
  if (!entry) {
    await events.save({ id: ogEntryId(batch.id), batchId: batch.id, type: 'gravity', date: ogDate(batch.startDate), value: batch.og, note: '', og: true, ...(typed != null ? { brix: typed } : {}) });
    return;
  }
  const date = previousStartDate && previousStartDate !== batch.startDate && entry.date.startsWith(previousStartDate) ? batch.startDate + entry.date.slice(previousStartDate.length) : entry.date;
  const brix = typed === undefined ? (entry.value === batch.og ? entry.brix : undefined) : (typed ?? undefined);
  if (entry.value !== batch.og || date !== entry.date || brix !== entry.brix) await events.save({ ...entry, value: batch.og, date, brix });
}

/**
 * Gives every sub-batch the OG of the batch it was split from, and takes out OG entries of its own:
 * before v0.3.21, sub-batches kept a copy of the OG that could fall behind, and editing one added a
 * second entry. Writes nothing when they already agree.
 */
async function alignSplits(): Promise<void> {
  const all = await batches.list();
  const shared = new Map(all.filter((b) => parentOf(b, all)).map((b) => [b.id, sharedOg(b, all)]));
  const now = new Date().toISOString();
  const behind = all.filter((b) => shared.get(b.id) != null && b.og !== shared.get(b.id));
  if (behind.length) await putMany('batches', behind.map((b) => ({ ...b, og: shared.get(b.id)!, updatedAt: now })));
  const extra = (await events.list()).filter((e) => e.og && shared.get(e.batchId) != null);
  if (extra.length) await putMany('events', extra.map((e) => ({ ...e, deletedAt: now, updatedAt: now })));
}

/** An OG entry's id, the same on every device: two that each make it, before they sync, make one. */
const ogEntryId = (batchId: string) => `og-${batchId}`;

/** A batch has one OG entry. Two can meet when devices sync: the one BrewHive made goes. */
async function oneOgEntry(): Promise<void> {
  const byBatch = new Map<string, BatchEvent[]>();
  for (const e of await events.list()) if (e.og) byBatch.set(e.batchId, [...(byBatch.get(e.batchId) ?? []), e]);
  const extra = [...byBatch.values()].flatMap((list) => list.sort((a, b) => Number(a.id.startsWith('og-')) - Number(b.id.startsWith('og-')) || (a.id < b.id ? -1 : 1)).slice(1));
  const now = new Date().toISOString();
  await putMany('events', extra.map((e) => ({ ...e, deletedAt: now, updatedAt: now })));
}

/** Batches with an OG but no OG entry (from before there were any) get one on their start date. */
/** v0.3.2 renamed the Jug vessel type to Jar: vessels saved as jugs become jars. Names stay as typed. */
export async function renameJugsToJars(): Promise<void> {
  const jugs = (await getAll<Equipment>('equipment')).filter((e) => (e.vesselType as string) === 'jug');
  if (jugs.length) await putMany('equipment', jugs.map((e) => ({ ...e, vesselType: 'jar' as const })));
}

export async function ensureOgEntries(): Promise<void> {
  await alignSplits();
  await oneOgEntry();
  const all = await getAll<BatchEvent>('events');
  const has = new Set(all.filter((e) => e.og && !e.deletedAt).map((e) => e.batchId));
  // A sub-batch reads its OG from the batch it was split from, so it never gets its own.
  const missing = (await getAll<Batch>('batches')).filter((b) => !b.deletedAt && b.og != null && !has.has(b.id) && !b.parentId);
  await putMany(
    'events',
    missing.map((b) => fresh({ id: ogEntryId(b.id), batchId: b.id, type: 'gravity' as const, date: ogDate(b.startDate), value: b.og, note: '', og: true })),
  );
}

/** Starters to add: not already on the device (by id), and not named like an ingredient in the list. */
function startersToAdd(all: LibraryIngredient[], imperial: boolean, skip: (item: LibraryIngredient) => boolean) {
  const names = new Set(all.filter((i) => !i.deletedAt).map((i) => i.name.trim().toLowerCase()));
  const ids = new Set(all.filter(skip).map((i) => i.id));
  return starterIngredients(imperial).filter((i) => !ids.has(i.id) && !names.has(i.name.toLowerCase()));
}

/**
 * Adds the starter ingredients the device has never had. They have fixed ids, so one you deleted
 * stays deleted (its record is still there, flagged) and restoring a backup never duplicates them.
 * One whose name is already in the list (one you made, say) isn't added. A starter you never
 * edited follows the starter list: its category, its note, and its default unit in the units chosen
 * under More (lb or kg, oz or g, gal or L, fl oz or mL). Called at start and when the units change.
 */
export async function ensureStarterIngredients(): Promise<void> {
  const all = await getAll<LibraryIngredient>('ingredients');
  const imperial = await usesImperialUnits();
  const starters = new Map(starterIngredients(imperial).map((i) => [i.id, i]));
  // Never edited: it keeps up with the starter list.
  const followed = all.flatMap((i) => {
    const starter = starters.get(i.id);
    if (!starter || i.deletedAt || i.createdAt !== i.updatedAt) return [];
    if (starter.category === i.category && starter.notes === i.notes && starter.defaultUnit === i.defaultUnit) return [];
    // Written as-is otherwise, timestamps included, so it still counts as never edited.
    return [{ ...i, category: starter.category, notes: starter.notes, defaultUnit: starter.defaultUnit }];
  });
  await putMany('ingredients', [...followed, ...startersToAdd(all, imperial, () => true).map(fresh)]);
}

/** Starter units follow the volume unit chosen under More: gallons means US units. */
async function usesImperialUnits(): Promise<boolean> {
  return (await loadSettings()).units === 'us';
}

/** A new record with its timestamps, for writing several in one go. */
function fresh<T extends object>(data: T): T & Base {
  const now = new Date().toISOString();
  return { ...data, createdAt: now, updatedAt: now, deletedAt: null } as T & Base;
}

/**
 * Brings back starter ingredients that were deleted (or never added), and nothing else:
 * ingredients you added, prices, and starters you edited stay as they are. Returns how many came back.
 */
export async function restoreStarterIngredients(): Promise<number> {
  // Only live records count as present, so deleted starters come back.
  const missing = startersToAdd(await getAll<LibraryIngredient>('ingredients'), await usesImperialUnits(), (i) => !i.deletedAt);
  // Saved fresh, so a deleted one comes back as it started, with no price.
  await putMany('ingredients', missing.map(fresh));
  return missing.length;
}

/** Starter ingredients never used or changed (see unusedIngredients), for the list's clean-up button. */
export async function findUnusedIngredients(): Promise<LibraryIngredient[]> {
  const [library, allRecipes, allBatches, allEvents, allStock] = await Promise.all([
    getAll<LibraryIngredient>('ingredients'),
    getAll<Recipe>('recipes'),
    getAll<Batch>('batches'),
    getAll<BatchEvent>('events'),
    getAll<StockEntry>('stock'),
  ]);
  return unusedIngredients(library, { recipes: allRecipes, batches: allBatches, events: allEvents, stock: allStock });
}

/**
 * Removes starter ingredients never used or changed, in one go. Restore starter ingredients brings
 * them back. Checked again here, so nothing used since the count was shown is removed. Returns how many.
 */
export async function removeUnusedIngredients(): Promise<number> {
  const unused = await findUnusedIngredients();
  const now = new Date().toISOString();
  await putMany('ingredients', unused.map((i) => ({ ...i, deletedAt: now, updatedAt: now })));
  return unused.length;
}

/** Saves a record a clash was settled for, with what goes along with it. */
export async function saveSettled(store: StoreName, record: Base): Promise<void> {
  if (store === 'settings') return saveSettings(record as unknown as Settings);
  if (store === 'batches') return syncOgEntry(await batches.save(record as Batch));
  await putMany(store, [{ ...record, updatedAt: new Date().toISOString() }]);
}

// --- Settings ---------------------------------------------------------------

function usesImperial(): boolean {
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  return /-(US|LR|MM)$/i.test(locale);
}

export function defaultSettings(): Settings {
  const imperial = usesImperial();
  return {
    id: 'app',
    units: imperial ? 'us' : 'metric',
    tempUnit: imperial ? 'F' : 'C',
    theme: 'system',
    views: {},
    sorts: {},
  };
}

let cachedSettings: Settings | null = null;

export async function loadSettings(): Promise<Settings> {
  const saved = await getOne<Settings>('settings', 'app');
  cachedSettings = { ...defaultSettings(), ...(saved ? upgradeSettings(saved) : {}) };
  // Saved by v0.2.0 or earlier (volumeUnit): store it the current way, so backups say units too.
  if (saved && 'volumeUnit' in saved) await putMany('settings', [cachedSettings]);
  return cachedSettings;
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await loadSettings();
  const next: Settings = { ...current, ...patch, id: 'app' };
  await putMany('settings', [next]);
  rememberTheme(next.theme);
  // Switching between US and metric moves untouched starter ingredients to the matching units.
  if (next.units !== current.units) await ensureStarterIngredients();
}

/** Mirrors the theme into localStorage so main.tsx can apply it before the first paint. */
export function rememberTheme(theme: Settings['theme']): void {
  try {
    localStorage.setItem('brewhive-theme', theme);
  } catch {
    // Storage can be unavailable (private windows); the theme then applies a moment later.
  }
}

// --- Live queries -----------------------------------------------------------

/**
 * Runs an async read and re-runs it after every database write, so screens
 * always show current data. Returns undefined until the first read finishes.
 */
export function useQuery<T>(read: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);
  useEffect(() => {
    let active = true;
    const run = () => {
      read().then(
        (next) => {
          if (active) setValue(next);
        },
        (error) => console.error('BrewHive could not read its database', error),
      );
    };
    run();
    const unsubscribe = subscribe(run);
    return () => {
      active = false;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

export function useSettings(): Settings {
  return useQuery(loadSettings) ?? cachedSettings ?? defaultSettings();
}

/** Every feature, and whether it shows. */
export function useFeatures(): Record<FeatureId, boolean> {
  const settings = useSettings();
  return Object.fromEntries(FEATURES.map((f) => [f.id, hasFeature(settings, f.id)])) as Record<FeatureId, boolean>;
}

/** Whether a feature shows, in Simple / Advanced and Customize (see lib/features.ts). */
export function useFeature(id: FeatureId): boolean {
  return hasFeature(useSettings(), id);
}

/** The remembered List / Shelf view and sort order for one screen. */
export function usePrefs(screen: string, defaultSort: string, defaultView: ViewMode = 'shelf') {
  const settings = useSettings();
  return {
    view: settings.views[screen] ?? defaultView,
    sort: settings.sorts[screen] ?? defaultSort,
    setView: (view: ViewMode) => saveSettings({ views: { ...settings.views, [screen]: view } }),
    setSort: (sort: string) => saveSettings({ sorts: { ...settings.sorts, [screen]: sort } }),
  };
}

/** An entry was logged: reminders it does are done (a repeat moves on), and a bottled or archived batch's close. */
async function afterEntry(entry: BatchEvent): Promise<void> {
  const open = (await reminders.list()).filter((r) => !r.doneAt);
  if (open.length === 0) return;
  const now = nowLocal();
  const ticked = tickedBy(entry, open);
  for (const r of ticked) await reminders.save(doneNow(r, now));
  for (const r of closedBy(entry, open)) if (!ticked.includes(r)) await reminders.save({ ...r, doneAt: now });
}
