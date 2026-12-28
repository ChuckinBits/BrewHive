// Sugar in fruit and juice, and what they do to a must's gravity and a batch's ABV. Whole fruit goes by
// its weight: only part of it is sugar, and seeds, skins and fiber add nothing. Juice goes by its °Brix.
// Pure functions in US units (pounds, gallons), like sugar.ts; screens convert.

import type { FruitEffect, IngredientLine, LibraryIngredient } from '../db/types.ts';
import { brixToSg } from './calc.ts';
import { convert } from './cost.ts';
import { fermentableOf, poundsOf } from './sugar.ts';

/** Points a pound of sugar gives a gallon, the gallons it takes up dissolved, and what a gallon of water weighs. */
const SUGAR_PPG = 46;
const SUGAR_GAL_PER_LB = 0.075;
const WATER_LB_PER_GAL = 8.345;

/** The sugar in a fruit or juice: % of a fruit's weight, or a juice's °Brix. */
export interface FruitSugar {
  kind: 'fruit' | 'juice';
  sugar: number;
  /** % of a fruit's weight that is water. */
  water?: number;
}

/**
 * Sugar and water, in % of the fruit's weight, from the USDA's food data (SR Legacy). It has no sugar for
 * elderberries, crab apples or wine grapes, so those are estimates. The first match wins, so the more
 * particular names come first (tart cherries before cherries, pineapple before apple).
 */
const FRUITS: [RegExp, number, number][] = [
  [/raisin|sultana|currants?, dried|dried currant/, 65.2, 16.5],
  [/\bdates?\b/, 63.4, 21],
  [/crab ?apple/, 13, 78.7],
  [/pineapple/, 9.9, 85.7],
  [/\bapples?\b/, 10.4, 85.1],
  [/apricot/, 9.2, 86.5],
  [/banana/, 12.2, 75],
  [/black ?berr/, 4.9, 87.9],
  [/boysenberr/, 6.9, 85.9],
  [/blue ?berr/, 10, 83.9],
  [/(tart|sour|montmorency|morello).*cherr|cherr.*(tart|sour|montmorency|morello)/, 8.5, 85.9],
  [/cherr/, 12.8, 82.1],
  [/cranberr/, 4.3, 86.8],
  [/red ?currant|white ?currant/, 7.4, 84],
  [/elderberr/, 7, 79.8],
  [/\bfigs?\b/, 16.3, 79.1],
  [/wine grape/, 20, 76],
  [/\bgrapes?\b/, 15.5, 80.4],
  [/guava/, 8.9, 80.8],
  [/kiwi/, 9, 83.1],
  [/l[iy]t?chi|lychee/, 15.2, 81.8],
  [/mango/, 13.7, 83.2],
  [/watermelon/, 6.2, 91.5],
  [/cantaloupe|honeydew|\bmelons?\b/, 7.9, 90],
  [/mulberr/, 8.1, 87.8],
  [/nectarine/, 7.9, 87.6],
  [/\boranges?\b/, 9.4, 86.6],
  [/papaya/, 7.8, 88.1],
  [/passion ?fruit/, 11.2, 73],
  [/peach/, 8.4, 88.7],
  [/\bpears?\b/, 9.8, 83.7],
  [/persimmon/, 12.5, 80.3],
  [/\bplums?\b/, 9.9, 87],
  [/pomegranate/, 13.7, 77.9],
  [/raspberr/, 4.4, 85.6],
  [/strawberr/, 4.9, 90.7],
  [/tangerine|mandarin|clementine/, 10.6, 85.2],
];

