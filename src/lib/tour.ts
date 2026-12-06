// The Get started checklist: a few things to do with the sample batches, each ticked off when it's
// actually been done. Only what's done after the checklist started counts. Advanced adds a dose
// from a nutrient schedule and a stock purchase, when those are on.

import type { Batch, BatchEvent, CellarEntry, Photo, Reminder, StockEntry } from '../db/types.ts';

export type TourItemId = 'open' | 'reading' | 'primary' | 'photo' | 'reminder' | 'bottle' | 'dose' | 'stock';

export interface TourItem {
  id: TourItemId;
  label: string;
  hint: string;
  /** Where to do it. */
  to: string;
  done: boolean;
}

export interface TourData {
  startedAt: string;
  seen: string[];
  batches: Batch[];
  events: BatchEvent[];
  photos: Photo[];
  reminders: Reminder[];
  cellar: CellarEntry[];
  stock: StockEntry[];
}

/** The sample batch a step uses, by name, if it's still there. */
export const sampleBatch = (batches: Batch[], name: string) => batches.find((b) => !b.deletedAt && b.name === name);

const since = (startedAt: string) => (r: { createdAt: string; deletedAt?: string | null }) => !r.deletedAt && r.createdAt >= startedAt;

/** The checklist, in order, with what's done. `extras`: the Advanced steps that are on. */
export function tourItems(d: TourData, extras: { nutrients: boolean; stock: boolean }): TourItem[] {
  const fresh = since(d.startedAt);
  const sunrise = sampleBatch(d.batches, 'Strawberry Sunrise');
  const spice = sampleBatch(d.batches, 'Winter Spice');
  const blossom = sampleBatch(d.batches, 'Orange Blossom Traditional');
  const at = (b: Batch | undefined) => (b ? `/batches/${b.id}` : '/');
  const planned = new Set(d.batches.flatMap((b) => b.nutrientPlan?.lineIds ?? []));
  const items: TourItem[] = [
    {
      id: 'open',
      label: 'Open Strawberry Sunrise',
      hint: 'Tap its carboy on Batches. A batch has its stages, numbers and timeline.',
      to: at(sunrise),
      done: d.seen.includes('open'),
    },
    {
      id: 'reading',
      label: 'Log a gravity reading',
      hint: 'On a batch, tap Add entry, then Gravity reading.',
      to: at(sunrise),
      done: d.events.some((e) => fresh(e) && e.type === 'gravity'),
    },
    {
      id: 'primary',
      label: 'Move Strawberry Sunrise to Primary',
      hint: 'Tap Primary in its stages, as you pitch the yeast.',
      to: at(sunrise),
      done: d.events.some((e) => fresh(e) && e.type === 'status' && e.toStatus === 'primary'),
    },
    {
      id: 'photo',
      label: 'Add a photo',
      hint: 'Tap the camera at the top of a batch.',
      to: at(sunrise),
      done: d.photos.some((p) => fresh(p) && p.bytes > 0),
    },
    {
      id: 'reminder',
      label: 'Set a reminder',
      hint: 'On a batch, tap Add reminder, such as a reading in 3 days.',
      to: at(sunrise),
      done: d.reminders.some(fresh),
    },
    {
      id: 'bottle',
      label: 'Bottle a batch into the cellar',
      hint: 'Winter Spice is aging: tap Bottled in its stages, then pick the bottles.',
      to: at(spice),
      done: d.cellar.some(fresh),
    },
  ];
  if (extras.nutrients)
    items.push({
      id: 'dose',
      label: 'Log a nutrient dose',
      hint: 'Orange Blossom Traditional has a nutrient schedule: tap Log beside a dose.',
      to: at(blossom),
      done: d.events.some((e) => fresh(e) && e.type === 'ingredient' && !!e.ingredientLineId && planned.has(e.ingredientLineId)),
    });
  if (extras.stock)
    items.push({
      id: 'stock',
      label: 'Add a purchase to your stock',
      hint: 'In More, Ingredients: open one, such as a honey, and tap + Add purchase.',
      to: '/ingredients',
      done: d.stock.some(fresh),
    });
  return items;
}
