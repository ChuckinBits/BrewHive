// An ingredient added more than once in a stage, such as staggered nutrients: shown as one row with
// the total, and said in one line when shared. Only how it reads: each addition stays a line of its own.

import type { BatchEvent, IngredientLine, IngredientStage } from '../db/types.ts';
import { convert } from './cost.ts';
import { parseNum } from './format.ts';
import { groupByStage, joinAmount, splitAmount } from './stages.ts';

/** What grouping reads of a line, so a shared recipe's ingredients group too. */
export type Groupable = Pick<IngredientLine, 'name' | 'amount' | 'quantity' | 'unit'>;

export interface LineGroup<T extends Groupable> {
  /** Stays the same while additions are logged or edited, to remember which are open. */
  key: string;
  name: string;
  /** One line, or each addition: the logged ones by date, then the rest in their order. */
  lines: T[];
  /** The total, such as "3.6 g". Empty for a single line, which shows its own amount. */
  total: string;
}

interface Measured {
  n: number;
  unit: string;
}

/** A line's amount as a number and unit, or null when it can't be added up. */
function measured(line: Groupable): Measured | null {
  const { quantity, unit } = splitAmount(line as IngredientLine);
  const n = parseNum(quantity);
  return n != null && n > 0 && convert(1, unit, unit) != null ? { n, unit } : null;
}

/** Two places, or three digits for small amounts, so 0.076 g twice is 0.152 g. */
function fmtTotal(n: number, unit: string): string {
  const shown = String(n >= 1 ? Math.round(n * 100) / 100 : Number(n.toPrecision(3)));
  return joinAmount(shown, unit === 'packet' && shown !== '1' ? 'packets' : unit);
}

/** The amounts added up, in the unit of the largest one: 3 lb and 8 oz is 3.5 lb. */
function totalOf(amounts: Measured[]): string {
  const { unit } = amounts.reduce((a, b) => ((convert(b.n, b.unit, a.unit) ?? 0) > a.n ? b : a));
  return fmtTotal(amounts.reduce((sum, a) => sum + (convert(a.n, a.unit, unit) ?? 0), 0), unit);
}

/**
 * Lines of one stage, with the same ingredient's additions together where the first one is. Amounts
 * that don't convert (pounds and cups), or have no number, stay rows of their own.
 */
export function groupRepeats<T extends Groupable & { id?: string }>(lines: T[], added?: Map<string, BatchEvent>): LineGroup<T>[] {
  const groups: { name: string; first: Measured | null; lines: T[]; amounts: Measured[] }[] = [];
  for (const line of lines) {
    const amount = measured(line);
    const name = line.name.trim().toLowerCase();
    const group = amount && name ? groups.find((g) => g.name === name && g.first && convert(1, amount.unit, g.first.unit) != null) : undefined;
    if (group && amount) {
      group.lines.push(line);
      group.amounts.push(amount);
    } else groups.push({ name, first: amount, lines: [line], amounts: amount ? [amount] : [] });
  }
  const seen = new Map<string, number>();
  const dateOf = (line: T) => (line.id && added?.get(line.id)?.date) || '~'; // after any date
  return groups.map((g) => {
    const n = seen.get(g.name) ?? 0;
    seen.set(g.name, n + 1);
    const many = g.lines.length > 1;
    return {
      key: `${g.name}#${n}`,
      name: g.lines[0].name,
      lines: many ? [...g.lines].sort((a, b) => (dateOf(a) < dateOf(b) ? -1 : dateOf(a) > dateOf(b) ? 1 : 0)) : g.lines,
      total: many ? totalOf(g.amounts) : '',
    };
  });
}

/** What's written after a line's amount: "frozen" in "2 lb, frozen". */
export function noteOf(line: Groupable): string {
  if (line.quantity == null || line.unit == null) return '';
  const comma = line.amount.indexOf(', ');
  return comma >= 0 ? line.amount.slice(comma + 2).trim() : '';
}

/**
 * How a group's total went in: "in 4 additions of 0.9 g", or "in 2 additions: 3 lb, then 8 oz". A note
 * they all have ("frozen") is left to the caller; notes that differ go with their amounts.
 */
export function additionsText(lines: Groupable[]): string {
  const sameNote = lines.every((l) => noteOf(l) === noteOf(lines[0]));
  const parts = lines.map((l) => {
    const { quantity, unit } = splitAmount(l as IngredientLine);
    const note = sameNote ? '' : noteOf(l);
    return joinAmount(quantity, unit) + (note ? ` (${note})` : '');
  });
  const head = `in ${lines.length} additions`;
  return parts.every((p) => p === parts[0]) ? `${head} of ${parts[0]}` : `${head}: ${parts.join(', then ')}`;
}

/** The note every addition has, or ''. */
export function commonNote(lines: Groupable[]): string {
  const note = noteOf(lines[0]);
  return lines.every((l) => noteOf(l) === note) ? note : '';
}

/** A group's amount: "3 lb" for one line, or the total and how it goes in: "3.6 g, in 4 additions of 0.9 g". */
export function groupAmount<T extends Groupable>(g: LineGroup<T>): string {
  return g.lines.length === 1 ? g.lines[0].amount.trim() : [g.total, commonNote(g.lines), additionsText(g.lines)].filter(Boolean).join(', ');
}

/** Lines under their ingredient's name (any case), in order: every addition of it, whatever the stage. */
export function linesByName(lines: IngredientLine[]): Map<string, IngredientLine[]> {
  const out = new Map<string, IngredientLine[]>();
  for (const line of lines) {
    const name = line.name.trim().toLowerCase();
    out.set(name, [...(out.get(name) ?? []), line]);
  }
  return out;
}

/** Whether an ingredient goes in the same way on both sides: the same amounts, in the same order and stages. */
export function sameLines(a: IngredientLine[], b: IngredientLine[]): boolean {
  const plain = (lines: IngredientLine[]) => JSON.stringify(groupByStage(lines).map((g) => [g.stage, g.lines.map((l) => l.amount.trim())]));
  return plain(a) === plain(b);
}

/** One ingredient's amounts across the stages, each said by `text`: "3 lb; 6 oz, in secondary". */
export function describeLines(lines: IngredientLine[], text: (amount: string, stage: IngredientStage) => string): string {
  return groupByStage(lines)
    .flatMap((g) => groupRepeats(g.lines).map((r) => text(groupAmount(r), g.stage)))
    .filter(Boolean)
    .join('; ');
}
