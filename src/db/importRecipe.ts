// Saving a recipe someone shared, or a newer version of one, and taking it back out (Undo).

import { writeTogether } from './idb.ts';
import type { LibraryIngredient, Recipe } from './types.ts';

/** What was saved: the recipe, the ingredients added with it, and the recipe as it was, if it was updated. */
export interface SharedRecords {
  recipe: Recipe;
  added: LibraryIngredient[];
  before: Recipe | null;
}

/** Saves the recipe and the ingredients added with it together: all of it, or (if space runs out) none. */
export async function saveSharedRecipe({ recipe, added }: SharedRecords): Promise<void> {
  await writeTogether([
    { store: 'recipes', put: [recipe] },
    { store: 'ingredients', put: added },
  ]);
}

/** Undoes it: a new recipe is deleted, an updated one goes back to how it was, and the added ingredients go. */
export async function undoSharedRecipe({ recipe, added, before }: SharedRecords): Promise<void> {
  const now = new Date().toISOString();
  const gone = <T extends object>(r: T) => ({ ...r, deletedAt: now, updatedAt: now });
  await writeTogether([
    { store: 'recipes', put: [before ? { ...before, updatedAt: now } : gone(recipe)] },
    { store: 'ingredients', put: added.map(gone) },
  ]);
}
