// Editing what went in with another entry (the honey or sugar of a Sugar added entry): what changes
// on their own Ingredient entries and the batch's ingredient lines when the entry is saved again. And
// matching an addition on the timeline to the ingredient on the batch's list it was.

import type { BatchEvent, Dose, IngredientLine, IngredientStage } from '../db/types.ts';
import { convert } from './cost.ts';
import { newId, parseNum } from './format.ts';
import { looseName } from './importing.ts';
import { addedLines, joinAmount, lineFromEntry, splitAmount } from './stages.ts';

/** What an addition's fields hold when the entry is saved: an ingredient with an amount. */
export interface AdditionValue {
  name: string;
  amount: string;
  quantity: string;
  unit: string;
  ingredientId?: string;
  dose?: Dose;
  /** The batch's ingredient it ticks off, when it was on the list, waiting. */
  ticks?: string;
}

/** One addition line as saved: the part it started from (editing), and what it holds now (null when left empty). */
export interface AdditionLine {
  partId?: string;
  value: AdditionValue | null;
}

export interface PartsEdit {
  /** Picked on new lines: logged as new additions. */
  add: AdditionValue[];
  /** Parts saved again with what's picked now, the entry's date and note; and each one's line, if it's still on the batch. */
  update: { entry: BatchEvent; line: IngredientLine | null; /** A line of its own, when it can't stay in one it shared. */ own?: IngredientLine }[];
  /** Parts removed or cleared: off the timeline, and their lines off the batch's ingredients. */
  remove: { entry: BatchEvent; lineId: string | null; /** A line it shared: stays, less this part. */ line?: IngredientLine }[];
}

