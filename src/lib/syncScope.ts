// What syncs. Everything in the brew log does, except what's only for this device: the sample
// batches, starter ingredients nobody has touched, and how lists look. Photos come later.

import type { StoreName } from '../db/idb.ts';
import type { Settings } from '../db/types.ts';
import { cleanSettings } from '../db/validate.ts';
import type { SyncRecord } from './syncMerge.ts';

export const SYNC_STORES: StoreName[] = ['recipes', 'batches', 'events', 'cellar', 'pours', 'ingredients', 'equipment', 'stock', 'shopping', 'packaging', 'reminders', 'settings'];

/** A record's place on the device, such as 'batches/3f2a': its store, then its id. */
export type SyncKey = `${StoreName}/${string}`;
export const keyOf = (store: StoreName, id: string): SyncKey => `${store}/${id}`;
export function placeOf(key: SyncKey): { store: StoreName; id: string } {
  const at = key.indexOf('/');
  return { store: key.slice(0, at) as StoreName, id: key.slice(at + 1) };
}

/** The settings every device shares. The theme, list views, lessons and what's switched on for sharing stay as each device has them. */
const SHARED = ['units', 'tempUnit', 'currency', 'ingredientCategories', 'mode', 'features', 'hideIngredientAdd', 'suggestReminders', 'photoQuality', 'shoppingLinks', 'vesselSort', 'shareName', 'shareBy'] as const satisfies (keyof Settings)[];

export function sharedSettings(settings: Settings): SyncRecord {
  return { id: 'app', ...Object.fromEntries(SHARED.flatMap((f) => (settings[f] === undefined ? [] : [[f, settings[f]]]))) };
}

/** Shared settings as another device sent them, without any that make no sense here. */
export function cleanShared(sent: unknown): SyncRecord {
  const { shoppingLinks } = Object(sent) as Settings;
  return sharedSettings({ ...cleanSettings(sent, {} as Settings), ...(typeof shoppingLinks === 'boolean' ? { shoppingLinks } : {}) });
}

/** This device's settings with the shared ones put in. One that's missing goes back to its default. */
export function withShared(settings: Settings, shared: SyncRecord): Settings {
  const own = Object.fromEntries(Object.entries(settings).filter(([f]) => !(SHARED as readonly string[]).includes(f)));
  return { ...own, ...shared, id: 'app' } as unknown as Settings;
}

/** Which records stay on this device. `samples` is what loading the sample data added (Settings.sample). */
export function staysHere(records: ReadonlyMap<SyncKey, SyncRecord>, samples: Record<string, string[]> = {}): (key: SyncKey, record: SyncRecord) => boolean {
  const ids = new Map(Object.entries(samples).map(([store, list]) => [store, new Set(list)]));
  const isSample = (store: string, id: unknown) => typeof id === 'string' && !!ids.get(store)?.has(id);
  // What was added to a sample goes with it, as clearing the samples does.
  const ofSampleBatch = (r: SyncRecord) => isSample('batches', r.batchId);
  return (key, record) => {
    const { store, id } = placeOf(key);
    if (store === 'ingredients') return id.startsWith('starter-') && record.createdAt === record.updatedAt;
    if (isSample(store, id) || ofSampleBatch(record) || isSample('batches', record.parentId)) return true;
    if (store !== 'pours' && store !== 'packaging') return false;
    const bottle = records.get(keyOf('cellar', String(record.cellarEntryId)));
    return isSample('cellar', record.cellarEntryId) || (!!bottle && ofSampleBatch(bottle));
  };
}
