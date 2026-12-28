// Under a batch's nutrient doses in Ingredients: which schedule they're from, and Change or Remove it.

import { useState } from 'react';
import { ConfirmSheet, toast } from '../../components/ui.tsx';
import { batches } from '../../db/store.ts';
import type { Batch } from '../../db/types.ts';
import { plural } from '../../lib/format.ts';
import type { Dose } from '../../lib/nutrients.ts';
import { Link } from '../../lib/router.tsx';

const NEED_LABEL = { low: 'Low', medium: 'Medium', high: 'High' } as const;

export function ScheduleFoot({ batch, doses }: { batch: Batch; doses: Dose[] }) {
  const [removing, setRemoving] = useState(false);
  const plan = batch.nutrientPlan;
  if (!plan) return null;
  const left = doses.filter((d) => !d.logged).length;

  const remove = async () => {
    // The doses not logged yet go with it; logged ones stay, as they're on the timeline.
    const logged = new Set(doses.flatMap((d) => d.parts.flatMap((p) => (p.logged ? [p.line.id] : []))));
    const planned = new Set([...plan.lineIds, ...(plan.dapLineIds ?? []), ...(plan.goFermLineId ? [plan.goFermLineId] : [])]);
    await batches.save({ ...batch, nutrientPlan: null, ingredients: batch.ingredients.filter((l) => !planned.has(l.id) || logged.has(l.id)) });
    toast('Nutrient schedule removed');
    setRemoving(false);
  };

  return (
    <div className="schedule-foot" role="group" aria-label="Nutrient schedule">
      <span>{NEED_LABEL[plan.need]} nitrogen schedule</span>
      <Link to={`/calculators?batch=${batch.id}&show=nutrients`} className="btn btn-quiet btn-small" aria-label="Change the nutrient schedule">
        Change
      </Link>
      <button type="button" className="btn btn-quiet btn-small" aria-label="Remove the nutrient schedule" onClick={() => setRemoving(true)}>
        Remove
      </button>
      {removing && (
        <ConfirmSheet
          title="Remove the nutrient schedule?"
          message={left > 0 ? `The ${plural(left, 'dose')} not logged yet come out of the ingredients. Doses already on the timeline stay.` : 'Every dose is on the timeline already, and stays there.'}
          confirmLabel="Remove"
          onClose={() => setRemoving(false)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}
