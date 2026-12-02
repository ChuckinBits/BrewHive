// Due, at the top of the Batches tab: what's due now across batches (reminders and nutrient doses),
// with what's coming up this week folded underneath. Only there when something is.

import { useState } from 'react';
import { DueList } from './DueList.tsx';
import type { Reminder } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import type { DueItem } from '../lib/reminders.ts';
import type { BatchAction } from '../lib/pendingAction.ts';
import { Link } from '../lib/router.tsx';

export function DueSection({ due, comingUp, onAct, onEdit, onAdd }: { due: DueItem[]; comingUp: DueItem[]; onAct: (item: DueItem, action: BatchAction) => void; onEdit: (r: Reminder) => void; onAdd: () => void }) {
  const [showComing, setShowComing] = useState(due.length === 0);
  if (due.length === 0 && comingUp.length === 0) return null;
  return (
    <section className="card due-card" aria-labelledby="due-title">
      <div className="card-head">
        <h2 id="due-title">{due.length > 0 ? `Due now · ${due.length}` : 'Nothing due now'}</h2>
        <div className="button-row">
          <button type="button" className="btn btn-small btn-quiet" aria-label="Add a reminder" onClick={onAdd}>
            <Icon name="plus" size={18} />
          </button>
          <Link to="/reminders" className="btn btn-small btn-quiet">
            All
          </Link>
        </div>
      </div>
      {due.length > 0 && <DueList items={due} showBatch label="Due now" onAct={onAct} onEdit={onEdit} />}
      {comingUp.length > 0 && (
        <>
          <button type="button" className="due-coming-toggle" aria-expanded={showComing} onClick={() => setShowComing(!showComing)}>
            Coming up · {comingUp.length}
            <span className={`due-chevron${showComing ? ' open' : ''}`} aria-hidden="true">
              <Icon name="chevron" size={16} />
            </span>
          </button>
          {showComing && <DueList items={comingUp} showBatch label="Coming up" onAct={onAct} onEdit={onEdit} />}
        </>
      )}
    </section>
  );
}