/** °Brix of 100% juice, from the FDA's labeling rule (21 CFR 101.30). */
const JUICES: [RegExp, number][] = [
  [/pineapple/, 12.8],
  [/crab ?apple/, 15.4],
  [/apple|cider/, 11.5],
  [/apricot/, 11.7],
  [/black ?berr/, 10],
  [/blue ?berr/, 10],
  [/(tart|sour).*cherr|cherr.*(tart|sour)/, 14],
  [/cherr/, 20],
  [/cranberr/, 7.5],
  [/black ?currant/, 11],
  [/elderberr/, 11],
  [/grapefruit/, 10],
  [/grape/, 16],
  [/mango/, 13],
  [/orange/, 11.8],
  [/peach/, 10.5],
  [/\bpear|perry/, 12],
  [/plum/, 14.3],
  [/pomegranate/, 16],
  [/raspberr/, 9.2],
  [/strawberr/, 8],
];

/** What dries or concentrates a fruit, or takes only its flavor: its fresh sugar doesn't apply. */
const NOT_FRESH = /dried|dehydrated|powder|concentrate|extract|zest|peel|flavou?r|wood|leaves|syrup|jam\b/;

/** The usual sugar for a fruit or juice by its name, or null when it isn't known (a concentrate, say). */
export function usualSugar(name: string, category: string): FruitSugar | null {
  const n = name.toLowerCase();
  if (category === 'fruit') {
    const found = FRUITS.find(([match]) => match.test(n));
    // Raisins and dates are dried to begin with.
    if (!found || (NOT_FRESH.test(n) && found[2] > 50)) return null;
    return { kind: 'fruit', sugar: found[1], water: found[2] };
  }
  if (category === 'juice' && !NOT_FRESH.test(n)) {
    const found = JUICES.find(([match]) => match.test(n));
    return found ? { kind: 'juice', sugar: found[1] } : null;
  }
  return null;
}

/** An ingredient's sugar: yours when you've set it, otherwise the usual for its name. Null when it isn't fruit or juice, or isn't known. */
export function sugarOf(item: Pick<LibraryIngredient, 'name' | 'category' | 'sugar'>): FruitSugar | null {
  const usual = usualSugar(item.name, item.category);
  if (item.sugar == null) return usual;
  if (item.category === 'juice') return { kind: 'juice', sugar: item.sugar };
  // A fruit's own sugar: the rest is water, but for about 6% of fiber, pits and skins.
  if (item.category === 'fruit') return { kind: 'fruit', sugar: item.sugar, water: Math.min(usual?.water ?? 100, Math.max(0, 94 - item.sugar)) };
  return null;
}

/** "4.4% sugar" for fruit, "11.5 °Brix" for juice. */
export const sugarLabel = (s: FruitSugar): string => (s.kind === 'fruit' ? `${s.sugar}% sugar` : `${s.sugar} °Brix`);

/**
 * What an amount brings: its sugar, in points × gallons, and the gallons it adds. Fruit is weighed;
 * juice goes by volume or weight. Null when the amount can't be used, such as fruit by the cup or each.
 */
export function fruitAdds(quantity: number, unit: string, s: FruitSugar): { points: number; gallons: number } | null {
  if (!(quantity > 0)) return null;
  const pounds = convert(quantity, unit, 'lb');
  if (s.kind === 'fruit') {
    if (pounds == null) return null;
    const sugar = (pounds * s.sugar) / 100;
    return { points: sugar * SUGAR_PPG, gallons: (pounds * (s.water ?? 85)) / 100 / WATER_LB_PER_GAL + sugar * SUGAR_GAL_PER_LB };
  }
  const sg = brixToSg(s.sugar);
  const gallons = convert(quantity, unit, 'gal') ?? (pounds == null ? null : pounds / (WATER_LB_PER_GAL * sg));
  return gallons == null ? null : { points: gallons * (sg - 1) * 1000, gallons };
}

/** What fruit or juice does to a batch of this many gallons: how far it thins it, and the gravity its sugar adds. */
export function fruitEffect(gallons: number, adds: { points: number; gallons: number }, ferments: boolean): FruitEffect | null {
  if (!(gallons > 0)) return null;
  const after = gallons + adds.gallons;
  return { sugar: adds.points / after / 1000, dilution: gallons / after, ferments };
}

/** The batch's ABV once fruit is in: the alcohol there was, thinned, and what its sugar makes if it ferments. */
export function abvWithFruit(before: number, fruit: FruitEffect): number {
  return before * fruit.dilution + (fruit.ferments ? fruit.sugar * 131.25 : 0);
}

