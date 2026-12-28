// Fruit or juice going into a batch under way: what it does to the ABV, as a sum that adds up, and the
// part of an ingredient entry that works it out.

import { useState, type ReactNode } from 'react';
import type { Batch, BatchEvent, FruitEffect, LibraryIngredient } from '../db/types.ts';
import { useFeature } from '../db/store.ts';
import { batchAbv, stabilizedBefore } from '../lib/batch.ts';
import { L_PER_GAL } from '../lib/calc.ts';
import { fmtPercent, parseNum } from '../lib/format.ts';
import { abvWithFruit, fruitAdds, fruitEffect, ingredientFor, sugarOf } from '../lib/fruit.ts';

/** ABV now, less what its juice thins, plus the alcohol its sugar makes. Rounded so the lines add up as shown. */
export function FruitSum({ before, fruit, note }: { before: number; fruit: FruitEffect; note: ReactNode }) {
  const one = (n: number) => Math.round(n * 10) / 10;
  const now = one(before);
  const after = one(abvWithFruit(before, fruit));
  const sugar = fruit.ferments ? one(fruit.sugar * 131.25) : 0;
  const thinned = one(now + sugar - after);
  return (
    <div className="fruit-sum" aria-live="polite">
      <dl>
        <dt>ABV now</dt>
        <dd>{fmtPercent(now)}</dd>
        <dt>Thinned by its juice</dt>
        <dd>−{fmtPercent(thinned)}</dd>
        <dt>{fruit.ferments ? 'Alcohol from its sugar' : 'Its sugar only sweetens'}</dt>
        <dd>+{fmtPercent(sugar)}</dd>
        <dt className="fruit-after">ABV after</dt>
        <dd className="fruit-after">about {fmtPercent(after)}</dd>
      </dl>
      <p className="field-hint">{note}</p>
    </div>
  );
}

const ESTIMATE = 'An estimate. If you measure the gravity after mixing in the fruit and it has gone up, BrewHive uses your reading instead.';

interface FruitEntry {
  batch: Batch;
  /** The batch's whole timeline, from before a split too. */
  timeline: BatchEvent[];
  library: LibraryIngredient[];
  line: { name: string; quantity: string; unit: string; ingredientId?: string };
  /** When it went in, yyyy-mm-ddThh:mm. */
  date: string;
  existing?: BatchEvent | null;
}

/**
 * Fruit or juice logged once the batch is under way. Fruit in at the start is part of the OG, so there's
 * nothing to work out for it. Gives the fields to show, and what to save on the entry.
 */
export function useFruitEntry({ batch, timeline, library, line, date, existing }: FruitEntry): { fields: ReactNode; fruit: FruitEffect | undefined } {
  const on = useFeature('calculators');
  const [picked, setPicked] = useState<boolean | null>(existing?.fruit ? existing.fruit.ferments : null);
  // An entry from before this was worked out isn't counted unless you say so: its ABV stays as it was.
  const [counted, setCounted] = useState(!existing || !!existing.fruit);
  const earlier = timeline.filter((e) => e.id !== existing?.id && !e.deletedAt && e.date <= date);
  const item = ingredientFor(line, library);
  const sugar = item ? sugarOf(item) : null;
  const adds = sugar ? fruitAdds(parseNum(line.quantity) ?? 0, line.unit, sugar) : null;
  const underWay = batch.status !== 'planned' && (date.slice(0, 10) > batch.startDate || earlier.some((e) => e.type === 'gravity' && !e.og && e.value != null));
  const ferments = picked ?? !stabilizedBefore(earlier, date);
  // The amount it was worked out for hasn't changed: neither has what it did, whatever the volume is now.
  const kept = existing?.fruit && existing.ingredient === line.name.trim() && (existing.quantity ?? '') === line.quantity && (existing.unit ?? '') === line.unit ? { ...existing.fruit, ferments } : null;
  const fruit = kept ?? (adds && batch.volumeL ? fruitEffect(batch.volumeL / L_PER_GAL, adds, ferments) : null);
  // Switched off, or nothing to go by: an entry that has it keeps it.
  if (!on) return { fields: null, fruit: kept ?? undefined };
  if (!fruit || !underWay) return { fields: null, fruit: undefined };
  const before = batchAbv(batch, earlier);
  return {
    fruit: counted ? fruit : undefined,
    fields: (
      <>
        {existing && (
          <label className="check-field">
            <input name="fruit-counts" type="checkbox" checked={counted} onChange={(e) => setCounted(e.target.checked)} />
            Count this fruit in the ABV
          </label>
        )}
        {counted && (
          <>
            <label className="check-field">
              <input name="fruit-ferments" type="checkbox" checked={ferments} onChange={(e) => setPicked(e.target.checked)} />
              Its sugar will ferment
            </label>
            {before != null ? (
              <FruitSum before={before} fruit={fruit} note={ESTIMATE} />
            ) : (
              <p className="field-hint">
                {ferments ? `Its sugar adds about ${fmtPercent(fruit.sugar * 131.25)} ABV, and its` : 'Its'} juice thins the batch by about {Math.round((1 - fruit.dilution) * 100)}%. Both count once there's a gravity reading.
              </p>
            )}
          </>
        )}
      </>
    ),
  };
}
