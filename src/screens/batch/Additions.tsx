// What went in along with another entry: the stabilizers of a Stabilized entry, the honey or sugar
// of a Backsweetened or Step feeding one. Each is a full ingredient line, picked from your library
// with any amount, and logged as its own Ingredient entry (part of the other), so it comes out of
// stock and counts in the batch's costs, as any ingredient does.

import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { batches, events, ingredients } from '../../db/store.ts';
import type { Batch, Dose, IngredientLine, IngredientStage } from '../../db/types.ts';
import { useIngredientFields, type IngredientValue, type QuickGroup } from '../../components/StagedIngredients.tsx';
import { lineTickedBy } from '../../lib/additions.ts';
import { currentCost } from '../../components/CostCard.tsx';
import { Icon } from '../../icons/Icon.tsx';
import { newId, parseNum } from '../../lib/format.ts';

/** Where an addition's fields start. */
export interface AdditionStart {
  name: string;
  quantity: string;
  unit: string;
  ingredientId?: string;
  /** A usual one not in your library: saved to it under this category when logged. */
  newCategory?: string;
  /** Dosed by concentration (quantity and unit are then its total). */
  dose?: Dose;
}

/** An addition as it stands, read when the entry is saved. */
export interface AdditionHandle {
  name: string;
  quantity: string;
  unit: string;
  /** Dosed by concentration: quantity is then the total, empty without a volume. */
  dose?: Dose;
  commit: () => Promise<IngredientValue>;
}

interface Props {
  start: AdditionStart | null;
  defaultUnit: string;
  label?: string;
  placeholder?: string;
  /** A hint under it, from what's picked, such as the usual dose. */
  hint?: (name: string, unit: string) => string | null;
  /** A short list to pick from first, with "Other ingredient…" for the rest. */
  quick?: QuickGroup[];
  /** The batch's volume, to offer a dose in mg/L. */
  volumeL?: number | null;
  volumeLabel?: string;
  /** Called on every render with the addition as it stands. */
  onChange: (handle: AdditionHandle) => void;
  onRemove?: () => void;
}

export function AdditionField({ start, defaultUnit, label, placeholder, hint, quick, volumeL, volumeLabel, onChange, onRemove }: Props) {
  // An addition that starts empty still passes a start, so it doesn't take the focus from the entry's own fields.
  const f = useIngredientFields(
    start ? { name: start.name, amount: '', quantity: start.quantity, unit: start.unit, ingredientId: start.ingredientId, newCategory: start.newCategory, dose: start.dose } : { name: '', amount: '', quantity: '', unit: defaultUnit },
    defaultUnit,
    true,
    { label, placeholder, quick, volumeL, volumeLabel },
  );
  useEffect(() => {
    onChange({ name: f.name, quantity: f.quantity, unit: f.unit, dose: f.dose, commit: f.commit });
  });
  const note = hint?.(f.name, f.unit);
  return (
    <div className="addition">
      {f.fields}
      {note && <p className="field-hint addition-hint">{note}</p>}
      {f.stockWarning}
      {onRemove && (
        <button type="button" className="btn btn-quiet btn-small addition-remove" onClick={onRemove}>
          <Icon name="close" size={16} />
          Remove {f.name.trim() || 'this'}
        </button>
      )}
      {/* The New ingredient (or Edit ingredient) sheet has its own form, so it goes outside the entry's form:
          nested in it, its Save did nothing. Its submit stops here, so it doesn't save the entry too. */}
      {f.sheet && createPortal(<div onSubmit={(e) => e.stopPropagation()}>{f.sheet}</div>, document.body)}
    </div>
  );
}

/** A note under the additions, as a sentence. */
export function AdditionsNote({ children }: { children: ReactNode }) {
  return <p className="field-hint">{children}</p>;
}

/** An addition's problem, if it can't be logged: no name, or no amount. */
export function additionError(a: AdditionHandle): string | null {
  if (!a.name.trim()) return 'Pick or type what you added, or remove the empty line.';
  // A dose counts as an amount: its total waits for the batch's volume.
  const n = parseNum(a.dose ? a.dose.quantity : a.quantity);
  if (n == null || !(n > 0)) return `Enter how much ${a.name.trim()} you added, such as 1.`;
  return null;
}

/**
 * Logs additions with an entry: each goes on the batch's ingredient list in this stage, and on the
 * timeline as an Ingredient entry that's part of the entry. One that was on the list, waiting (ticks),
 * is ticked off instead of listed again. Returns the batch as saved.
 */
export async function logAdditions(batch: Batch, values: (IngredientValue & { ticks?: string })[], opts: { date: string; stage: IngredientStage; partOf: string; note: string }): Promise<Batch> {
  if (values.length === 0) return batch;
  const library = await ingredients.list();
  const lines: IngredientLine[] = values.map((v) => {
    const waiting = v.ticks ? batch.ingredients.find((l) => l.id === v.ticks) : undefined;
    if (waiting) {
      const line = lineTickedBy(waiting, { ...v, ingredient: v.name });
      return { ...line, cost: line.cost ?? currentCost(line, library) };
    }
    const line: IngredientLine = { id: newId(), name: v.name, amount: v.amount, quantity: v.quantity, unit: v.unit, ingredientId: v.ingredientId, stage: opts.stage, ...(v.dose ? { dose: v.dose } : {}) };
    line.cost = currentCost(line, library);
    return line;
  });
  const listed = new Set(batch.ingredients.map((l) => l.id));
  const kept = batch.ingredients.map((l) => lines.find((x) => x.id === l.id) ?? l);
  const saved = await batches.save({ ...batch, ingredients: [...kept, ...lines.filter((l) => !listed.has(l.id))] });
  for (const [i, v] of values.entries()) {
    const entry = {
      batchId: batch.id,
      type: 'ingredient' as const,
      date: opts.date,
      value: null,
      note: opts.note,
      ingredient: v.name,
      amount: v.amount,
      quantity: v.quantity,
      unit: v.unit,
      ingredientId: v.ingredientId,
      ingredientLineId: lines[i].id,
      partOf: opts.partOf,
      ...(v.dose ? { dose: v.dose } : {}),
    };
    await events.save(entry);
  }
  return saved;
}
