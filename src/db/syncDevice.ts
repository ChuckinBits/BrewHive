// What sync keeps on this device: its account, and every record as it last synced. None of it goes in
// a backup, as whoever has it could read the brew log and change it.

import { canonical } from '../lib/restorePlan.ts';
import { thumbnailOf } from '../lib/photos.ts';
import type { NewAccount, SyncAccount } from '../lib/syncAccount.ts';
import type { SyncDeviceStore, Synced } from '../lib/syncEngine.ts';
import type { PhotoStore } from '../lib/syncPhotos.ts';
import type { Clash, SyncRecord } from '../lib/syncMerge.ts';
import { SYNC_STORES, keyOf, placeOf, sharedSettings, staysHere, withShared, type SyncKey } from '../lib/syncScope.ts';
import { changeTogether, getIds, getOne, putMany, readTogether, writeTogether, type StoreName } from './idb.ts';
import { defaultSettings } from './store.ts';
import type { Photo, PhotoFile, Settings } from './types.ts';

/** This device's place in a synced brew log. */
export interface SyncState extends SyncAccount {
  id: 'account';
  /** What this device is called on the others. */
  name: string;
  /** How far it has read. */
  cursor: number;
  /** When it last synced, or null before it has. */
  syncedAt: string | null;
  /** How many records the first sync takes and sends together, for showing how far it is. */
  firstTotal?: number;
  /** The day the recovery key was saved on this device, if it was here. */
  keySavedOn?: string;
  /** The last day its code pays for, as the server last said, or '' for no end. */
  until?: string;
  /** Changed on two devices, and not looked at yet. */
  clashes: Clash[];
  /** Whether it reads photos. BrewHive from before they synced skipped them, so it reads everything once more. */
  photos?: true;
  /** It was removed from another device, or everything on the server was deleted. */
  removed?: boolean;
}

/** An account that's being made. Kept from before it's sent, so losing the answer doesn't lose the account. */
export interface PendingAccount {
  id: 'pending';
  code: string;
  made: NewAccount;
}

export const readSyncState = (): Promise<SyncState | undefined> => getOne<SyncState>('sync', 'account');
export const readPending = (): Promise<PendingAccount | undefined> => getOne<PendingAccount>('sync', 'pending');
export const keepPending = (code: string, made: NewAccount): Promise<void> => putMany<PendingAccount>('sync', [{ id: 'pending', code, made }]);

/** Links this device. Nothing counts as synced yet, so the first sync takes and sends everything. */
export async function linkDevice(account: SyncAccount, about: { name: string; firstTotal: number; keySavedOn?: string; until?: string }): Promise<void> {
  await unlinkDevice();
  await putMany<SyncState>('sync', [{ id: 'account', token: account.token, dataKey: account.dataKey, cursor: 0, syncedAt: null, clashes: [], photos: true, ...about }]);
}

/** Forgets the account. The brew log stays. */
export async function unlinkDevice(): Promise<void> {
  const synced = ((await readTogether(['synced'])).get('synced') as { id: string }[]).map((s) => s.id);
  await writeTogether([
    { store: 'sync', remove: ['account', 'pending'] },
    { store: 'synced', remove: synced },
  ]);
}

/** Changes what's kept about the account, if it's still this one. */
export const changeSyncState = (token: string, change: (state: SyncState) => Partial<SyncState>): Promise<boolean> =>
  changeTogether([{ store: 'sync', id: 'account' }], [], ([found]) => {
    const state = found as SyncState | undefined;
    return state?.token === token ? [{ store: 'sync', put: [{ ...state, ...change(state) }] }] : null;
  });

type SyncedRow = Synced & { id: string };

/**
 * The device's own database, for syncEngine.ts. `token` is the account's: nothing is saved once it's unlinked.
 * Its saves are quiet: call notify (idb.ts) when the sync is over.
 */
export const deviceStore = (token: string): SyncDeviceStore => ({
  async read() {
    const stores = await readTogether([...SYNC_STORES, 'sync', 'synced']);
    const records = new Map<SyncKey, SyncRecord>();
    let samples: Record<string, string[]> | undefined;
    for (const store of SYNC_STORES) {
      for (const record of stores.get(store) as SyncRecord[]) {
        if (store !== 'settings') records.set(keyOf(store, record.id), record);
        else if (record.id === 'app') {
          records.set('settings/app', sharedSettings(record as unknown as Settings));
          samples = (record as unknown as Settings).sample?.ids;
        }
      }
    }
    const synced = new Map((stores.get('synced') as SyncedRow[]).map(({ id, seq, record }) => [id as SyncKey, { seq, record }]));
    const state = (stores.get('sync') as SyncState[]).find((s) => s.id === 'account');
    return { records, synced, cursor: state?.photos ? state.cursor : 0, staysHere: staysHere(records, samples) };
  },
  save({ records, synced, cursor }) {
    const read = [{ store: 'sync' as StoreName, id: 'account' }, ...records.map(({ key }) => placeOf(key))];
    return changeTogether(read, ['synced', ...(records.some(({ key }) => placeOf(key).store === 'photos') ? ['photoFiles' as const] : [])], ([found, ...here]) => {
      const state = found as SyncState | undefined;
      if (state?.token !== token) return null;
      const puts: { store: StoreName; put?: unknown[]; remove?: string[] }[] = [];
      for (const [i, { key, was, now }] of records.entries()) {
        const { store } = placeOf(key);
        const mine = here[i] as SyncRecord | undefined;
        const settings = store === 'settings';
        if (canonical(settings && mine ? sharedSettings(mine as unknown as Settings) : mine) !== canonical(was)) return null;
        puts.push({ store, put: [settings ? withShared((mine as unknown as Settings | undefined) ?? defaultSettings(), now) : now] });
        if (store === 'photos' && now.deletedAt) puts.push({ store: 'photoFiles', remove: [now.id] });
      }
      puts.push({ store: 'synced', put: synced.map(({ key, synced: s }): SyncedRow => ({ id: key, ...s })) });
      if (cursor !== undefined) puts.push({ store: 'sync', put: [{ ...state, cursor, photos: true }] });
      return puts;
    }, true);
  },
});

/** The photos themselves, for syncPhotos.ts. Quiet too. */
export const devicePhotos = (token: string): PhotoStore => ({
  here: async () => new Set(await getIds('photoFiles')),
  read: async (id) => (await getOne<PhotoFile>('photoFiles', id))?.full ?? null,
  async save(id, full) {
    // Made before the database is opened for writing, which won't wait for it. Without one, lists show the photo.
    const thumb = await thumbnailOf(new Blob([full], { type: 'image/jpeg' })).then((t) => t.arrayBuffer(), () => null);
    const read = [{ store: 'sync' as StoreName, id: 'account' }, { store: 'photos' as StoreName, id }];
    return changeTogether(read, ['photoFiles'], ([state, photo]) => {
      const wanted = (state as SyncState | undefined)?.token === token && !!photo && !(photo as Photo).deletedAt;
      return wanted ? [{ store: 'photoFiles', put: [{ id, full, thumb } satisfies PhotoFile] }] : null;
    }, true);
  },
});
