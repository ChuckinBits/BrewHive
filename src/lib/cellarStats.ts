// What became of the bottles that left the cellar: drunk, gifted, or entered in competitions.

import type { CellarEntry, Pour, PourType } from '../db/types.ts';
import { latestFirst, sameName } from './cellar.ts';

/** A pour with the bottles it came from. */
export interface PourOf {
  pour: Pour;
  entry: CellarEntry;
}

/** The pours whose bottles are still kept (removing bottles from the cellar removes their history), latest first. */
export function livePours(pours: Pour[], entries: CellarEntry[]): PourOf[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return [...pours].sort(latestFirst).flatMap((pour) => {
    const entry = byId.get(pour.cellarEntryId);
    return entry ? [{ pour, entry }] : [];
  });
}

/** The years with pours, the latest first. Those with no date are in none. */
export const pourYears = (list: PourOf[]): string[] => [...new Set(list.map((x) => x.pour.date.slice(0, 4)).filter(Boolean))].sort().reverse();

/** Only one year's pours, or all of them for null. */
export const inYear = (list: PourOf[], year: string | null): PourOf[] => (year ? list.filter((x) => x.pour.date.startsWith(year)) : list);

export const ofType = (list: PourOf[], type: PourType): PourOf[] => list.filter((x) => x.pour.type === type);

export const bottles = (list: PourOf[]): number => list.reduce((sum, x) => sum + x.pour.count, 0);

export function countByType(list: PourOf[]): Record<PourType, number> {
  return { drank: bottles(ofType(list, 'drank')), gifted: bottles(ofType(list, 'gifted')), competition: bottles(ofType(list, 'competition')), unsaid: bottles(ofType(list, 'unsaid')) };
}

/** Bottles of one batch are one brew, whatever their sizes. Bottles added on their own are each their own. */
const brewKey = (entry: CellarEntry) => entry.batchId ?? entry.id;

export const brewCount = (list: PourOf[]): number => new Set(list.map((x) => brewKey(x.entry))).size;

/** The average rating given to the pours, leaving out those not rated. Null when none is. */
export function averageRating(list: PourOf[]): number | null {
  const rated = list.flatMap((x) => (x.pour.rating == null ? [] : [x.pour.rating]));
  return rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
}

export interface Favorite {
  entry: CellarEntry;
  bottles: number;
  rating: number;
}

/** The brews rated highest as they were drunk. Between equals, the one with more bottles drunk. */
export function favorites(list: PourOf[], max = 5): Favorite[] {
  const brews = new Map<string, PourOf[]>();
  for (const x of ofType(list, 'drank')) brews.set(brewKey(x.entry), [...(brews.get(brewKey(x.entry)) ?? []), x]);
  return [...brews.values()]
    .flatMap((own) => {
      const rating = averageRating(own);
      return rating == null ? [] : [{ entry: own[0].entry, bottles: bottles(own), rating }];
    })
    .sort((a, b) => b.rating - a.rating || b.bottles - a.bottles)
    .slice(0, max);
}

export interface Person {
  /** As last spelled; empty for gifts with no name. */
  name: string;
  gifts: PourOf[];
}

/** The gifts to one person, or with an empty name, those that don't say who. */
export const giftsTo = (list: PourOf[], name: string): PourOf[] => ofType(list, 'gifted').filter((x) => sameName(x.pour.givenTo ?? '', name));

/** Who got bottles, the most first. Gifts with no name come last, together. */
export function people(list: PourOf[]): Person[] {
  const found: Person[] = [];
  for (const x of ofType(list, 'gifted')) {
    const name = (x.pour.givenTo ?? '').trim();
    const person = found.find((p) => sameName(p.name, name));
    if (person) person.gifts.push(x);
    else found.push({ name, gifts: [x] });
  }
  return found.sort((a, b) => Number(!a.name) - Number(!b.name) || bottles(b.gifts) - bottles(a.gifts));
}

/** Competitions entered: the same name in another year is another one, and without a name, each date is, or each brew when there's no date. */
export function competitionCount(list: PourOf[]): number {
  return new Set(ofType(list, 'competition').map(({ pour, entry }) => (pour.competition?.trim() ? `${pour.competition.trim().toLocaleLowerCase()}|${pour.date.slice(0, 4)}` : pour.date || brewKey(entry)))).size;
}

/** Whether a result, in someone's own words, reads as an award: a place from first to third, a medal, a mention… */
export function isAward(result: string | undefined): boolean {
  const text = (result ?? '').toLocaleLowerCase();
  if (/\b(no|not|none|without|didn['’]?t|never)\b/.test(text)) return false;
  return /\b(1st|2nd|3rd|(first|second|third)(?! round)|gold|silver|bronze|medals?|ribbons?|awards?|trophy|winner|won|champion|best (of|in)|honou?rable mention)\b/.test(text.replace(/\b(1st|2nd|3rd) round\b/g, ''));
}

export const awardCount = (list: PourOf[]): number => ofType(list, 'competition').filter((x) => isAward(x.pour.result)).length;
