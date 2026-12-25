// Saving batches imported from another app, and taking them back out (Undo).

import { writeTogether } from './idb.ts';
import type { LibraryIngredient } from './types.ts';
import type { ImportRecords } from '../lib/importing.ts';

const stores = (imports: ImportRecords[], ingredients: LibraryIngredient[]) => [
  { store: 'batches' as const, put: imports.map((r) => r.batch) },
  { store: 'events' as const, put: imports.flatMap((r) => r.events) },
  { store: 'cellar' as const, put: imports.flatMap((r) => r.cellar) },
  { store: 'pours' as const, put: imports.flatMap((r) => r.pours) },
  { store: 'reminders' as const, put: imports.flatMap((r) => r.reminders) },
  { store: 'ingredients' as const, put: ingredients },
];

/** Saves the batches, with their timelines, bottles and reminders, and any new ingredients: all of it, or (if space runs out) none. */
export async function saveImport(imports: ImportRecords[], ingredients: LibraryIngredient[] = []): Promise<void> {
  await writeTogether(stores(imports, ingredients));
}

/** Undoes an import: everything it saved is deleted, as deleting it by hand would. */
export async function undoImport(imports: ImportRecords[], ingredients: LibraryIngredient[] = []): Promise<void> {
  const now = new Date().toISOString();
  await writeTogether(stores(imports, ingredients).map((w) => ({ ...w, put: w.put.map((r) => ({ ...r, deletedAt: now, updatedAt: now })) })));
}
