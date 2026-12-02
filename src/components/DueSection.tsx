// Due on the Batches tab, kept small: a bell in the top bar that opens Reminders, with a count of
// what's due; and, only when something is due now, one line that expands to the list, Done and all.
// The line starts folded each time Batches opens.

import { useState } from 'react';
import { DueList } from './DueList.tsx';
import type { Reminder } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { reminderTitle, type DueItem } from '../lib/reminders.ts';
import type { BatchAction } from '../lib/pendingAction.ts';
import { Link } from '../lib/router.tsx';

/** The bell beside the view toggle: Reminders, with how many are due. */
export function DueBell({ count }: { count: number }) {
  return (
    <Link to="/reminders" className="icon-btn due-bell" aria-label={count ? `Reminders, ${count} due` : 'Reminders'}>
      <Icon name="bell" />
      {count > 0 && (
        <span className="due-bell-count" aria-hidden="true">
          {count}
        </span>
      )}
    </Link>
  );
}

const titleOf = (item: DueItem) => (item.kind === 'dose' ? (item.dose.index < 0 ? item.dose.line.name : `Dose ${item.dose.index + 1}`) : reminderTitle(item.reminder));

export function DueSection({ due, comingUp, onAct, onEdit, onAdd }: { due: DueItem[]; comingUp: DueItem[]; onAct: (item: DueItem, action: BatchAction) => void; onEdit: (r: Reminder) => void; onAdd: () => void }) {
  const [open, setOpen] = useState(false);
  const [showComing, setShowComing] = useState(false);
  if (due.length === 0) return null;
  const first = due[0];
  const summary = `${titleOf(first)}${first.batch ? ` for ${first.batch.name}` : ''}${due.length > 1 ? `, +${due.length - 1} more` : ''}`;
  return (
    <section className={`due-bar${open ? ' due-bar-open' : ''}`} aria-label="Due now">
      <button type="button" className="due-bar-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="bell" size={18} />
        <strong>{due.length} due</strong>
        <span className="due-bar-summary">{summary}</span>
        <span className={`due-chevron${open ? ' open' : ''}`} aria-hidden="true">
          <Icon name="chevron" size={16} />
        </span>
      </button>
      {open && (
        <div className="due-bar-body">
          <DueList items={due} showBatch label="Due now" onAct={onAct} onEdit={onEdit} />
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
        </div>
      )}
    </section>
  );
}
