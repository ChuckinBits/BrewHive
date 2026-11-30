// Bottling a batch in one or more bottle sizes.

import { fmtBottle, newId, parseNum } from './format.ts';
import { fmtBottleSize } from './packaging.ts';

export type BottleUnit = 'ml' | 'floz' | 'cup' | 'pint' | 'quart' | 'l' | 'other';

/** The size a unit starts at when picked. */
export const UNIT_START_SIZE: Record<BottleUnit, string> = { ml: '750', floz: '12', cup: '1', pint: '1', quart: '1', l: '1', other: '' };

/** Milliliters per unit. Cup, pint and quart are US measures. "Other" is entered in mL. */
export const BOTTLE_UNITS: { id: BottleUnit; label: string; ml: number }[] = [
  { id: 'ml', label: 'mL', ml: 1 },
  { id: 'floz', label: 'Fluid ounce', ml: 29.5735 },
  { id: 'cup', label: 'Cup (237 mL)', ml: 236.588 },
  { id: 'pint', label: 'Pint (473 mL)', ml: 473.176 },
  { id: 'quart', label: 'Quart (946 mL)', ml: 946.353 },
  { id: 'l', label: 'Liter', ml: 1000 },
  { id: 'other', label: 'Other', ml: 1 },
];

export interface BottleLine {
  id: string;
  count: string;
  size: string;
  unit: BottleUnit;
  /** For "Other": what the container is, such as Growler. */
  container: string;
  /** Once the person types a count, changing the size no longer recalculates it. */
  countTyped: boolean;
}

/** One bottle's volume in mL, or null if the size isn't a usable number. */
export function lineBottleMl(line: Pick<BottleLine, 'size' | 'unit'>): number | null {
  const size = parseNum(line.size);
  if (size == null || size <= 0) return null;
  const unit = BOTTLE_UNITS.find((u) => u.id === line.unit) ?? BOTTLE_UNITS[0];
  return size * unit.ml;
}

/** How many bottles of this size the volume fills, rounded down. Without a volume, 5. */
export function suggestCount(volumeMl: number | null, bottleMl: number | null): number {
  if (volumeMl == null || volumeMl <= 0 || bottleMl == null) return 5;
  return Math.max(1, Math.floor(volumeMl / bottleMl + 1e-9));
}

export function totalMl(lines: BottleLine[]): number {
  return lines.reduce((sum, line) => sum + (parseNum(line.count) ?? 0) * (lineBottleMl(line) ?? 0), 0);
}

export function newLine(volumeMl: number | null, others: BottleLine[] = []): BottleLine {
  const left = volumeMl == null ? null : volumeMl - totalMl(others);
  const line: BottleLine = { id: newId(), count: '', size: '750', unit: 'ml', container: '', countTyped: false };
  return { ...line, count: String(suggestCount(left, lineBottleMl(line))) };
}

/** A line's bottle as people read it: "750 mL", "12 fl oz", "Growler (1.89 L)". */
/**
 * A size line for bottles already in the cellar, to edit a bottling: in mL, or in fluid ounces when
 * that's what the size is (12 oz), or Other with its container.
 */
export function lineFromCellar(entry: { id: string; bottleSizeMl: number; notes: string }, filled: number): BottleLine {
  const ml = entry.bottleSizeMl;
  const oz = ml / 29.5735;
  const round = (n: number) => String(Math.round(n * 100) / 100);
  if (entry.notes.trim()) return { id: entry.id, count: String(filled), size: round(ml), unit: 'other', container: entry.notes.trim(), countTyped: true };
  if (Math.abs(oz - Math.round(oz)) < 0.05 && ![375, 500, 750, 1000, 1500].includes(Math.round(ml)))
    return { id: entry.id, count: String(filled), size: String(Math.round(oz)), unit: 'floz', container: '', countTyped: true };
  return { id: entry.id, count: String(filled), size: round(ml), unit: 'ml', container: '', countTyped: true };
}

/**
 * The cellar entries a Bottled entry filled: the ones it names, or for one saved before it named them,
 * the batch's entries made within two minutes of it.
 */
export function bottlingCellarEntries<T extends { id: string; batchId: string | null; createdAt: string; deletedAt?: string | null }>(
  entry: { batchId: string; cellarEntryIds?: string[]; createdAt: string; updatedAt: string },
  cellar: T[],
): T[] {
  const live = cellar.filter((c) => !c.deletedAt);
  if (entry.cellarEntryIds) return entry.cellarEntryIds.map((id) => live.find((c) => c.id === id)).filter((c): c is T => !!c);
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < 120_000;
  return live.filter((c) => c.batchId === entry.batchId && (near(c.createdAt, entry.createdAt) || near(c.createdAt, entry.updatedAt)));
}

export function lineSizeLabel(line: BottleLine): string {
  const ml = lineBottleMl(line) ?? 0;
  const size = parseNum(line.size) ?? 0;
  const n = String(Number(size.toFixed(2)));
  switch (line.unit) {
    case 'ml':
    case 'l':
      return fmtBottle(ml);
    case 'floz':
      return `${n} fl oz`;
    case 'cup':
      return size === 1 ? '1 cup' : `${n} cups`;
    case 'pint':
      return size === 1 ? '1 pint' : `${n} pints`;
    case 'quart':
      return size === 1 ? '1 quart' : `${n} quarts`;
    case 'other':
      return `${line.container.trim() || 'Container'} (${fmtBottle(ml)})`;
  }
}

/** The "Bottled" timeline note: "2 × 750 mL, 3 × 500 mL". */
export function bottlingNote(lines: BottleLine[]): string {
  return lines.map((line) => `${parseNum(line.count)} × ${lineSizeLabel(line)}`).join(', ');
}

/** The first problem with the lines, or null when they can be saved. */
export function bottlingError(lines: BottleLine[]): string | null {
  for (const line of lines) {
    const count = parseNum(line.count);
    if (count === 0 && lines.length > 1) return 'A size has 0 bottles. Enter how many, or remove that size.';
    if (count == null || count < 1 || !Number.isInteger(count)) return 'Enter how many bottles you filled.';
    if (lineBottleMl(line) == null) return 'Enter the bottle size.';
    if (line.unit === 'other' && !line.container.trim()) return 'Name the container, such as Growler.';
  }
  return null;
}

/** What bottles of a size not tracked yet are called when added: the container, or "500 ml bottles". */
export function newBottleName(line: Pick<BottleLine, 'unit' | 'container'>, ml: number): string {
  return line.unit === 'other' && line.container.trim() ? line.container.trim() : `${fmtBottleSize(ml)} bottles`;
}

/** The first size's count, when auto-filling: what the volume holds after the other sizes. */
export function autoFill(lines: BottleLine[], volumeMl: number | null): BottleLine[] {
  const [first, ...rest] = lines;
  const ml = first ? lineBottleMl(first) : null;
  if (!first || ml == null || volumeMl == null) return lines;
  const count = Math.max(0, Math.floor((volumeMl - totalMl(rest)) / ml + 1e-9));
  return [{ ...first, count: String(count) }, ...rest];
}
