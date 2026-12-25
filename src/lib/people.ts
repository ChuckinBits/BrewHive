// The people in your brew log: who was gifted bottles (Given to, on a pour) and who told you what they
// thought (Taster, on a tasting). The same name in both is the same person.

import type { Batch, BatchEvent, Pour } from '../db/types.ts';
import { sameName, usedNames } from './cellar.ts';
import type { PourOf } from './cellarStats.ts';
import { people as giftedPeople } from './cellarStats.ts';

/** A tasting by someone else, with the batch it was of. */
export interface TastingOf {
  event: BatchEvent;
  batch: Batch;
  taster: string;
}

/** Tastings by others, latest first. One with no taster was yours. */
export function tastingsByOthers(events: BatchEvent[], batches: Batch[]): TastingOf[] {
  const byId = new Map(batches.filter((b) => !b.deletedAt).map((b) => [b.id, b]));
  return events
    .filter((e) => e.type === 'tasting' && !e.deletedAt && e.taster?.trim())
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .flatMap((event) => {
      const batch = byId.get(event.batchId);
      return batch ? [{ event, batch, taster: event.taster!.trim() }] : [];
    });
}

export interface Taster {
  /** As last spelled. */
  name: string;
  tastings: TastingOf[];
}

export const tastingsBy = (list: TastingOf[], name: string): TastingOf[] => list.filter((t) => sameName(t.taster, name));

/** Who gave feedback, the most first, and between equals the latest. */
export function tasters(list: TastingOf[]): Taster[] {
  const found: Taster[] = [];
  for (const t of list) {
    const taster = found.find((x) => sameName(x.name, t.taster));
    if (taster) taster.tastings.push(t);
    else found.push({ name: t.taster, tastings: [t] });
  }
  return found.sort((a, b) => b.tastings.length - a.tastings.length);
}

/** How many batches the tastings were of. */
export const tastedCount = (list: TastingOf[]): number => new Set(list.map((t) => t.batch.id)).size;

/** The average rating they gave, leaving out tastings with none. */
export function averageTasting(list: TastingOf[]): number | null {
  const rated = list.flatMap((t) => (t.event.rating == null ? [] : [t.event.rating]));
  return rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
}

/** Everyone with a name, gifted or tasting: how many, each once. */
export function peopleCount(pours: PourOf[], tastings: TastingOf[]): number {
  const names = [...giftedPeople(pours).map((p) => p.name).filter(Boolean), ...tasters(tastings).map((t) => t.name)];
  return names.filter((n, i) => names.findIndex((x) => sameName(x, n)) === i).length;
}

/** Names to offer for a gift: people gifted before, the latest first, then tasters. For a taster, the other way round. */
export function knownPeople(pours: Pour[], events: BatchEvent[], first: 'gifts' | 'tasters'): string[] {
  const gifted = usedNames(pours, 'givenTo');
  const tasted = events
    .filter((e) => e.type === 'tasting' && !e.deletedAt && e.taster?.trim())
    // Dates go to the minute, so two in the same one go by when they were saved.
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((e) => e.taster!.trim());
  const names = first === 'gifts' ? [...gifted, ...tasted] : [...tasted, ...gifted];
  return names.filter((n, i) => names.findIndex((x) => sameName(x, n)) === i);
}
