// Doses by concentration (mg/L): what they come to for a batch's volume, and back.

import type { Dose, IngredientLine } from '../db/types.ts';
import { parseNum } from './format.ts';

const sig = (n: number, digits: number) => String(Number(n.toPrecision(digits)));

/** The grams a dose comes to in this many liters ("0.076"), or '' without a dose or a volume. */
export function doseTotal(dose: string, volumeL: number | null | undefined): string {
  const mgL = parseNum(dose);
  if (mgL == null || !(mgL > 0) || volumeL == null || !(volumeL > 0)) return '';
  return sig((mgL * volumeL) / 1000, 2);
}

/** The dose in mg/L that this many grams comes to in this many liters, or '' when it can't be worked out. */
export function doseFromTotal(grams: string, volumeL: number | null | undefined): string {
  const g = parseNum(grams);
  if (g == null || !(g > 0) || volumeL == null || !(volumeL > 0)) return '';
  return sig((g * 1000) / volumeL, 3);
}

/** "20 mg/L (0.076 g)", or "20 mg/L" until it has a total. */
export function doseAmount(dose: Dose, total: string): string {
  const base = `${dose.quantity.trim()} ${dose.unit}`;
  return total.trim() ? `${base} (${total.trim()} g)` : base;
}

/** A dosed line with no total yet, filled in for this volume; any other line as it is. */
export function withDoseTotal<T extends Pick<IngredientLine, 'dose' | 'quantity' | 'unit' | 'amount'>>(line: T, volumeL: number | null | undefined): T {
  if (!line.dose || (line.quantity ?? '').trim()) return line;
  const total = doseTotal(line.dose.quantity, volumeL);
  if (!total) return line;
  return { ...line, quantity: total, unit: 'g', amount: doseAmount(line.dose, total) };
}
