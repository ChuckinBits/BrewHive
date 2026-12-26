// Statistics (More, Statistics): your brewing added up, your yeasts compared, and what you ferment
// the most of. All of it is worked out from batches and their timelines.
//
// A batch that was split counts once, as the brew it was. What its sub-batches came to (rating, ABV,
// days) is averaged, so splitting one into six doesn't outweigh the rest.

import { typeLabel, type Batch, type BatchEvent, type BeverageType, type CellarEntry, type IngredientLine, type LibraryIngredient, type Photo, type Pour } from '../db/types.ts';
import { attenuation, batchAbv, effectiveOG, finalReading, projectedAbv, stabilizedBefore } from './batch.ts';
import { batchStats } from './batchStats.ts';
import { convert } from './cost.ts';
import { parseNum } from './format.ts';
import { isYeast } from './scale.ts';
import { timelineOf } from './split.ts';
import { splitAmount } from './stages.ts';
import { fermentableOf } from './sugar.ts';

const mean = (list: (number | null)[]): number | null => {
  const known = list.filter((n): n is number => n != null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
const most = (list: (number | null)[]): number | null => list.reduce((a, b) => (a == null || (b != null && b > a) ? b : a), null);

/** What a batch came to. Everything but the rating waits for a final gravity reading. */
export interface Result {
  batch: Batch;
  rating: number | null;
  /** Days from the start to the final gravity reading. */
  days: number | null;
  /** Points a day, on average. */
  rate: number | null;
  abv: number | null;
  attenuation: number | null;
  /** Whether it got down to the final gravity aimed for. Null when none was set. */
  reached: boolean | null;
  /** The yeasts in it. */
  yeasts: YeastName[];
}

/** One brew: a batch, or one that was split with its sub-batches. */
export interface Brew {
  batch: Batch;
  /** The batch itself, or the sub-batches it became. */
  parts: Result[];
  /** The batch and everything split from it. */
  family: Batch[];
}

/** A yeast as an ingredient in your library, or by name when it isn't in it. */
export interface YeastName {
  key: string;
  name: string;
}

const clean = (name: string) => name.trim().toLowerCase();

/** The library ingredient a line or an entry is: by its link, or by name. */
function itemOf(line: { ingredientId?: string; name: string }, library: LibraryIngredient[]): LibraryIngredient | undefined {
  return library.find((i) => i.id === line.ingredientId) ?? library.find((i) => clean(i.name) === clean(line.name));
}

/** The yeasts in a batch, from its ingredients and what its timeline says went in. Each once. */
export function yeastsOf(batch: Batch, timeline: BatchEvent[], library: LibraryIngredient[]): YeastName[] {
  const lines = [
    ...batch.ingredients.map((l) => ({ name: l.name, ingredientId: l.ingredientId })),
    ...timeline.filter((e) => e.type === 'ingredient' && !e.deletedAt && e.ingredient).map((e) => ({ name: e.ingredient!, ingredientId: e.ingredientId })),
  ];
  const found = new Map<string, YeastName>();
  for (const line of lines) {
    if (!line.name.trim() || !isYeast(line, library)) continue;
    const item = itemOf(line, library);
    // Not in the library, "Yeast nutrient" is told from a yeast by its name.
    if (!item && /nutrient|energi[sz]er|hulls?\b/i.test(line.name)) continue;
    const key = item?.id ?? `name:${clean(line.name)}`;
    if (!found.has(key)) found.set(key, { key, name: item?.name ?? line.name.trim() });
  }
  return [...found.values()];
}

function resultOf(batch: Batch, timeline: BatchEvent[], library: LibraryIngredient[], today: string): Result {
  const final = finalReading(timeline);
  const stats = final ? batchStats(batch, timeline, today) : null;
  const aimed = batch.targetMode === 'abv' ? batch.targetAbv != null : batch.targetFG != null;
  const target = final && aimed ? projectedAbv(effectiveOG(batch, timeline), batch)?.targetFG : null;
  return {
    batch,
    rating: batch.rating,
    days: stats?.daysToFG ?? null,
    rate: stats?.averageRate ?? null,
    abv: final ? batchAbv(batch, timeline) : null,
    attenuation: final ? attenuation(batch, timeline) : null,
    // A hydrometer is read to a point or two.
    reached: final && target != null ? (final.value as number) <= target + 0.002 : null,
    yeasts: yeastsOf(batch, timeline, library),
  };
}

/** Your brews, the latest first. Planned batches haven't happened yet, so they're left out. */
export function brewsOf(batches: Batch[], events: BatchEvent[], library: LibraryIngredient[], today: string): Brew[] {
  const live = batches.filter((b) => !b.deletedAt);
  const ids = new Set(live.map((b) => b.id));
  const childrenOf = new Map<string, Batch[]>();
  for (const b of live) if (b.parentId && ids.has(b.parentId)) childrenOf.set(b.parentId, [...(childrenOf.get(b.parentId) ?? []), b]);
  for (const list of childrenOf.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const eventsOf = new Map<string, BatchEvent[]>();
  for (const e of events) {
    if (e.deletedAt) continue;
    const own = eventsOf.get(e.batchId);
    if (own) own.push(e);
    else eventsOf.set(e.batchId, [e]);
  }
  const familyOf = (b: Batch): Batch[] => [b, ...(childrenOf.get(b.id) ?? []).flatMap(familyOf)];
  return live
    .filter((b) => !(b.parentId && ids.has(b.parentId)) && b.status !== 'planned')
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.createdAt.localeCompare(a.createdAt))
    .map((batch) => {
      const family = familyOf(batch);
      const theirs = family.flatMap((b) => eventsOf.get(b.id) ?? []);
      const parts = family.filter((b) => !childrenOf.has(b.id)).map((b) => resultOf(b, timelineOf(b, family, theirs).events, library, today));
      return { batch, parts, family };
    });
}

/** The brews' years, the latest first. */
export const brewYears = (brews: Brew[]): string[] => [...new Set(brews.map((b) => b.batch.startDate.slice(0, 4)))].sort().reverse();

type Measure = 'rating' | 'days' | 'rate' | 'abv' | 'attenuation';
/** One brew's number: its own, or its sub-batches' average. */
const brewValue = (brew: Brew, of: Measure): number | null => mean(brew.parts.map((p) => p[of])) ?? (of === 'rating' ? brew.batch.rating : null);

export interface Best {
  batch: Batch;
  value: number;
}

export interface Overview {
  brews: number;
  /** Everything brewed, in liters, and how many brews have a volume. */
  volumeL: number;
  averageVolumeL: number | null;
  rating: number | null;
  abv: number | null;
  days: number | null;
  /** How many of each kind of drink that was brewed, with its styles, the most first. */
  kinds: { kind: string; count: number; styles: { style: string; count: number }[] }[];
  records: { rated: Best | null; strongest: Best | null; fastest: Best | null; biggest: Best | null };
}

/** Mead, cider and wine. Everything else is Freestyle. */
const KINDS: BeverageType[] = ['mead', 'cider', 'wine'];

function kindsOf(brews: Brew[]): Overview['kinds'] {
  const kinds = new Map<string, Map<string, { style: string; count: number }>>();
  for (const { batch } of brews) {
    const listed = KINDS.includes(batch.beverageType);
    const kind = listed ? typeLabel(batch.beverageType) : typeLabel('other');
    // A beer among the others says so.
    const style = batch.style.trim() || (listed || batch.beverageType === 'other' ? 'No style' : typeLabel(batch.beverageType));
    const styles = kinds.get(kind) ?? new Map<string, { style: string; count: number }>();
    kinds.set(kind, styles);
    const seen = styles.get(clean(style));
    if (seen) seen.count++;
    else styles.set(clean(style), { style, count: 1 });
  }
  const last = (s: string) => Number(s === 'No style' || s === typeLabel('other'));
  return [...kinds]
    .map(([kind, styles]) => {
      const list = [...styles.values()].sort((a, b) => last(a.style) - last(b.style) || b.count - a.count || a.style.localeCompare(b.style));
      return { kind, count: list.reduce((n, s) => n + s.count, 0), styles: list };
    })
    .sort((a, b) => last(a.kind) - last(b.kind) || b.count - a.count || a.kind.localeCompare(b.kind));
}

export function overview(brews: Brew[]): Overview {
  const volumes = brews.flatMap((b) => (b.batch.volumeL ? [b.batch.volumeL] : []));
  const volumeL = volumes.reduce((a, b) => a + b, 0);
  // The best of all, and between equals the latest (brews come latest first).
  const parts = brews.flatMap((b) => b.parts);
  const best = (of: Measure, low = false): Best | null =>
    parts.reduce<Best | null>((top, { batch, [of]: value }) => (value != null && (!top || (low ? value < top.value : value > top.value)) ? { batch, value } : top), null);
  return {
    brews: brews.length,
    volumeL,
    averageVolumeL: volumes.length ? volumeL / volumes.length : null,
    rating: mean(brews.map((b) => brewValue(b, 'rating'))),
    abv: mean(brews.map((b) => brewValue(b, 'abv'))),
    days: mean(brews.map((b) => brewValue(b, 'days'))),
    kinds: kindsOf(brews),
    records: {
      rated: best('rating'),
      strongest: best('abv'),
      fastest: best('days', true),
      biggest: brews.reduce<Best | null>((top, { batch }) => (batch.volumeL && (!top || batch.volumeL > top.value) ? { batch, value: batch.volumeL } : top), null),
    },
  };
}

/** Photos of these brews: of the batch, its sub-batches and their entries. */
export function photosOf(brews: Brew[], photos: Pick<Photo, 'batchId' | 'deletedAt'>[]): number {
  const ids = new Set(brews.flatMap((b) => b.family.map((f) => f.id)));
  return photos.filter((p) => !p.deletedAt && p.batchId && ids.has(p.batchId)).length;
}

/** Bottles filled: those still in the cellar and those that left it, by the year they were bottled. */
export function bottlesFilled(entries: CellarEntry[], pours: Pour[], year: string | null): number {
  const kept = entries.filter((e) => !e.deletedAt && (!year || e.bottledDate.startsWith(year)));
  const ids = new Set(kept.map((e) => e.id));
  return kept.reduce((sum, e) => sum + e.count, 0) + pours.filter((p) => !p.deletedAt && ids.has(p.cellarEntryId)).reduce((sum, p) => sum + p.count, 0);
}

// --- Yeasts

/** What yeasts are compared by. */
export type YeastMeasure = 'rating' | 'days' | 'abv' | 'attenuation';

export interface YeastStats extends YeastName {
  /** Brews with this yeast alone, the latest first. For one that was split, only the parts with it alone. */
  brews: Brew[];
  /** Brews it shared with another yeast: which one did the work isn't known, so they aren't counted. */
  shared: Batch[];
  rating: number | null;
  days: number | null;
  rate: number | null;
  /** The highest ABV it reached, and the lowest of its brews. */
  abv: number | null;
  lowAbv: number | null;
  attenuation: number | null;
  /** How many brews have each number. */
  counts: { [M in YeastMeasure]: number };
  /** Brews that got down to their target FG, out of those that had one. */
  reached: number;
  aimed: number;
}

export function yeastStats(brews: Brew[]): YeastStats[] {
  const found = new Map<string, { yeast: YeastName; brews: Brew[]; shared: Batch[] }>();
  for (const brew of brews) {
    for (const yeast of new Map(brew.parts.flatMap((p) => p.yeasts).map((y) => [y.key, y])).values()) {
      const entry = found.get(yeast.key) ?? { yeast, brews: [], shared: [] };
      found.set(yeast.key, entry);
      const alone = brew.parts.filter((p) => p.yeasts.length === 1 && p.yeasts[0].key === yeast.key);
      if (alone.length) entry.brews.push({ ...brew, parts: alone });
      else entry.shared.push(brew.batch);
    }
  }
  return [...found.values()]
    .map(({ yeast, brews: own, shared }): YeastStats => {
      const values = (of: Measure) => own.map((b) => brewValue(b, of));
      const count = (of: Measure) => values(of).filter((v) => v != null).length;
      const abvs = own.flatMap((b) => b.parts.map((p) => p.abv)).filter((v): v is number => v != null);
      const aimed = own.map((b) => b.parts.map((p) => p.reached).filter((r) => r != null)).filter((r) => r.length > 0);
      return {
        ...yeast,
        brews: own,
        shared,
        rating: mean(values('rating')),
        days: mean(values('days')),
        rate: mean(values('rate')),
        abv: most(abvs),
        lowAbv: abvs.length ? Math.min(...abvs) : null,
        attenuation: mean(values('attenuation')),
        counts: { rating: count('rating'), days: count('days'), abv: count('abv'), attenuation: count('attenuation') },
        aimed: aimed.length,
        reached: aimed.filter((r) => r.every(Boolean)).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Yeasts by one number, the best first: those with two brews or more to go by, those with only one,
 * which says little, and those with none yet.
 */
export function rankYeasts(yeasts: YeastStats[], by: YeastMeasure): { ranked: YeastStats[]; single: YeastStats[]; none: YeastStats[] } {
  const known = yeasts.filter((y) => y[by] != null).sort((a, b) => (by === 'days' ? 1 : -1) * (a[by]! - b[by]!) || b.counts[by] - a.counts[by] || a.name.localeCompare(b.name));
  return { ranked: known.filter((y) => y.counts[by] > 1), single: known.filter((y) => y.counts[by] === 1), none: yeasts.filter((y) => y[by] == null) };
}

/**
 * How a batch did next to your other brews with its yeast. Null when it has none, or more than one, or
 * when no other brew has it. `days` is how many more it took to reach its final gravity than they did
 * on average (negative: fewer), null when it or they haven't got there.
 */
export function besideItsYeast(batch: Batch, brews: Brew[]): { yeast: YeastStats; others: number; days: number | null } | null {
  const brew = brews.find((b) => b.family.some((f) => f.id === batch.id));
  const yeast = brew && yeastStats(brews).find((y) => y.brews.some((b) => b.batch.id === brew.batch.id && (batch.status === 'split' || b.parts.some((p) => p.batch.id === batch.id))));
  if (!brew || !yeast) return null;
  const others = yeast.brews.filter((b) => b.batch.id !== brew.batch.id);
  if (others.length === 0) return null;
  const own = brew.parts.find((p) => p.batch.id === batch.id)?.days ?? (batch.status === 'split' ? brewValue(brew, 'days') : null);
  const theirs = mean(others.map((b) => brewValue(b, 'days')));
  return { yeast, others: others.length, days: own != null && theirs != null ? Math.round(own - theirs) : null };
}

// --- What you ferment the most of

/** An ingredient that ferments, with all that was used of it: by weight, or by volume for a juice. */
export interface Used {
  name: string;
  pounds: number;
  gallons: number;
}

/**
 * Roughly how much sugar a pound brings, in gravity points per pound per gallon, and a gallon's weight.
 * It only decides the order, since pounds of fruit and gallons of juice don't compare any other way.
 */
function sugarIn(name: string, category: string | undefined): { ppg: number; lbPerGal: number } | null {
  const known = fermentableOf({ name, category: category ?? '' });
  if (known) return { ppg: known.ppg, lbPerGal: known.lbPerGal ?? 7 };
  const juice = /\b(juice|cider|must)\b/i.test(name);
  if (/concentrate/i.test(name) && (juice || category === 'juice')) return { ppg: 30, lbPerGal: 11 };
  if (category === 'juice' || (!category && juice)) return { ppg: /grape/i.test(name) ? 9 : 5.5, lbPerGal: 8.8 };
  if (category === 'fruit') return { ppg: /grape(?!fruit)/i.test(name) ? 8 : 5, lbPerGal: 5 };
  if (category === 'grain') return { ppg: 28, lbPerGal: 5 };
  if (/\b(agave|molasses|treacle|golden syrup)\b/i.test(name)) return { ppg: 34, lbPerGal: 11.5 };
  return null;
}

/**
 * What went in to ferment, the most sugar first. All honeys are one. Sugar added once the batch was
 * stabilized, or to sweeten it, didn't ferment, and priming sugar is a bottling matter: both are left
 * out. So is an ingredient still to go in.
 */
export function usedToFerment(brews: Brew[], events: BatchEvent[], library: LibraryIngredient[]): Used[] {
  const used = new Map<string, Used & { sugar: number }>();
  const add = (line: Pick<IngredientLine, 'name' | 'amount' | 'quantity' | 'unit' | 'ingredientId'>) => {
    const item = itemOf(line, library);
    const sugar = sugarIn(item?.name ?? line.name, item?.category);
    const { quantity, unit } = splitAmount(line as IngredientLine);
    const n = parseNum(quantity);
    if (!sugar || n == null || !(n > 0)) return;
    const pounds = convert(n, unit, 'lb');
    const gallons = pounds == null ? convert(n, unit, 'gal') : null;
    if (pounds == null && gallons == null) return;
    const honey = item?.category === 'honey' || /\bhoney\b/i.test(line.name);
    const name = honey ? 'Honey' : (item?.name ?? line.name.trim());
    const total = used.get(clean(name)) ?? { name, pounds: 0, gallons: 0, sugar: 0 };
    // Honey is weighed, however it was measured.
    total.pounds += pounds ?? (honey ? gallons! * sugar.lbPerGal : 0);
    total.gallons += honey ? 0 : (gallons ?? 0);
    total.sugar += (pounds ?? gallons! * sugar.lbPerGal) * sugar.ppg;
    used.set(clean(name), total);
  };
  const byBatch = new Map<string, BatchEvent[]>();
  for (const e of events) if (!e.deletedAt) byBatch.set(e.batchId, [...(byBatch.get(e.batchId) ?? []), e]);

  for (const { batch, family } of brews) {
    const theirs = family.flatMap((b) => byBatch.get(b.id) ?? []);
    const timelines = new Map(family.map((b) => [b.id, timelineOf(b, family, theirs).events]));
    const byId = new Map(theirs.map((e) => [e.id, e]));
    const logged = theirs.filter((e) => e.type === 'ingredient');
    const ferments = (e: BatchEvent) => {
      const whole = e.partOf ? byId.get(e.partOf) : undefined;
      if (whole?.type === 'backsweeten') return whole.ferments === true;
      return !stabilizedBefore(timelines.get(e.batchId)!, e.date, e.createdAt);
    };
    // Each line once: a sub-batch's are its share of the ones the batch had.
    const lines = new Map<string, IngredientLine>();
    for (const b of family) for (const l of b.ingredients) if (!lines.has(l.id)) lines.set(l.id, l);
    for (const line of lines.values()) {
      if (line.stage === 'bottling') continue;
      const entries = logged.filter((e) => e.ingredientLineId === line.id);
      // Not logged: it went in if it was for a stage the batch has been through.
      const wentIn = entries.length ? entries.some(ferments) : (line.stage ?? 'primary') === 'primary' || (line.stage === 'secondary' && batch.status !== 'primary' && batch.status !== 'secondary');
      if (wentIn) add(line);
    }
    // Logged without being in the list.
    for (const e of logged) if (!(e.ingredientLineId && lines.has(e.ingredientLineId)) && ferments(e)) add({ name: e.ingredient ?? '', amount: e.amount ?? '', quantity: e.quantity, unit: e.unit, ingredientId: e.ingredientId });
  }
  return [...used.values()].sort((a, b) => b.sugar - a.sugar).map(({ name, pounds, gallons }) => ({ name, pounds, gallons }));
}
