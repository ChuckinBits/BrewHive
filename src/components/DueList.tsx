// Things due: reminders and nutrient doses, each with Done, and for reminders a menu to mark done
// without logging, snooze, edit or delete.

import { useState } from 'react';
import { Sheet, toast } from './ui.tsx';
import { reminders } from '../db/store.ts';
import type { Reminder } from '../db/types.ts';
import { Icon, type IconName } from '../icons/Icon.tsx';
import { fmtDateTime, nowLocal } from '../lib/format.ts';
import { canSnooze, doneNow, reminderTitle, snoozed, type DueItem } from '../lib/reminders.ts';
import type { BatchAction } from '../lib/pendingAction.ts';

const KIND_ICON: Record<string, IconName> = { reading: 'droplet', rack: 'rack', stabilize: 'check', bottle: 'cellar', taste: 'glass', other: 'note', dose: 'nutrient' };

/** What Done does for an item: open its entry (for a batch), or tick it off. */
export function actionFor(item: DueItem): BatchAction | null {
  if (item.kind === 'dose') return { kind: 'dose', lineId: item.dose.line.id };
  const { reminder, batch } = item;
  return batch && reminder.kind !== 'other' ? { kind: reminder.kind } : null;
}

export function DueList({
  items,
  showBatch,
  onAct,
  onEdit,
  label,
}: {
  items: DueItem[];
  /** Show each item's batch: in Due across batches, not on a batch's own card. */
  showBatch: boolean;
  /** Done on something for a batch: open its entry there. */
  onAct: (item: DueItem, action: BatchAction) => void;
  onEdit: (reminder: Reminder) => void;
  label: string;
}) {
  const [menu, setMenu] = useState<Reminder | null>(null);
  const now = nowLocal();
  const finish = async (r: Reminder) => {
    await reminders.save(doneNow(r, now));
    toast(r.repeat === 'none' ? 'Done' : 'Done: it comes back next time');
  };
  return (
    <>
      <ul className="due-list" aria-label={label}>
        {items.map((item) => {
          const title = item.kind === 'dose' ? `${item.dose.index < 0 ? item.dose.line.name : `Dose ${item.dose.index + 1}`}: ${item.dose.line.amount}${item.dose.index < 0 ? '' : ` ${item.dose.line.name}`}` : reminderTitle(item.reminder);
          const due = item.dueAt <= now;
          const where = [showBatch ? item.batch?.name : null, item.kind === 'dose' && item.dose.atGravity != null && !due ? `At ${item.dose.atGravity.toFixed(3)} or ${fmtDateTime(item.dueAt)}` : fmtDateTime(item.dueAt), item.kind === 'reminder' && item.reminder.repeat !== 'none' ? item.reminder.repeat : null].filter(Boolean).join(' · ');
          const action = actionFor(item);
          return (
            <li key={item.kind === 'dose' ? item.dose.line.id : item.reminder.id} className={`due-item${due ? ' due-now' : ''}`}>
              <span className="due-icon" aria-hidden="true">
                <Icon name={KIND_ICON[item.kind === 'dose' ? 'dose' : item.reminder.kind]} size={18} />
              </span>
              <span className="due-text">
                <strong>{title}</strong>
                <span>{where}</span>
                {item.kind === 'reminder' && item.reminder.note && <span className="muted">{item.reminder.note}</span>}
              </span>
              <button type="button" className={`btn btn-small${due ? ' btn-primary' : ''}`} onClick={() => (action ? onAct(item, action) : item.kind === 'reminder' && void finish(item.reminder))}>
                Done
              </button>
              {item.kind === 'reminder' && (
                <button type="button" className="btn btn-small btn-quiet due-more" aria-label={`More for ${title}`} onClick={() => setMenu(item.reminder)}>
                  ⋯
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {menu && (
        <Sheet title={reminderTitle(menu)} onClose={() => setMenu(null)}>
          <div className="form">
            <button
              type="button"
              className="btn btn-block"
              onClick={async () => {
                await finish(menu);
                setMenu(null);
              }}
            >
              Mark done
            </button>
            {/* Snooze is for what's due today or tomorrow; one further off can be edited instead. */}
            {canSnooze(menu, now) && [1, 3].map((days) => (
              <button
                key={days}
                type="button"
                className="btn btn-block"
                onClick={async () => {
                  const saved = await reminders.save(snoozed(menu, nowLocal(), days));
                  toast(`Snoozed to ${fmtDateTime(saved.dueAt)}`);
                  setMenu(null);
                }}
              >
                Snooze {days === 1 ? '1 day' : `${days} days`}
              </button>
            ))}
            <button
              type="button"
              className="btn btn-block"
              onClick={() => {
                onEdit(menu);
                setMenu(null);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn btn-block btn-quiet"
              onClick={async () => {
                await reminders.remove(menu.id);
                toast('Reminder deleted');
                setMenu(null);
              }}
            >
              Delete
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
