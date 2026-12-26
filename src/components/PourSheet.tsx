// Logging a pour and editing one, from the bottles or from the cellar stats, and what's asked once a
// batch's last bottle is gone.

import { useState } from 'react';
import { archiveBatch } from '../db/actions.ts';
import { batches, cellar, events, packaging, pours, useQuery } from '../db/store.ts';
import { POUR_TYPES, type Batch, type CellarEntry, type Pour, type PourType } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { sameName, shouldAskToArchive, shouldResetArchivePrompt, suggestNames, usedNames } from '../lib/cellar.ts';
import { knownPeople } from '../lib/people.ts';
import { parseNum, plural, today } from '../lib/format.ts';
import { usePackaging } from '../lib/usePackaging.ts';
import { ConfirmSheet, Field, RatingInput, Segmented, Sheet, toast } from './ui.tsx';

/** Asks to archive a batch whose last bottle is gone. "Not now" is remembered until bottles come back. */
export function LastBottleSheet({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  return (
    <ConfirmSheet
      title="Archive the batch?"
      message={`That was the last bottle of ${batch.name}. Archive the batch?`}
      confirmLabel="Archive"
      cancelLabel="Not now"
      tone="normal"
      onClose={async () => {
        onClose();
        const latest = await batches.get(batch.id);
        if (latest) await batches.save({ ...latest, archivePromptDismissed: true });
      }}
      onConfirm={async () => {
        onClose();
        const latest = await batches.get(batch.id);
        if (latest) await archiveBatch(latest);
        toast('Batch archived');
      }}
    />
  );
}

/** A name to type, with the ones used before to tap. */
function NameField({ label, group, placeholder, value, names, onChange }: { label: string; group: string; placeholder: string; value: string; names: string[]; onChange: (value: string) => void }) {
  const offered = suggestNames(names, value);
  return (
    <div className="given-to">
      <Field label={label}>
        <input type="text" value={value} placeholder={placeholder} maxLength={60} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      </Field>
      {offered.length > 0 && (
        <div className="chips" role="group" aria-label={group}>
          {offered.map((name) => {
            const on = sameName(name, value);
            return (
              <button key={name} type="button" className={on ? 'chip chip-on' : 'chip'} aria-pressed={on} onClick={() => onChange(on ? '' : name)}>
                {name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Logs a pour, or edits or removes one. Bottles left always follows: a pour
 * takes its bottles from the entry, and editing or removing it puts back
 * what it no longer uses.
 */
export function PourSheet({
  entry,
  existing,
  onClose,
  onLastBottle,
}: {
  entry: CellarEntry;
  existing: Pour | null;
  onClose: () => void;
  /** Called when this leaves a bottled batch with no bottles anywhere in the cellar. */
  onLastBottle: (batch: Batch) => void;
}) {
  const [count, setCount] = useState(existing ? String(existing.count) : '1');
  const [type, setType] = useState<PourType>(existing?.type ?? 'drank');
  const [givenTo, setGivenTo] = useState(existing?.givenTo ?? '');
  const [competition, setCompetition] = useState(existing?.competition ?? '');
  const [result, setResult] = useState(existing?.result ?? '');
  const allPours = useQuery(() => pours.list()) ?? [];
  const allEvents = useQuery(() => events.list()) ?? [];
  const [date, setDate] = useState(existing?.date ?? today());
  const [note, setNote] = useState(existing?.note ?? '');
  const [rating, setRating] = useState<number | null>(existing?.rating ?? null);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Finishing bottles can put the empties back with your bottles: ticked for Drank, unticked for
  // Gifted and Competition (they leave), until you change it.
  const packs = usePackaging();
  const bottle = entry.packaging?.bottleId ? packs?.items.find((i) => i.id === entry.packaging!.bottleId) : undefined;
  const kept = existing ? packs?.entries.find((e) => e.kind === 'returned' && e.pourId === existing.id) : undefined;
  const [keepTouched, setKeepTouched] = useState<boolean | null>(null);
  const keep = keepTouched ?? (existing ? !!kept : type === 'drank');

  // The most this pour can be: what is left, plus what it already took.
  const available = entry.count + (existing?.count ?? 0);

  // Bottles that were gone before an import have no date, and can stay that way.
  const undated = !!existing && !existing.date;

  const save = async () => {
    const bottles = parseNum(count);
    if (bottles == null || bottles < 1 || !Number.isInteger(bottles)) return setError('Enter how many bottles.');
    if (bottles > available) return setError(`Only ${plural(available, 'bottle')} ${existing ? 'available for this pour' : 'left'}.`);
    const fields = {
      cellarEntryId: entry.id,
      date: date || (undated ? '' : today()),
      count: bottles,
      type,
      givenTo: (type === 'gifted' && givenTo.trim()) || undefined,
      competition: (type === 'competition' && competition.trim()) || undefined,
      result: (type === 'competition' && result.trim()) || undefined,
      note: note.trim(),
      rating,
    };
    const pour = await pours.save(existing ? { ...existing, ...fields } : fields);
    // The empties kept from it: one entry per pour, following its count and date.
    if (bottle) {
      const keptNow = packs?.entries.find((e) => e.kind === 'returned' && e.pourId === pour.id);
      if (keep)
        await packaging.save({ ...(keptNow ?? {}), equipmentId: bottle.id, kind: 'returned', date: `${fields.date || today()}T23:59`, quantity: bottles, note: entry.name, cellarEntryId: entry.id, pourId: pour.id });
      else if (keptNow) await packaging.remove(keptNow.id);
    }
    const left = available - bottles;
    await cellar.save({ ...entry, count: left });
    onClose();
    // Saying more about bottles gone long ago isn't the last bottle going.
    const known = undated && left === entry.count;
    // The archive prompt says it was the last bottle, so no toast on top of it.
    if (known) toast('Pour updated');
    else if (!(await afterCountChange())) toast(left === 0 ? 'That was the last bottle' : existing ? 'Pour updated' : 'Pour logged');
  };

  // Ask to archive once a batch's last bottle is gone; forget "Not now" once bottles come back.
  const afterCountChange = async (): Promise<boolean> => {
    if (!entry.batchId) return false;
    const batch = await batches.get(entry.batchId);
    const entries = await cellar.list();
    if (shouldResetArchivePrompt(batch, entries)) await batches.save({ ...batch!, archivePromptDismissed: false });
    else if (shouldAskToArchive(batch, entries)) {
      onLastBottle(batch!);
      return true;
    }
    return false;
  };

  const remove = async () => {
    if (!existing) return;
    await pours.remove(existing.id);
    await cellar.save({ ...entry, count: entry.count + existing.count });
    toast(`Pour removed, ${plural(existing.count, 'bottle')} back in the cellar`);
    onClose();
    await afterCountChange();
  };

  return (
    <Sheet title={existing ? 'Edit pour' : 'Log a pour'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Segmented label="What happened to it?" value={type} options={POUR_TYPES} onChange={setType} />
        <div className="form-pair">
          <Field label="Bottles">
            <input type="text" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
          <Field label="Date" hint={undated ? "Leave empty if you don't know." : undefined}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        {type === 'gifted' && <NameField label="Given to (optional)" group="Names you've used before" placeholder="Name" value={givenTo} names={knownPeople(allPours, allEvents, 'gifts')} onChange={setGivenTo} />}
        {type === 'competition' && (
          <>
            <NameField label="Competition (optional)" group="Competitions you've entered before" placeholder="County fair" value={competition} names={usedNames(allPours, 'competition')} onChange={setCompetition} />
            <Field label="Result (optional)">
              <input name="result" type="text" value={result} placeholder="2nd place, melomel" maxLength={80} onChange={(e) => setResult(e.target.value)} />
            </Field>
          </>
        )}
        {bottle && (
          <label className="check-field">
            <input name="keep" type="checkbox" checked={keep} onChange={(e) => setKeepTouched(e.target.checked)} />
            <span>
              Keep the empty {(parseNum(count) ?? 1) === 1 ? 'bottle' : 'bottles'}
              <span className="field-hint">
                {' '}
                Back to {bottle.name}
                {packs?.ledgers.get(bottle.id) ? ` (${packs.ledgers.get(bottle.id)!.count} → ${packs.ledgers.get(bottle.id)!.count + (keep ? (parseNum(count) ?? 0) - (kept?.quantity ?? 0) : -(kept?.quantity ?? 0))})` : ''}
              </span>
            </span>
          </label>
        )}
        <Field label={{ drank: 'Tasting note (optional)', gifted: 'Note (optional)', competition: "Judges' notes (optional)", unsaid: 'Note (optional)' }[type]}>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <RatingInput value={rating} onChange={setRating} />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {existing ? 'Save changes' : 'Save pour'}
        </button>
        {existing &&
          (confirmingDelete ? (
            <div className="confirm-inline" role="group" aria-label="Confirm removal">
              <p>Remove this pour? {plural(existing.count, 'bottle')} will go back in the cellar.</p>
              <div className="button-row">
                <button type="button" className="btn" onClick={() => setConfirmingDelete(false)}>
                  Keep it
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void remove()}>
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => setConfirmingDelete(true)}>
              <Icon name="trash" size={20} />
              Remove pour
            </button>
          ))}
      </form>
    </Sheet>
  );
}
