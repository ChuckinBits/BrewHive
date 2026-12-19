// Scaling a batch's ingredients to a new volume: amounts by weight or volume in proportion, counted
// ones (tablets, packets) rounded up to whole ones, doses in mg/L kept as they are with their totals
// worked out again, and yeast kept as it is (a packet covers a range of batch sizes).

import type { IngredientLine, LibraryIngredient } from '../db/types.ts';
import { doseAmount, doseTotal } from './dose.ts';
import { joinAmount, splitAmount } from './stages.ts';
import { parseNum } from './format.ts';

const COUNTED = new Set(['', 'packet']);
const YEAST = /\byeast\b|lalvin|red star|mangrove|safale|safbrew|wyeast|white labs|\bec-?1118\b|\b71b\b|\bd-?47\b|\bk1-?v1116\b/i;

/** Whether a line is yeast, by its ingredient's category or its name. */
export function isYeast(line: Pick<IngredientLine, 'name' | 'ingredientId'>, library: Pick<LibraryIngredient, 'id' | 'name' | 'category'>[]): boolean {
  const item = library.find((i) => i.id === line.ingredientId) ?? library.find((i) => i.name.trim().toLowerCase() === line.name.trim().toLowerCase());
  if (item) return item.category === 'yeast';
  return YEAST.test(line.name);
}

const trim = (n: number) => String(Math.round(n * 100) / 100);

/**
 * A line scaled by this factor, for a batch of this volume. `exact` is its amount before rounding, from
 * an earlier scaling, so scaling again doesn't drift; the result's `exact` is the new one, or null when
 * the line isn't scaled (no number, or a dose).
 */
export function scaleForVolume(line: IngredientLine, factor: number, volumeL: number, exact?: number): { line: IngredientLine; exact: number | null } {
  if (line.dose) {
    const total = doseTotal(line.dose.quantity, volumeL);
    return { line: { ...line, quantity: total, unit: 'g', amount: doseAmount(line.dose, total) }, exact: null };
  }
  const { quantity, unit } = splitAmount(line);
  const n = exact ?? parseNum(quantity);
  if (n == null) return { line, exact: null };
  const next = n * factor;
  const q = COUNTED.has(unit) ? String(Math.max(1, Math.ceil(next - 1e-9))) : trim(next);
  // A note after the amount ("1 gal, topped up") stays with it.
  const was = joinAmount(quantity, unit);
  const note = was && line.amount.startsWith(was) ? line.amount.slice(was.length) : '';
  return { line: { ...line, quantity: q, unit, amount: joinAmount(q, unit) + note }, exact: next };
}

/** "×3", "×0.5", "×1.33". */
export function fmtFactor(factor: number): string {
  return `×${trim(factor)}`;
}
