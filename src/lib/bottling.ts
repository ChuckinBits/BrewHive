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

/**
 * When a bottling goes on the timeline: now if it was bottled today, or on the day it was bottled, after
 * what else is on that day, so a racking or reading from the same day still comes before it.
 */
export function bottlingMoment(day: string, now: string, others: { date: string; deletedAt?: string | null }[]): string {
  if (!day || day === now.slice(0, 10)) return now;
  return others
    .filter((e) => !e.deletedAt && e.date.slice(0, 10) === day)
    .map((e) => e.date.slice(0, 16))
    .reduce((latest, date) => (date > latest ? date : latest), `${day}T${now.slice(11, 16)}`);
}

/**
 * What was logged along with a bottling, from its sheet: the carbonation and the final reading. They're at
 * the bottling's minute and were saved with it, so they move when its day does.
 */
export function loggedWithBottling<T extends { id: string; type: string; date: string; createdAt: string; deletedAt?: string | null }>(entry: T, timeline: T[]): T[] {
  return timeline.filter(
    (e) =>
      e.id !== entry.id &&
      !e.deletedAt &&
      ['carbonate', 'gravity', 'estimate'].includes(e.type) &&
      e.date === entry.date &&
      Math.abs(Date.parse(e.createdAt) - Date.parse(entry.createdAt)) < 120_000,
  );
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

/**
 * Auto-calculate: the counts that fill the batch, never past its volume. The size just edited (the
 * anchor) keeps its count; the others change, and only their counts, never their sizes:
 *   1. as close to the volume as they get without going over;
 *   2. of those, changing the counts as little as possible.
 * `over` when the anchor alone is more than the batch holds: then nothing else changes.
 */
export function autoCalc(lines: BottleLine[], volumeMl: number, anchorId: string | null, slack = 0): { lines: BottleLine[]; leftover: number; over: boolean } {
  const ml = lines.map((l) => lineBottleMl(l));
  const counts = lines.map((l) => Math.max(0, Math.floor(parseNum(l.count) ?? 0)));
  const free = lines.map((l, i) => l.id !== anchorId && ml[i] != null).map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
  const fixed = lines.reduce((sum, l, i) => (free.includes(i) ? sum : sum + (ml[i] ?? 0) * (parseNum(l.count) ?? 0)), 0);
  const spare = volumeMl - fixed;
  if (spare < -0.5) return { lines, leftover: spare, over: true };
  // A hair over is rounding (4 quarts in 1 gal): the batch is full, and the other sizes get 0, not -1.
  const room = Math.max(0, spare);
  // Whole mL, as when counts are worked out below: a tip shows it.
  if (free.length === 0) return { lines, leftover: Math.round(room), over: false };

  // Every count for the free sizes but the last; the last takes all that's left of what fits.
  // With slack, leftovers that close count as a tie, so the least change among them wins.
  const found: { counts: number[]; leftover: number; change: number }[] = [];
  let tries = 0;
  const pick = (k: number, left: number, chosen: number[]) => {
    const i = free[k];
    const size = ml[i]!;
    if (k === free.length - 1) {
      const c = Math.floor(left / size + 1e-9);
      const all = [...chosen, c];
      const leftover = Math.round(left - c * size);
      const change = all.reduce((sum, n, j) => sum + Math.abs(n - counts[free[j]]), 0);
      found.push({ counts: all, leftover, change });
      return;
    }
    for (let c = Math.floor(left / size + 1e-9); c >= 0 && tries < 300_000; c--, tries++) pick(k + 1, left - c * size, [...chosen, c]);
  };
  pick(0, room, []);
  const least = Math.min(...found.map((f) => f.leftover));
  const result = found.filter((f) => f.leftover <= least + slack).sort((a, b) => a.change - b.change || a.leftover - b.leftover)[0];
  if (!result) return { lines, leftover: room, over: false };
  const next = lines.map((l, i) => {
    const at = free.indexOf(i);
    return at < 0 ? l : { ...l, count: String(result.counts[at]) };
  });
  return { lines: next, leftover: result.leftover, over: false };
}

/** Sizes worth suggesting when none of yours would get closer: the usual wine and beer bottles. */
export const COMMON_BOTTLE_ML = [375, 500, 750, 1000, 355, 473];

/**
 * A tip, when a size not in the bottling would leave clearly less behind (100 mL or more): the size
 * and the counts it would take. Your own bottle sizes come first; the usual ones if none of yours do.
 */
export function betterSize(lines: BottleLine[], volumeMl: number, anchorId: string | null, yours: number[]): { ml: number; lines: BottleLine[]; leftover: number; was: number } | null {
  const now = autoCalc(lines, volumeMl, anchorId);
  if (now.over || now.leftover < 100) return null;
  const used = lines.map((l) => lineBottleMl(l));
  const tryAll = (sizes: number[]) => {
    let found: { ml: number; lines: BottleLine[]; leftover: number; was: number } | null = null;
    for (const size of sizes) {
      if (used.some((u) => u != null && Math.abs(u - size) <= 5)) continue;
      const added: BottleLine = { id: newId(), count: '0', size: String(size), unit: 'other', container: '', countTyped: false };
      // A tip changes what you have as little as it can: within 50 mL of the closest, the least change.
      const r = autoCalc([...lines, added], volumeMl, anchorId, 50);
      if (now.leftover - r.leftover >= 100 && (!found || r.leftover < found.leftover)) found = { ml: size, lines: r.lines, leftover: r.leftover, was: now.leftover };
    }
    return found;
  };
  return tryAll(yours) ?? tryAll(COMMON_BOTTLE_ML);
}
