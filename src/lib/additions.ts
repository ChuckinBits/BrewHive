// Editing what went in with another entry (the honey or sugar of a Sugar added entry): what changes
// on their own Ingredient entries and the batch's ingredient lines when the entry is saved again.

import type { BatchEvent, Dose, IngredientLine } from '../db/types.ts';
import { lineFromEntry } from './stages.ts';

/** What an addition's fields hold when the entry is saved: an ingredient with an amount. */
export interface AdditionValue {
  name: string;
  amount: string;
  quantity: string;
  unit: string;
  ingredientId?: string;
  dose?: Dose;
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
  update: { entry: BatchEvent; line: IngredientLine | null }[];
  /** Parts removed or cleared: off the timeline, and their lines off the batch's ingredients. */
  remove: { entry: BatchEvent; lineId: string | null }[];
}

/** The ingredients logged as part of an entry, oldest first. */
export function partsOf(entry: BatchEvent | null, all: BatchEvent[]): BatchEvent[] {
  if (!entry) return [];
  return all.filter((e) => e.partOf === entry.id && e.type === 'ingredient' && !e.deletedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** What saving an entry does to its additions: the parts it had, and the lines as they stand now. */
export function editParts(parts: BatchEvent[], lines: AdditionLine[], batchLines: IngredientLine[], opts: { date: string; note: string }): PartsEdit {
  const out: PartsEdit = { add: [], update: [], remove: [] };
  const lineOf = (part: BatchEvent) => (part.ingredientLineId ? (batchLines.find((l) => l.id === part.ingredientLineId) ?? null) : null);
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
    out.update.push({ entry: { ...part, ...fields, date: opts.date, note: opts.note }, line: line ? lineFromEntry(line, fields) : null });
  }
  for (const part of parts) if (!kept.has(part.id)) out.remove.push({ entry: part, lineId: lineOf(part)?.id ?? null });
  return out;
}
