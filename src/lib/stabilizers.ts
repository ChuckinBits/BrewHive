// Chemical stabilizers and their usual doses, to start a Stabilized entry's amounts from. They're
// only a starting point: the amount logged is whatever is typed, and batches vary.

import { fmtAmount } from './stock.ts';

export type Stabilizer = 'campden' | 'kmeta' | 'sorbate';

/** Which stabilizer an ingredient is, by its name. */
export function stabilizerOf(name: string): Stabilizer | null {
  const n = name.toLowerCase();
  if (/campden/.test(n)) return 'campden';
  if (/metabisulfite|k-?meta\b|kmeta/.test(n)) return 'kmeta';
  if (/sorbate/.test(n)) return 'sorbate';
  return null;
}

/** Doses per US gallon: 1 Campden tablet, ¼ tsp K-meta per 5 gallons, ½ tsp sorbate. */
const PER_GALLON: Record<Stabilizer, { quantity: number; unit: string }> = {
  campden: { quantity: 1, unit: '' },
  kmeta: { quantity: 0.05, unit: 'tsp' },
  sorbate: { quantity: 0.5, unit: 'tsp' },
};

const round = (n: number, to: number) => Math.round(n / to) * to;

/** The usual dose for a batch of this many gallons: whole tablets, teaspoons to the nearest 1/100. */
export function usualDose(kind: Stabilizer, gallons: number): { quantity: number; unit: string } {
  const per = PER_GALLON[kind];
  const raw = per.quantity * Math.max(0, gallons);
  const quantity = per.unit === '' ? Math.max(1, Math.round(raw)) : Math.max(0.01, Number(round(raw, 0.01).toFixed(2)));
  return { quantity, unit: per.unit };
}

/** The usual dose as a starting amount in this unit: empty when the unit isn't the usual one (such as grams). */
export function usualQuantity(kind: Stabilizer, gallons: number | null, unit: string): string {
  if (gallons == null || !(gallons > 0)) return '';
  const dose = usualDose(kind, gallons);
  return dose.unit === unit ? String(dose.quantity) : '';
}

/** "Usual for 3 gal: 3 tablets" or "Usual for 5 gal: 0.25 tsp". */
export function usualHint(kind: Stabilizer, gallons: number | null, volume: string): string {
  if (gallons == null || !(gallons > 0)) return kind === 'campden' ? 'Usually 1 tablet a gallon.' : kind === 'kmeta' ? 'Usually ¼ tsp for 5 gallons.' : 'Usually ½ tsp a gallon.';
  const dose = usualDose(kind, gallons);
  const amount = dose.unit === '' ? `${dose.quantity} ${dose.quantity === 1 ? 'tablet' : 'tablets'}` : fmtAmount(dose.quantity, dose.unit);
  return `Usual for ${volume}: ${amount}.`;
}
