// Due on the Batches tab, kept out of the way: a bell in the top bar with a count of what's due.
// Tapping it drops down what's due now (Done and all), what's coming up, Add reminder, and All
// reminders for the full Reminders page. Tapping outside it, the bell again, or Escape closes it.

import { useEffect, useState } from 'react';
import { DueList } from './DueList.tsx';
import type { Reminder } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import type { DueItem } from '../lib/reminders.ts';
import type { BatchAction } from '../lib/pendingAction.ts';
import { Link } from '../lib/router.tsx';

/** The bell beside the view toggle, with how many are due: opens and closes the drop-down. */
export function DueBell({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`icon-btn due-bell${open ? ' due-bell-open' : ''}`}
      aria-label={count ? `Reminders, ${count} due` : 'Reminders'}
      aria-expanded={open}
      aria-controls="due-drop"
      onClick={onToggle}
    >
      <Icon name="bell" />
      {count > 0 && (
        <span className="due-bell-count" aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  );
}

/** What the bell drops down, just under the top bar and over the page. */
export function DueDrop({
  due,
  comingUp,
  onAct,
  onEdit,
  onAdd,
  onClose,
}: {
  due: DueItem[];
  comingUp: DueItem[];
  onAct: (item: DueItem, action: BatchAction) => void;
  onEdit: (r: Reminder) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  // With nothing due, what's coming up is all there is to show, so it starts open.
  const [showComing, setShowComing] = useState(due.length === 0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="due-drop-anchor">
      <div className="due-drop-backdrop" aria-hidden="true" onClick={onClose} />
      <section id="due-drop" className="due-drop" aria-label="Reminders">
        <p className="due-drop-title">
          <Icon name="bell" size={18} />
          {due.length ? <strong>{due.length} due now</strong> : <span>Nothing due right now</span>}
        </p>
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
        <div className="button-row">
          <button type="button" className="btn btn-small" onClick={onAdd}>
            <Icon name="plus" size={18} />
            Add reminder
          </button>
          <Link to="/reminders" className="btn btn-small btn-quiet">
            All reminders
          </Link>
        </div>
      </section>
    </div>
  );
}
