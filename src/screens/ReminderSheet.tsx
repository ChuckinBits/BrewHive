// Adding or changing a reminder: what (a reading, racking and so on, or anything), when, and whether
// it repeats. For a batch, or on its own.

import { useState } from 'react';
import { ConfirmSheet, Field, Segmented, Sheet, toast } from '../components/ui.tsx';
import { reminders } from '../db/store.ts';
import { REMINDER_KINDS, type Batch, type Reminder, type ReminderKind, type ReminderRepeat } from '../db/types.ts';
import { fmtDateTime, nowLocal } from '../lib/format.ts';
import { WHEN_PICKS, daysAhead, reminderTitle } from '../lib/reminders.ts';

const REPEATS: { id: ReminderRepeat; label: string }[] = [
  { id: 'none', label: 'Once' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

export function ReminderSheet({
  batch,
  batches = [],
  existing,
  start,
  onClose,
}: {
  /** The batch it's for; without one, it can be picked from these, or be for none. */
  batch?: Batch | null;
  batches?: Batch[];
  existing?: Reminder | null;
  /** What to start with, such as a reading in 3 days. */
  start?: { kind: ReminderKind; days: number; repeat?: ReminderRepeat; text?: string };
  onClose: () => void;
}) {
  const now = nowLocal();
  const [kind, setKind] = useState<ReminderKind>(existing?.kind ?? start?.kind ?? 'reading');
  const [text, setText] = useState(existing?.text ?? start?.text ?? '');
  // Its own words, when it came with some ("Taste the oak"): they can be changed or cleared.
  const [ownWords] = useState(() => !!(existing?.text || start?.text));
  // A start that isn't a quick pick (such as 2 days) shows as a picked time.
  const startPick = WHEN_PICKS.find((p) => p.days === (start?.days ?? 3))?.id ?? 'pick';
  const [pick, setPick] = useState<string>(existing ? 'pick' : startPick);
  const [dueAt, setDueAt] = useState(existing?.dueAt ?? daysAhead(now, start?.days ?? 3));
  const [repeat, setRepeat] = useState<ReminderRepeat>(existing?.repeat ?? start?.repeat ?? 'none');
  const [note, setNote] = useState(existing?.note ?? '');
  const [batchId, setBatchId] = useState<string>(existing ? (existing.batchId ?? '') : (batch?.id ?? ''));
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  // Without a batch, only Other makes sense: there's nothing to log a reading against.
  const forBatch = batch ?? batches.find((b) => b.id === batchId) ?? null;
  const kinds = forBatch ? REMINDER_KINDS : REMINDER_KINDS.filter((k) => k.id === 'other');
  const kindNow = forBatch ? kind : 'other';
  const when = pick === 'pick' ? dueAt : daysAhead(now, WHEN_PICKS.find((p) => p.id === pick)!.days);

  const save = async () => {
    if (kindNow === 'other' && !text.trim()) return setError('Say what to do, such as Order more Fermaid O.');
    if (!when) return setError('Pick when.');
    const saved = await reminders.save({
      ...(existing ?? {}),
      batchId: forBatch?.id ?? null,
      kind: kindNow,
      text: text.trim(),
      dueAt: when.slice(0, 16),
      repeat,
      note: note.trim(),
      doneAt: null,
    });
    toast(existing ? 'Reminder saved' : `${reminderTitle(saved)}: ${fmtDateTime(saved.dueAt)}`);
    onClose();
  };

  return (
    <Sheet title={existing ? 'Edit reminder' : 'Add reminder'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {!batch && batches.length > 0 && (
          <Field label="For">
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
              <option value="">No batch</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kinds.length > 1 && (
          <div className="field">
            <span className="field-label">What</span>
            <div className="chips chips-wrap" role="group" aria-label="What">
              {kinds.map((k) => (
                <button key={k.id} type="button" className={`chip${kindNow === k.id ? ' chip-on' : ''}`} aria-pressed={kindNow === k.id} onClick={() => setKind(k.id)}>
                  {k.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {(kindNow === 'other' || ownWords) && (
          <Field label={kindNow === 'other' ? 'What to do' : 'Say it as (optional)'}>
            <input type="text" value={text} placeholder="Order more Fermaid O" onChange={(e) => setText(e.target.value)} />
          </Field>
        )}
        <div className="field">
          <span className="field-label">When</span>
          <div className="chips chips-wrap" role="group" aria-label="When">
            {[...WHEN_PICKS, { id: 'pick', label: 'Pick…', days: 0 }].map((p) => (
              <button
                key={p.id}
                type="button"
                className={`chip${pick === p.id ? ' chip-on' : ''}`}
                aria-pressed={pick === p.id}
                onClick={() => {
                  if (p.id === 'pick' && pick !== 'pick') setDueAt(when);
                  setPick(p.id);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          {pick === 'pick' ? (
            <input name="due" type="datetime-local" aria-label="Due" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          ) : (
            <span className="field-hint">{fmtDateTime(when)}</span>
          )}
        </div>
        <div className="field">
          <span className="field-label">Repeat</span>
          <Segmented label="Repeat" value={repeat} options={REPEATS} onChange={setRepeat} />
        </div>
        <Field label="Note (optional)">
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {existing ? 'Save reminder' : 'Add reminder'}
        </button>
        {existing && (
          <button type="button" className="btn btn-block btn-quiet" onClick={() => setDeleting(true)}>
            Delete reminder
          </button>
        )}
      </form>
      {deleting && existing && (
        <ConfirmSheet
          title="Delete this reminder?"
          message={reminderTitle(existing)}
          confirmLabel="Delete"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await reminders.remove(existing.id);
            toast('Reminder deleted');
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}
