// Which photo is a bottle's label or a recipe's cover, from the photos there are.

import { MAX_FRAME_ZOOM, type Photo, type PhotoFrame, type Recipe } from '../db/types.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Where a photo goes to fill a box (a label, a tile): its size and offset, in the box's units. The
 * photo always covers the box; its frame says which part shows and how close.
 */
export function framePlacement(boxW: number, boxH: number, imgW: number, imgH: number, frame?: PhotoFrame | null) {
  const iw = imgW || 1;
  const ih = imgH || 1;
  const scale = Math.max(boxW / iw, boxH / ih) * clamp(frame?.zoom ?? 1, 1, MAX_FRAME_ZOOM);
  const w = iw * scale;
  const h = ih * scale;
  const x = clamp(boxW / 2 - (frame?.x ?? 0.5) * w, boxW - w, 0);
  const y = clamp(boxH / 2 - (frame?.y ?? 0.5) * h, boxH - h, 0);
  return { x, y, w, h };
}

/** A frame moved by dx, dy (in the box's units), or zoomed, kept so the photo still covers the box. */
export function moveFrame(frame: PhotoFrame | null | undefined, boxW: number, boxH: number, imgW: number, imgH: number, dx: number, dy: number, zoom?: number): PhotoFrame {
  const z = clamp(zoom ?? frame?.zoom ?? 1, 1, MAX_FRAME_ZOOM);
  const start = framePlacement(boxW, boxH, imgW, imgH, { x: frame?.x ?? 0.5, y: frame?.y ?? 0.5, zoom: z });
  const placed = framePlacement(boxW, boxH, imgW, imgH, {
    x: (boxW / 2 - (start.x + dx)) / start.w,
    y: (boxH / 2 - (start.y + dy)) / start.h,
    zoom: z,
  });
  // Read back from where it actually sits, so a frame pushed past an edge doesn't stay past it.
  return { x: (boxW / 2 - placed.x) / placed.w, y: (boxH / 2 - placed.y) / placed.h, zoom: z };
}

const kept = (p: Photo) => !p.deletedAt && p.bytes > 0;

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
