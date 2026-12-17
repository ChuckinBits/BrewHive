// Editing what went in with another entry (the honey or sugar of a Sugar added entry): what changes
// on its own Ingredient entry and the batch's ingredient line when the entry is saved again.

import type { BatchEvent, Dose, IngredientLine } from '../db/types.ts';
import { lineFromEntry } from './stages.ts';

/** What an addition's fields hold when the entry is saved: nothing, or an ingredient with an amount. */
export interface AdditionValue {
  name: string;
  amount: string;
  quantity: string;
  unit: string;
  ingredientId?: string;
  dose?: Dose;
}

export type PartEdit =
  /** Nothing was logged and nothing is picked. */
  | { kind: 'none' }
  /** Picked on an entry that had none: logged as a new addition. */
  | { kind: 'add'; value: AdditionValue }
  /** The part, saved again with what's picked now, the entry's date and note; and its line, if it's still on the batch. */
  | { kind: 'update'; entry: BatchEvent; line: IngredientLine | null }
  /** Cleared: the part comes off the timeline, and its line off the batch's ingredients. */
  | { kind: 'remove'; entry: BatchEvent; lineId: string | null };

/** An entry's one addition, if it has exactly one: more than one (older entries) can't be edited here. */
export function singlePart(entry: BatchEvent | null, all: BatchEvent[]): BatchEvent | null {
  if (!entry) return null;
  const parts = all.filter((e) => e.partOf === entry.id && e.type === 'ingredient' && !e.deletedAt);
  return parts.length === 1 ? parts[0] : null;
}

/** What saving an entry does to its addition: the part it had (if any), and what's picked now (null when cleared). */
export function editPart(part: BatchEvent | null, value: AdditionValue | null, lines: IngredientLine[], opts: { date: string; note: string }): PartEdit {
  const line = part?.ingredientLineId ? (lines.find((l) => l.id === part.ingredientLineId) ?? null) : null;
  if (!value) return part ? { kind: 'remove', entry: part, lineId: line?.id ?? null } : { kind: 'none' };
  if (!part) return { kind: 'add', value };
  const fields = { ingredient: value.name, amount: value.amount, quantity: value.quantity, unit: value.unit, ingredientId: value.ingredientId, dose: value.dose };
  const entry: BatchEvent = { ...part, ...fields, date: opts.date, note: opts.note };
  return { kind: 'update', entry, line: line ? lineFromEntry(line, fields) : null };
}
