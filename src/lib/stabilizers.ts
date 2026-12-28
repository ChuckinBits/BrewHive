// Chemical stabilizers and their usual doses, to start a Stabilized entry's amounts from. They're
// only a starting point: the amount logged is whatever is typed, and batches vary.

import { fmtAmount } from './stock.ts';
import { CAMPDEN_GRAMS } from './wine.ts';

export type Stabilizer = 'campden' | 'kmeta' | 'sorbate';

/** Which stabilizer an ingredient is, by its name. */
export function stabilizerOf(name: string): Stabilizer | null {
  const n = name.toLowerCase();
  if (/campden/.test(n)) return 'campden';
  if (/metabisulfite|k-?meta\b|kmeta/.test(n)) return 'kmeta';
  if (/sorbate/.test(n)) return 'sorbate';
  return null;
}

/**
 * Doses per US gallon, in each unit they're measured in: K-meta by weight, about
 * 0.33 g (50 ppm of SO2, ¼ tsp for 5 gallons, too little to measure in teaspoons for one); the same in Campden tablets; ½ tsp sorbate.
 */
const PER_GALLON: Record<Stabilizer, Record<string, number>> = {
  campden: { '': 0.33 / CAMPDEN_GRAMS },
  kmeta: { g: 0.33, tsp: 0.05 },
  sorbate: { tsp: 0.5 },
};

/** The unit each is usually measured in. */
export const USUAL_UNIT: Record<Stabilizer, string> = { campden: '', kmeta: 'g', sorbate: 'tsp' };

const round = (n: number, to: number) => Math.round(n / to) * to;

/** The usual dose for a batch of this many gallons, in its usual unit or this one: whole tablets, grams to 0.1, teaspoons to 0.01. */
export function usualDose(kind: Stabilizer, gallons: number, unit: string = USUAL_UNIT[kind]): { quantity: number; unit: string } {
  const per = PER_GALLON[kind][unit] ?? PER_GALLON[kind][USUAL_UNIT[kind]];
  const u = PER_GALLON[kind][unit] != null ? unit : USUAL_UNIT[kind];
  const raw = per * Math.max(0, gallons);
  const step = u === 'g' ? 0.1 : 0.01;
  const quantity = u === '' ? Math.max(1, Math.round(raw)) : Math.max(step, Number(round(raw, step).toFixed(2)));
  return { quantity, unit: u };
}

/** The usual dose as a starting amount in this unit: empty when it isn't one it's measured in. */
export function usualQuantity(kind: Stabilizer, gallons: number | null, unit: string): string {
  if (gallons == null || !(gallons > 0) || PER_GALLON[kind][unit] == null) return '';
  return String(usualDose(kind, gallons, unit).quantity);
}

/** "Usual for 3 gal: 3 tablets" or "Usual for 1 gal: 0.3 g", in the unit picked when it's one it's measured in. */
export function usualHint(kind: Stabilizer, gallons: number | null, volume: string, unit?: string): string {
  if (gallons == null || !(gallons > 0)) return kind === 'campden' ? 'Usually 1 tablet for a gallon, 4 for 5 gallons.' : kind === 'kmeta' ? 'Usually about 0.3 g a gallon (¼ tsp for 5 gallons).' : 'Usually ½ tsp a gallon.';
  const dose = usualDose(kind, gallons, unit);
  const amount = dose.unit === '' ? `${dose.quantity} ${dose.quantity === 1 ? 'tablet' : 'tablets'}` : fmtAmount(dose.quantity, dose.unit);
  return `Usual for ${volume}: ${amount}.`;
}
