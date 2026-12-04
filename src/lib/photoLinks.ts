// Which photo is a bottle's label or a recipe's cover, from the photos there are.

import type { Photo, Recipe } from '../db/types.ts';

const kept = (p: Photo) => !p.deletedAt && !!p.blob;

/** The cellar bottles' label: the newest photo taken for them. */
export function labelPhoto(cellarId: string, all: Photo[]): Photo | null {
  return all.filter((p) => kept(p) && p.cellarId === cellarId).sort((a, b) => (b.takenAt || b.createdAt).localeCompare(a.takenAt || a.createdAt))[0] ?? null;
}

/** A recipe's cover photo, if it has one still kept. */
export function coverPhoto(recipe: Pick<Recipe, 'coverPhotoId'>, all: Photo[]): Photo | null {
  return recipe.coverPhotoId ? (all.find((p) => p.id === recipe.coverPhotoId && kept(p)) ?? null) : null;
}

/** Photos to pick a recipe's cover from: those of the batches made from it, and any taken for it. Newest first. */
export function coverChoices(recipeId: string, batchIds: string[], all: Photo[]): Photo[] {
  const ids = new Set(batchIds);
  return all
    .filter((p) => kept(p) && ((p.batchId && ids.has(p.batchId)) || p.recipeId === recipeId))
    .sort((a, b) => (b.takenAt || b.createdAt).localeCompare(a.takenAt || a.createdAt));
}
