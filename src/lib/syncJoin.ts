// What linking a device would do, before it does it: what comes here, and what goes to the others.

import type { StoreName } from '../db/idb.ts';
import { countOf, planRestore, type BackupRecord, type ChangeRow, type StoreCopies } from './restorePlan.ts';
import type { SyncRecord } from './syncMerge.ts';
import { placeOf, type SyncKey } from './syncScope.ts';

export interface JoinPlan {
  /** Things in the synced brew log, by store. */
  counts: Partial<Record<StoreName, number>>;
  /** Added to this device, and to the others. */
  here: ChangeRow[];
  there: ChangeRow[];
  /** On both and different: the newer copy is kept. */
  both: ChangeRow[];
  /** Here, and deleted later on another device. */
  deleted: ChangeRow[];
  /** Nothing of your own here yet, so there's nothing to ask. */
  empty: boolean;
}

export function planJoin(mine: ReadonlyMap<SyncKey, SyncRecord>, theirs: ReadonlyMap<SyncKey, SyncRecord>, staysHere: (key: SyncKey, record: SyncRecord) => boolean): JoinPlan {
  const [toHere, toThere]: Partial<Record<StoreName, StoreCopies>>[] = [{}, {}];
  const sort = (records: ReadonlyMap<SyncKey, SyncRecord>, ours: boolean) => {
    for (const [key, record] of records) {
      const { store } = placeOf(key);
      if (store === 'settings' || (ours && staysHere(key, record))) continue;
      for (const [copies, incoming] of [[toHere, !ours], [toThere, ours]] as const) {
        const lists = (copies[store] ??= { incoming: [], mine: [] });
        lists[incoming ? 'incoming' : 'mine'].push(record as BackupRecord);
      }
    }
  };
  sort(mine, true);
  sort(theirs, false);
  const [here, there] = [planRestore(toHere), planRestore(toThere)];
  return { counts: here.counts, here: here.added, there: there.added, both: [...here.replaced, ...there.replaced], deleted: here.deleted, empty: !countOf([...there.added, ...there.replaced, ...here.replaced, ...here.deleted]) };
}