/**
 * That as a sum to show, to one decimal. Each line is the step between two rounded ABVs, so the lines
 * add up as shown, and the juice thins it by the same amount whether or not the sugar ferments.
 */
export function fruitSum(before: number, fruit: FruitEffect): { now: number; thinned: number; sugar: number; after: number } {
  const one = (n: number) => Math.round(n * 10) / 10;
  const now = one(before);
  const still = one(abvWithFruit(before, { ...fruit, ferments: false }));
  const after = one(abvWithFruit(before, fruit));
  return { now, thinned: one(now - still), sugar: one(after - still), after };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The library ingredient a line or entry names: by its link, or by name. */
export function ingredientFor(line: { name: string; ingredientId?: string }, library: LibraryIngredient[]): LibraryIngredient | undefined {
  return library.find((i) => i.id === line.ingredientId) ?? library.find((i) => same(i.name, line.name));
}

export interface EstimatedOg {
  og: number;
  /** What it counts, and what has sugar but no amount or figure to count. */
  from: string[];
  missing: string[];
}

/**
 * The OG a must should start near, from its Primary ingredients' sugar and the batch's whole volume.
 * Null without a volume, or with nothing to count.
 */
export function estimatedOg(lines: IngredientLine[], gallons: number | null, library: LibraryIngredient[]): EstimatedOg | null {
  if (gallons == null || !(gallons > 0)) return null;
  let points = 0;
  const from: string[] = [];
  const missing: string[] = [];
  for (const line of lines) {
    if ((line.stage ?? 'primary') !== 'primary' || !line.name.trim()) continue;
    const item = ingredientFor(line, library);
    const category = item?.category ?? '';
    const quantity = Number((line.quantity ?? '').replace(',', '.'));
    const honey = fermentableOf({ name: line.name, category });
    const fruit = item ? sugarOf(item) : null;
    let adds: number | null = null;
    if (honey) {
      const pounds = poundsOf(quantity, line.unit ?? '', honey);
      adds = pounds == null ? null : pounds * honey.ppg;
    } else if (fruit) {
      adds = fruitAdds(quantity, line.unit ?? '', fruit)?.points ?? null;
    } else if (!['fruit', 'juice', 'grain'].includes(category)) {
      continue;
    }
    const list = adds == null ? missing : from;
    if (adds != null) points += adds;
    if (!list.includes(line.name.trim())) list.push(line.name.trim());
  }
  return from.length ? { og: 1 + points / gallons / 1000, from, missing } : null;
}

/** A yeast's alcohol tolerance in % ABV: yours when you've set it, otherwise what its notes say ("Up to about 14% ABV"). */
export function toleranceOf(item: Pick<LibraryIngredient, 'category' | 'notes' | 'tolerance'>): number | null {
  if (item.category !== 'yeast') return null;
  if (item.tolerance != null) return item.tolerance;
  const said = /up to about (\d+(?:\.\d+)?)% ABV/i.exec(item.notes);
  return said ? Number(said[1]) : null;
}

export interface YeastLimit {
  name: string;
  /** % ABV it usually stops around. */
  tolerance: number;
}

/** The yeast that sets how strong a batch can get: of those with a known tolerance, the strongest. */
export function yeastLimit(lines: { name: string; ingredientId?: string }[], library: LibraryIngredient[]): YeastLimit | null {
  let best: YeastLimit | null = null;
  for (const line of lines) {
    const item = ingredientFor(line, library);
    const tolerance = item ? toleranceOf(item) : null;
    if (item && tolerance != null && (!best || tolerance > best.tolerance)) best = { name: item.name, tolerance };
  }
  return best;
}

/** Where a yeast stops for want of tolerance rather than sugar: the gravity it leaves. At or below 1.000 the sugar runs out first. */
export function yeastStopsAt(og: number, limit: YeastLimit): number {
  return og - limit.tolerance / 131.25;
}
