// Moving a batch to Aging: asks for the final reading first.

import { useState } from 'react';
import { changeStatus } from '../../db/actions.ts';
import { type Batch, type BatchEvent } from '../../db/types.ts';
import { Sheet, toast } from '../../components/ui.tsx';
import { batchAbv, finalGravity, finalReading } from '../../lib/batch.ts';
import { nowLocal } from '../../lib/format.ts';
import { FinalReadingFields, NO_FINAL_READING, finalReadingError, saveFinalReading, type FinalReading } from '../../components/FinalReading.tsx';

/**
 * Moving from Primary or Secondary to Aging: fermentation is done, so ask for the final reading.
 * After a Stabilized entry it is offered rather than asked for, with a way to keep the stage, and
 * from Primary a way to Secondary: there it can clear or take more additions without fermenting.
 */
export function FinishSheet({ batch, timeline, stabilized = false, onClose, onSecondary }: { batch: Batch; timeline: BatchEvent[]; stabilized?: boolean; onClose: () => void; onSecondary?: () => void }) {
  // A batch that already has its final reading only needs the move.
  const hasFinal = finalReading(timeline) != null;
  const [final, setFinal] = useState<FinalReading>(NO_FINAL_READING);
  const [error, setError] = useState('');
  const toSecondary = stabilized && batch.status === 'primary';
  const save = async (to: 'aging' | 'secondary') => {
    if (!hasFinal) {
      const problem = finalReadingError(final);
      if (problem) return setError(problem);
      await saveFinalReading(batch.id, final, nowLocal());
    }
    await changeStatus(batch, to);
    toast(to === 'aging' ? 'Moved to Aging' : 'Moved to Secondary');
    onClose();
    if (to === 'secondary') onSecondary?.();
  };
  return (
    <Sheet title={toSecondary ? 'Done fermenting' : 'Move to Aging'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save('aging');
        }}
      >
        <p>
          {toSecondary
            ? `Stabilizing stops fermentation, so ${batch.name} is done fermenting. Move it to Aging, or to Secondary if it still needs to clear or take more additions.${hasFinal ? '' : ' Log the final reading too, if you have one.'}`
            : stabilized
            ? `Stabilizing stops fermentation, so ${batch.name} is done fermenting. Move it to Aging${hasFinal ? '?' : ' and log the final reading?'}`
            : 'Moving to Aging means fermentation is done. Log the final reading?'}
        </p>
        {!hasFinal && (
          <FinalReadingFields
            value={final}
            onChange={(next) => {
              setError('');
              setFinal(next);
            }}
            latest={finalGravity(timeline)}
            abvSoFar={batchAbv(batch, timeline)}
          />
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          Move to Aging
        </button>
        {toSecondary && (
          <button type="button" className="btn btn-block" onClick={() => void save('secondary')}>
            Move to Secondary
          </button>
        )}
        {stabilized && (
          <button type="button" className="btn btn-block" onClick={onClose}>
            Keep it in {batch.status === 'primary' ? 'Primary' : 'Secondary'}
          </button>
        )}
      </form>
    </Sheet>
  );
}
