// Logging one of a batch's ingredients on the timeline from the Ingredients card.

import { useState } from 'react';
import { type Batch, type BatchEvent, type IngredientLine } from '../../db/types.ts';
import { Field, Sheet, toast } from '../../components/ui.tsx';
import { entryFromLine, ingredientStageLabel, splitAmount } from '../../lib/stages.ts';
import { parentOf, splitDateProblem } from '../../lib/split.ts';
import { loggedMatches, matchEntry, type LoggedMatch } from '../../lib/additions.ts';
import { fmtDateShort, nowLocal, parseNum, today } from '../../lib/format.ts';
import { batches, currencyOf, events, useFeature, useQuery, useSettings } from '../../db/store.ts';
import { costOf, fmtMoney } from '../../lib/cost.ts';
import { fmtAmount, needFor } from '../../lib/stock.ts';
import { useStock } from '../../lib/useStock.ts';
import { Icon } from '../../icons/Icon.tsx';

/**
 * When a tapped ingredient went in, to start the Log sheet at: primary ingredients (nutrients too)
 * at the batch start date, at the time of day it is now; everything else now.
 */
function logDateFor(line: IngredientLine, batch: Batch): string {
  const now = nowLocal();
  // Before a split is the shared history, logged on the batch that was split.
  if (batch.parentId || (line.stage ?? 'primary') !== 'primary' || !batch.startDate || batch.startDate >= today()) return now;
  return `${batch.startDate}T${now.slice(11, 16)}`;
}

/** Logs one of a batch's ingredients on the timeline, asking when it went in. */
export function LogIngredientSheet({ batch, line, when, onClose, onLogged }: { batch: Batch; line: IngredientLine; /** When to start at, such as now for a nutrient dose. */ when?: string; onClose: () => void; onLogged?: (saved: Partial<BatchEvent>, before: null) => void }) {
  const [date, setDate] = useState(() => when ?? logDateFor(line, batch));
  const [error, setError] = useState('');
  const allBatches = useQuery(() => batches.list());
  const currency = currencyOf(useSettings());
  // What it costs, from stock or its own price, and whether there's enough on hand.
  const stockView = useStock();
  const costsOn = useFeature('costs');
  const { quantity, unit } = splitAmount(line);
  const amount = parseNum(quantity);
  const ledger = line.notFromStock ? undefined : stockView?.ledgerForLine(line);
  const price = stockView?.stockCost(line) ?? line.cost ?? null;
  const cost = price && amount != null ? costOf(amount, unit, price) : null;
  const need = ledger && amount != null && amount > 0 ? needFor(ledger, amount, unit) : null;
  // Already on the timeline, perhaps, and not matched to this line: it can be ticked off with that entry.
  const entries = useQuery(() => events.list());
  const matches = loggedMatches(line, batch.ingredients, (entries ?? []).filter((e) => e.batchId === batch.id)).slice(0, 3);
  const matchTo = async (m: LoggedMatch) => {
    const change = matchEntry(line, m, batch.ingredients);
    for (const e of change.events) await events.save(e);
    await batches.save({ ...batch, ingredients: change.lines });
    toast(`${line.name} ticked off`);
    onClose();
  };
  const save = async () => {
    if (!date) return setError('Enter when it went in.');
    const misplaced = splitDateProblem(batch, allBatches ? parentOf(batch, allBatches) : undefined, date);
    if (misplaced) return setError(misplaced);
    const entry = { batchId: batch.id, type: 'ingredient' as const, date, value: null, note: '', ...entryFromLine(line), ingredientLineId: line.id };
    await events.save(entry);
    toast(`${line.name} logged on the timeline`);
    onClose();
    onLogged?.(entry, null);
  };
  return (
    <Sheet title={`Log ${line.name}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p>
          {line.amount ? `${line.amount} of ${line.name}` : line.name}, from {ingredientStageLabel(line.stage ?? 'primary')} ingredients.
          {costsOn && cost != null && ` About ${fmtMoney(cost, currency)}.`}
        </p>
        {ledger && need && (need.kind === 'short' || need.kind === 'out') && (
          <p className="stock-warning" role="status">
            <Icon name="info" size={16} />
            <span>
              {need.kind === 'out' ? `You have no ${line.name} on hand.` : `You have ${fmtAmount(ledger.onHand, ledger.unit)} on hand, ${fmtAmount(need.short, ledger.unit)} short.`} Stock stops at 0
              until you add a purchase.
            </span>
          </p>
        )}
        {matches.length > 0 && (
          <section className="already-logged" aria-label="Already on the timeline?">
            <strong>Already on the timeline?</strong>
            {matches.map((m) => (
              <div key={m.entry.id}>
                <div className="already-logged-row">
                  <span>
                    {[m.entry.amount, fmtDateShort(m.entry.date)].filter(Boolean).join(', ')}
                    {m.entry.note && <span className="field-hint">{m.entry.note}</span>}
                  </span>
                  <button type="button" className="btn btn-small" onClick={() => void matchTo(m)}>
                    Use this one
                  </button>
                </div>
                {m.extra && (
                  <p className="field-hint">
                    The extra {m.extra.amount} line in {ingredientStageLabel(m.extra.stage ?? 'primary')} comes off the list.
                  </p>
                )}
              </div>
            ))}
            <p className="field-hint">Ticks this ingredient off with that entry, instead of adding another.</p>
          </section>
        )}
        <Field label="When" hint={!when && !batch.parentId && (line.stage ?? 'primary') === 'primary' ? 'Starts at the batch start date.' : undefined}>
          <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          Add to timeline
        </button>
      </form>
    </Sheet>
  );
}