/** The ingredients logged as part of an entry, oldest first. */
export function partsOf(entry: BatchEvent | null, all: BatchEvent[]): BatchEvent[] {
  if (!entry) return [];
  return all.filter((e) => e.partOf === entry.id && e.type === 'ingredient' && !e.deletedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

type Logged = Pick<BatchEvent, 'ingredient' | 'amount' | 'quantity' | 'unit' | 'ingredientId' | 'dose'>;
interface Named {
  name: string;
  ingredientId?: string;
}

const ingredientOf = (e: Logged): Named => ({ name: e.ingredient ?? '', ingredientId: e.ingredientId });
const sameIngredient = (a: Named, b: Named) => (!!a.ingredientId && a.ingredientId === b.ingredientId) || (looseName(a.name) !== '' && looseName(a.name) === looseName(b.name));

/** An amount as a number and unit, or null without a number. */
function amountOf(x: Pick<IngredientLine, 'amount' | 'quantity' | 'unit'>): { n: number; unit: string } | null {
  const { quantity, unit } = splitAmount(x as IngredientLine);
  const n = parseNum(quantity);
  return n != null && n > 0 ? { n, unit } : null;
}

function sameAmount(a: Pick<IngredientLine, 'amount' | 'quantity' | 'unit'>, b: Pick<IngredientLine, 'amount' | 'quantity' | 'unit'>): boolean {
  const x = amountOf(a);
  const y = amountOf(b);
  if (!x || !y) return false;
  const inUnit = x.unit === y.unit ? x.n : convert(x.n, x.unit, y.unit);
  return inUnit != null && Math.abs(inUnit - y.n) <= y.n * 0.001;
}

const asAmount = (e: Logged) => ({ amount: e.amount ?? '', quantity: e.quantity, unit: e.unit });

/** Whether a line also holds other additions: an import adds repeat additions up into one line. */
export function isSharedLine(lineId: string | undefined, entryId: string, all: BatchEvent[]): boolean {
  return !!lineId && all.some((e) => e.type === 'ingredient' && !e.deletedAt && e.id !== entryId && e.ingredientLineId === lineId);
}

/** A shared line with one addition's amount changed (to null: taken out). Null when that can't be worked out. */
export function adjustSharedLine(line: IngredientLine, before: Logged, after: Logged | null): IngredientLine | null {
  const total = amountOf(line);
  const was = amountOf(asAmount(before));
  const now = after ? amountOf(asAmount(after)) : null;
  if (!total || !was || (after && !now)) return null;
  const inTotal = (a: { n: number; unit: string }) => (a.unit === total.unit ? a.n : convert(a.n, a.unit, total.unit));
  const out = inTotal(was);
  const back = now ? inTotal(now) : 0;
  if (out == null || back == null) return null;
  const n = Math.round((total.n - out + back) * 1000) / 1000;
  if (!(n > 0)) return null;
  return { ...line, quantity: String(n), unit: total.unit, amount: joinAmount(String(n), total.unit) };
}

/**
 * An entry's line after the entry is edited. A line of its own takes the entry's values. One it shares
 * changes only by what the entry did; an entry that's now something else gets a line of its own.
 */
export function editLine(line: IngredientLine, before: Logged, after: Logged, shared: boolean): { line: IngredientLine; own?: IngredientLine } {
  if (!shared) return { line: lineFromEntry(line, after) };
  const same = sameIngredient(ingredientOf(before), ingredientOf(after));
  if (same && (before.quantity ?? '') === (after.quantity ?? '') && (before.unit ?? '') === (after.unit ?? '')) return { line };
  const adjusted = same ? adjustSharedLine(line, before, after) : null;
  if (adjusted) return { line: adjusted };
  const without = adjustSharedLine(line, before, null);
  // The total can't be worked out: the same ingredient leaves it as it is.
  if (same && !without) return { line };
  return { line: without ?? line, own: { ...lineFromEntry(line, after), id: newId() } };
}

/** The batch's ingredients not on the timeline yet, the likeliest for this addition first: the same ingredient and amount, then the same ingredient. */
export function waitingLines(lines: IngredientLine[], timeline: BatchEvent[], entry: Logged, stage?: IngredientStage): { line: IngredientLine; same: boolean; exact: boolean }[] {
  const added = addedLines(timeline);
  const score = (m: { line: IngredientLine; same: boolean; exact: boolean }) => (m.exact ? 4 : 0) + (m.same ? 2 : 0) + ((m.line.stage ?? 'primary') === stage ? 1 : 0);
  return lines
    .filter((l) => !added.has(l.id))
    .map((line) => {
      const same = sameIngredient(line, ingredientOf(entry));
      return { line, same, exact: same && sameAmount(line, asAmount(entry)) };
    })
    .sort((a, b) => score(b) - score(a));
}

export interface LoggedMatch {
  entry: BatchEvent;
  /** The entry's own line on the list, a repeat of this one: comes off when they're matched. */
  extra: IngredientLine | null;
  /** The Sugar added entry that still points to this line, from before it kept its ingredient. */
  stale: BatchEvent | null;
}

/**
 * Entries that may already have logged a line that isn't ticked off: the same ingredient, not matched to
 * any line; or matched to a second line with the same amount, in another stage or made when an entry
 * became Sugar added. Equal doses in one stage (staggered nutrients) are separate additions, so they're left out.
 */
export function loggedMatches(line: IngredientLine, lines: IngredientLine[], events: BatchEvent[]): LoggedMatch[] {
  const live = events.filter((e) => !e.deletedAt);
  const out: LoggedMatch[] = [];
  for (const entry of live) {
    if (entry.type !== 'ingredient' || !sameIngredient(line, ingredientOf(entry))) continue;
    const extra = lines.find((l) => l.id === entry.ingredientLineId) ?? null;
    if (extra?.id === line.id) continue;
    const stale = live.find((e) => e.id === entry.partOf && e.type !== 'ingredient' && e.ingredientLineId === line.id) ?? null;
    if (extra) {
      if (!sameAmount(line, extra) || isSharedLine(extra.id, entry.id, live)) continue;
      if (!stale && (extra.stage ?? 'primary') === (line.stage ?? 'primary')) continue;
    }
    out.push({ entry, extra, stale });
  }
  return out.sort((a, b) => Number(!!b.stale) - Number(!!a.stale) || b.entry.date.localeCompare(a.entry.date));
}

/** A line as it stands once an entry ticks it off: what went in, when the entry says how much. */
export function lineTickedBy(line: IngredientLine, entry: Logged): IngredientLine {
  return amountOf(asAmount(entry)) || entry.dose ? lineFromEntry(line, entry) : line;
}

/** Matching an entry to a line: the records to save. The repeated line comes off; an import stays out of your stock. */
export function matchEntry(line: IngredientLine, match: LoggedMatch, lines: IngredientLine[]): { events: BatchEvent[]; lines: IngredientLine[] } {
  const { entry, extra, stale } = match;
  const events: BatchEvent[] = [{ ...entry, ingredientLineId: line.id, ...(stale?.notFromStock ? { notFromStock: true } : {}) }];
  if (stale) events.push({ ...stale, ingredientLineId: undefined, notFromStock: undefined });
  return { events, lines: lines.filter((l) => l.id !== extra?.id).map((l) => (l.id === line.id ? lineTickedBy(l, entry) : l)) };
}

/** What saving an entry does to its additions: the parts it had, and the lines as they stand now. */
export function editParts(parts: BatchEvent[], lines: AdditionLine[], batchLines: IngredientLine[], opts: { date: string; note: string }, all: BatchEvent[] = parts): PartsEdit {
  const out: PartsEdit = { add: [], update: [], remove: [] };
  const lineOf = (part: BatchEvent) => (part.ingredientLineId ? (batchLines.find((l) => l.id === part.ingredientLineId) ?? null) : null);
  const others = (part: BatchEvent) => all.filter((e) => e.id !== part.partOf);
  const kept = new Set<string>();
  for (const l of lines) {
    const part = l.partId ? parts.find((p) => p.id === l.partId) : undefined;
    if (!part) {
      if (l.value) out.add.push(l.value);
      continue;
    }
    if (!l.value) continue; // cleared: removed below with the lines that were taken off
    kept.add(part.id);
    const v = l.value;
    const fields = { ingredient: v.name, amount: v.amount, quantity: v.quantity, unit: v.unit, ingredientId: v.ingredientId, dose: v.dose };
    const line = lineOf(part);
    // The part of an entry that became Sugar added is that entry still, until it's saved.
    const edited = line ? editLine(line, part, fields, isSharedLine(line.id, part.id, others(part))) : null;
    out.update.push({
      entry: { ...part, ...fields, date: opts.date, note: opts.note, ...(edited?.own ? { ingredientLineId: edited.own.id } : {}) },
      line: edited?.line ?? null,
      ...(edited?.own ? { own: edited.own } : {}),
    });
  }
  for (const part of parts) if (!kept.has(part.id)) out.remove.push(removePart(part, lineOf(part), others(part)));
  return out;
}

/** Taking a part off: its line goes with it, unless other additions share the line. */
export function removePart(part: BatchEvent, line: IngredientLine | null, all: BatchEvent[]): PartsEdit['remove'][number] {
  if (line && isSharedLine(line.id, part.id, all)) return { entry: part, lineId: null, line: adjustSharedLine(line, part, null) ?? line };
  return { entry: part, lineId: line?.id ?? null };
}
