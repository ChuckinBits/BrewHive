// Wine and cider math: sulfite by pH, acid adjustments, a Fermaid K and DAP schedule, and where a
// batch's malolactic fermentation stands.

import type { BatchEvent, NitrogenNeed } from '../db/types.ts';
import { yanTarget } from './nutrients.ts';

/** How much of potassium metabisulfite's weight is SO2. */
const KMETA_SO2 = 0.576;
/** A Campden tablet, in grams of metabisulfite. */
export const CAMPDEN_GRAMS = 0.44;
/** What goes in before the yeast, in ppm: enough to hold back wild yeast and bacteria. */
export const SO2_BEFORE_YEAST = 50;

/** The molecular SO2 to aim for, in ppm: whites, rosés and ciders have less of their own protection than reds. */
export type Protection = 'red' | 'white';
export const MOLECULAR_SO2: Record<Protection, number> = { red: 0.5, white: 0.8 };

/** The free SO2, in ppm, that gives this much molecular SO2 at a pH: ten times as much for each point up. */
export function freeSo2Needed(ph: number, molecular: number): number {
  return molecular * (1 + 10 ** (ph - 1.81));
}

/** Grams of K-meta that add this many ppm of SO2 to this many liters. */
export function kmetaGrams(ppm: number, liters: number): number {
  return (Math.max(0, ppm) * liters) / (KMETA_SO2 * 1000);
}

/** The same in Campden tablets, whole ones: at least one, unless none is needed. */
export function campdenTablets(grams: number): number {
  return grams > 0 ? Math.max(1, Math.round(grams / CAMPDEN_GRAMS)) : 0;
}

export type Acid = 'tartaric' | 'malic';

/**
 * What takes the titratable acidity (TA, in g/L as tartaric) from one value to another: the acid to add,
 * in grams, or potassium bicarbonate to bring it down.
 */
export function acidChange(from: number, to: number, liters: number, acid: Acid): { add: Acid | 'bicarbonate'; grams: number } {
  const diff = to - from;
  if (diff < 0) return { add: 'bicarbonate', grams: -diff * liters * 0.67 };
  // Malic is a lighter molecule than tartaric for the same acidity: 67.05 g against 75.04.
  return { add: acid, grams: diff * liters * (acid === 'malic' ? 67.05 / 75.04 : 1) };
}

/** Yeast-available nitrogen (YAN), in ppm, from a gram in a liter. */
const YAN_FERMAID_K = 100;
const YAN_DAP = 210;
/** The most Fermaid K, in grams a liter: the limit for commercial wine in the US. DAP makes up the rest. */
const MOST_FERMAID_K = 0.5;

/** The whole of a Fermaid K and DAP schedule, in grams: what the must still needs after the juice's own nitrogen. */
export function fermaidKAndDap(og: number, liters: number, need: NitrogenNeed, juiceYan = 0): { yan: number; fermaidK: number; dap: number } {
  const yan = Math.max(0, yanTarget(og, need) - Math.max(0, juiceYan));
  const k = Math.min(MOST_FERMAID_K, yan / YAN_FERMAID_K);
  return { yan, fermaidK: k * liters, dap: (Math.max(0, yan - k * YAN_FERMAID_K) / YAN_DAP) * liters };
}

/** Where malolactic fermentation stands, by its newest entry: going, finished, or null when there's none. */
export function malolacticOf(timeline: BatchEvent[]): 'started' | 'finished' | null {
  const newest = timeline
    .filter((e) => e.type === 'malolactic' && !e.deletedAt)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0];
  return newest ? (newest.mlf ?? 'started') : null;
}
