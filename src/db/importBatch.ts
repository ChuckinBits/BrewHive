// Saving a batch imported from another app, and taking it back out (Undo).

import { writeTogether } from './idb.ts';
import type { ImportRecords } from '../lib/importing.ts';

/** Saves the batch, its timeline and its bottles together: all of it, or (if space runs out) none. */
export async function saveImport(records: ImportRecords): Promise<void> {
  await writeTogether([
    { store: 'batches', put: [records.batch] },
    { store: 'events', put: records.events },
    { store: 'cellar', put: records.cellar },
  ]);
}

/** Undoes an import: the batch, its entries and its bottles are deleted, as deleting them by hand would. */
export async function undoImport(records: ImportRecords): Promise<void> {
  const now = new Date().toISOString();
  const gone = <T extends object>(r: T) => ({ ...r, deletedAt: now, updatedAt: now });
  await writeTogether([
    { store: 'batches', put: [gone(records.batch)] },
    { store: 'events', put: records.events.map(gone) },
    { store: 'cellar', put: records.cellar.map(gone) },
  ]);
}
