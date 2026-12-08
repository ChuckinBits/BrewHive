// A batch's nutrient schedule (TOSNA): each dose, when it's due, and Log it to put it on the timeline.

import { useState } from 'react';
import { ConfirmSheet, toast } from '../../components/ui.tsx';
import { CollapsibleCard } from '../../components/CollapsibleCard.tsx';
import { batches, useFeature } from '../../db/store.ts';
import type { Batch, BatchEvent, IngredientLine } from '../../db/types.ts';
import { Icon } from '../../icons/Icon.tsx';
import { fmtDateTime, fmtSG, nowLocal, plural } from '../../lib/format.ts';
import { dosesOf, planTotal } from '../../lib/nutrients.ts';
import { Link } from '../../lib/router.tsx';

const NEED_LABEL = { low: 'low', medium: 'medium', high: 'high' } as const;

export function NutrientCard({ batch, timeline, onLog }: { batch: Batch; timeline: BatchEvent[]; onLog: (line: IngredientLine) => void }) {
  const [removing, setRemoving] = useState(false);
  const plan = batch.nutrientPlan;
  const on = useFeature('nutrients');
  if (!plan || !on) return null;
  const doses = dosesOf(batch, timeline, nowLocal());
  if (doses.length === 0) return null;
  const done = doses.every((d) => d.state === 'logged');
  const due = doses.filter((d) => d.state === 'due').length;
  const closed = batch.status === 'bottled' || batch.status === 'archived';
  const next = doses.find((d) => d.state !== 'logged');

  const remove = async () => {
    // The doses not logged yet go with it; logged ones stay, as they're on the timeline.
    const logged = new Set(doses.filter((d) => d.logged).map((d) => d.line.id));
    const planned = new Set([...plan.lineIds, ...(plan.goFermLineId ? [plan.goFermLineId] : [])]);
    await batches.save({ ...batch, nutrientPlan: null, ingredients: batch.ingredients.filter((l) => !planned.has(l.id) || logged.has(l.id)) });
    toast('Nutrient schedule removed');
    setRemoving(false);
  };

  return (
    <CollapsibleCard
      id="nutrient-schedule"
      title="Nutrient schedule"
      className="nutrient-card"
      badge={due > 0 && !closed ? <span className="due-badge">{due === 1 ? 'Dose due' : `${due} doses due`}</span> : undefined}
      summary={done ? 'All in' : next ? `Next: ${next.index < 0 ? next.line.name : `Dose ${next.index + 1}`}, ${fmtDateTime(next.dueAt)}` : undefined}
    >
      <p className="muted">
        TOSNA · {planTotal(batch).toFixed(1)} g {doses.find((d) => d.index >= 0)?.line.name ?? 'Fermaid O'} · {NEED_LABEL[plan.need]} nitrogen
        {done && ' · all in'}
      </p>
      <ol className="dose-list">
        {doses.map((d) => (
          <li key={d.line.id} className={`dose dose-${d.state}`}>
            <span className="dose-mark" aria-hidden="true">
              <Icon name={d.state === 'logged' ? 'check' : d.state === 'due' ? 'info' : 'flask'} size={18} />
            </span>
            <span className="dose-text">
              <strong>{d.index < 0 ? `${d.line.name}: ${d.line.amount}` : `Dose ${d.index + 1}: ${d.line.amount}`}</strong>
              <span>
                {d.state === 'logged'
                  ? `Added ${fmtDateTime(d.logged!.date)}`
                  : d.atGravity != null && d.breakReading
                    ? `Due: ${fmtSG(d.breakReading.value)} reached the 1/3 sugar break`
                    : d.atGravity != null
                      ? `At ${fmtSG(d.atGravity)} or below, or ${fmtDateTime(d.dueAt)}`
                      : d.index < 0
                        ? `${d.state === 'due' ? 'Due at pitching' : 'At pitching'}, ${fmtDateTime(d.dueAt)}`
                        : `${d.state === 'due' ? 'Due ' : ''}${fmtDateTime(d.dueAt)}`}
              </span>
            </span>
            {d.state !== 'logged' && !closed && (
              <button type="button" className={d.state === 'due' ? 'btn btn-small btn-primary' : 'btn btn-small'} onClick={() => onLog(d.line)}>
                Log it
              </button>
            )}
          </li>
        ))}
      </ol>
      {!closed && (
        <div className="button-row">
          <Link to={`/calculators?batch=${batch.id}&show=nutrients`} className="btn btn-small">
            Change
          </Link>
          <button type="button" className="btn btn-small btn-quiet" onClick={() => setRemoving(true)}>
            Remove
          </button>
        </div>
      )}
      {removing && (
        <ConfirmSheet
          title="Remove the nutrient schedule?"
          message={`The ${plural(doses.filter((d) => !d.logged).length, 'dose')} not logged yet come out of the ingredients. Doses already on the timeline stay.`}
          confirmLabel="Remove"
          onClose={() => setRemoving(false)}
          onConfirm={remove}
        />
      )}
    </CollapsibleCard>
  );
}
