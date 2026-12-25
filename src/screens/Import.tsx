// Import a batch from another app. For now: a MeadCorner journal, exported as CSV. The file is read
// on this device; a preview shows what will come in, to change or leave out, before anything is saved.

import { useMemo, useRef, useState } from 'react';
import { batches, categoriesOf, ingredients, useQuery, useSettings } from '../db/store.ts';
import { saveImport, undoImport } from '../db/importBatch.ts';
import { BATCH_STATUSES, INGREDIENT_STAGES, eventTitle, type BatchStatus, type BeverageType, type IngredientStage, type VolumeUnit } from '../db/types.ts';
import { IconPicker } from '../components/IconPicker.tsx';
import { StyleField, useNameAndStyle } from '../components/StyleField.tsx';
import { TypeField } from '../components/TypeField.tsx';
import { Field, TopBar, UnitField, VOLUME_UNITS, toast } from '../components/ui.tsx';
import { Icon } from '../icons/Icon.tsx';
import { eventValue } from './batch/entries.ts';
import { bottlingsOf, buildImport, firstBottled, matchIngredient, stageFor, type ImportEntry, type ImportLine, type ImportPlan } from '../lib/importing.ts';
import { readMeadCorner } from '../lib/meadcorner.ts';
import { fmtDate, fmtSG, newId, plural, volumeFromInput } from '../lib/format.ts';
import { volumeUnitOf } from '../lib/units.ts';
import { goBack, navigate } from '../lib/router.tsx';

/** Bigger than any journal, even one with a year of hydrometer readings: a file this size is something else. */
const MAX_BYTES = 50 * 1024 * 1024;

export function ImportScreen() {
  const { tempUnit } = useSettings();
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const read = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    setError('');
    try {
      if (file.size > MAX_BYTES) throw new Error('This file is too big to be a batch journal.');
      setPlan(readMeadCorner(await file.text(), file.name, tempUnit));
    } catch (e) {
      setPlan(null);
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    }
  };

  return (
    <>
      <TopBar title="Import a batch" back="/batches/new" />
      <input name="import-file" ref={fileInput} type="file" accept=".csv,text/csv" className="visually-hidden" tabIndex={-1} aria-label="CSV file" onChange={(e) => read(e.target.files?.[0])} />
      {error && (
        <p className="warning import-error" role="alert">
          {error}
        </p>
      )}
      {plan ? (
        <ImportPreview key={plan.fileName + plan.rows} plan={plan} onOtherFile={() => fileInput.current?.click()} />
      ) : (
        <section className="card">
          <h2>From MeadCorner</h2>
          <p className="muted">
            In MeadCorner, export a batch's journal as a CSV file, then choose it here. You'll see what comes in, and can change or leave out anything, before it's saved. The file is read on
            this device and isn't sent anywhere.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()}>
            <Icon name="upload" size={20} />
            Choose a CSV file
          </button>
        </section>
      )}
    </>
  );
}

interface Draft {
  name: string;
  beverageType: BeverageType;
  style: string;
  icon: string;
  extraIcons: string[];
  color: string;
}

function ImportPreview({ plan, onOtherFile }: { plan: ImportPlan; onOtherFile: () => void }) {
  const settings = useSettings();
  const library = useQuery(() => ingredients.list()) ?? [];
  const existing = useQuery(() => batches.list()) ?? [];
  const [draft, setDraft] = useState<Draft>({ name: plan.name, beverageType: plan.beverageType, style: plan.style, icon: plan.icon, extraIcons: [], color: plan.color });
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const naming = useNameAndStyle(draft, set);
  const [racked, setRacked] = useState(() => new Set(plan.racked));
  // The stage follows the bottlings until it's picked by hand.
  const [picked, setPicked] = useState<BatchStatus | null>(null);
  const guess = stageFor(plan.entries, racked);
  const status = picked ?? guess.status;
  const [volume, setVolume] = useState('');
  const [volumeUnit, setVolumeUnit] = useState<VolumeUnit>(volumeUnitOf(settings));
  const [ticked, setTicked] = useState(() => new Set(plan.entries.map((e) => e.key)));
  const [lines, setLines] = useState<ImportLine[]>(plan.lines);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Every entry as it would be saved, to show it with the timeline's own titles and values.
  const shown = useMemo(() => {
    const all = buildImport(plan, { ...draft, status: plan.status, volumeL: null, volumeUnit: 'gal', entryKeys: new Set(plan.entries.map((e) => e.key)), lines: plan.lines, racked }, library, new Date().toISOString(), newId);
    return all.byKey;
  }, [plan, library, draft, racked]);
  const categoryOf = (name: string) => matchIngredient(name, library)?.category;
  const titleOf = (e: ImportEntry) => {
    if (e.photoMissing) return 'Photo';
    return shown.get(e.key)!.map((event) => eventTitle(event, e.ingredient ? categoryOf(e.ingredient.name) : undefined)).join(', ');
  };
  const detailOf = (e: ImportEntry) => {
    const events = shown.get(e.key)!;
    const value = e.kind === 'tasting' ? (e.rating != null ? `${e.rating}/10` : '') : eventValue(events[0], settings);
    const note = e.kind === 'bottled' ? events.map((event) => event.note).join('\n') : e.note;
    return [value, note.replace(/\s*\n\s*/g, ' · ')].filter(Boolean).join(' · ');
  };

  const kept = plan.entries.filter((e) => ticked.has(e.key));
  const count = (kind: ImportEntry['kind'], also?: (e: ImportEntry) => boolean) => kept.filter((e) => e.kind === kind && (!also || also(e))).length;
  const photos = kept.filter((e) => e.photoMissing).length;
  const bottles = kept.filter((e) => e.kind === 'bottled').reduce((sum, e) => sum + (e.bottles ?? []).reduce((s, b) => s + (racked.has(b.key) ? 0 : b.count), 0), 0);
  const rackings = kept.filter((e) => e.bottles?.some((b) => racked.has(b.key))).length;
  const tally = [
    [count('ingredient'), plural(count('ingredient'), 'ingredient entry', 'ingredient entries')],
    [count('gravity'), plural(count('gravity'), 'gravity reading')],
    [count('feeding'), plural(count('feeding'), 'step feeding')],
    [count('tasting'), plural(count('tasting'), 'tasting')],
    [count('note'), plural(count('note'), 'note')],
    [count('temperature'), plural(count('temperature'), 'temperature')],
    [count('ph'), plural(count('ph'), 'pH reading')],
    [rackings, plural(rackings, 'racking')],
    [bottles, `${plural(bottles, 'bottle')} to the Cellar`],
  ].filter(([n]) => n) as [number, string][];
  const og = plan.entries.find((e) => e.og);
  const bottled = firstBottled(kept, racked);
  const bottlings = bottlingsOf(kept);
  const facts = [`Started ${fmtDate(plan.startDate)}`, og && ticked.has(og.key) ? `OG ${fmtSG(og.value!)}` : '', bottled ? `Bottled ${fmtDate(bottled.date)}` : ''].filter(Boolean).join(' · ');
  const duplicate = existing.some((b) => b.name.trim().toLowerCase() === draft.name.trim().toLowerCase() && b.startDate === plan.startDate);

  const toggle = (key: string) =>
    setTicked((now) => {
      const next = new Set(now);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const days = groupByDay(plan.entries);

  const save = async () => {
    if (!draft.name.trim()) return setError('Give the batch a name.');
    const volumeL = volumeFromInput(volume, volumeUnit);
    if (volume.trim() && (volumeL == null || volumeL <= 0)) return setError('Volume should be a number, such as 1 or 5.');
    setSaving(true);
    try {
      const records = buildImport(plan, { ...draft, status, volumeL, volumeUnit, entryKeys: ticked, lines, racked }, await ingredients.list(), new Date().toISOString(), newId);
      await saveImport(records);
      navigate(`/batches/${records.batch.id}`, { replace: true });
      toast(`Imported ${records.batch.name}`, {
        label: 'Undo',
        run: () => {
          navigate('/import', { replace: true });
          void undoImport(records).then(() => toast('Import undone'));
        },
      });
    } catch (e) {
      console.error(e);
      setSaving(false);
      setError('The batch could not be saved. If the device is low on space, free some up and try again.');
    }
  };

  return (
    <form
      className="form import-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="import-file">
        <span className="import-file-text">
          <strong>{plan.fileName}</strong>
          <span className="muted">
            {plural(plan.rows, 'row')} · {fmtDate(plan.firstDate)} to {fmtDate(plan.lastDate)}
          </span>
        </span>
        <span className="import-source">{plan.source}</span>
      </div>
      <button type="button" className="link-button import-other" onClick={onOtherFile}>
        Choose another file
      </button>

      <Field label="Name">
        <input type="text" value={draft.name} onChange={(e) => naming.onName(e.target.value)} />
      </Field>
      <IconPicker icon={draft.icon} extraIcons={draft.extraIcons} color={draft.color} onChange={naming.onIcon} />
      <div className="form-pair">
        <TypeField value={draft.beverageType} onChange={naming.onType} />
        <StyleField value={draft.style} type={draft.beverageType} onChange={naming.onStyle} />
      </div>
      <div className="form-pair">
        <Field label="Stage" hint={status === guess.status ? `${statusName(guess.status)}, because ${guess.statusReason}.` : undefined}>
          <select value={status} onChange={(e) => setPicked(e.target.value as BatchStatus)}>
            {BATCH_STATUSES.filter((s) => s.id !== 'split' && s.id !== 'planned').map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <UnitField label="Volume" value={volume} hint="Not in the file" onChange={setVolume} unit={volumeUnit} units={VOLUME_UNITS} onUnit={setVolumeUnit} />
      </div>
      {duplicate && (
        <p className="warning" role="note">
          You already have a batch called {draft.name.trim()} started on {fmtDate(plan.startDate)}. Importing makes a second one.
        </p>
      )}

      <section className="card import-summary" aria-label="What will be imported">
        <h2>What will be imported</h2>
        <p className="muted">{facts}</p>
        <ul className="import-tally">
          <li className="import-tally-wide">{lines.length ? `Ingredient list: ${plural(lines.length, 'ingredient')}` : <span className="import-none">No ingredient list</span>}</li>
          {tally.length ? tally.map(([, text]) => <li key={text}>{text}</li>) : <li className="import-tally-wide import-none">No timeline entries</li>}
          {photos > 0 && <li className="import-tally-photo">{plural(photos, 'photo')}: caption only</li>}
        </ul>
      </section>

      {photos > 0 && (
        <p className="warning import-photos" role="note">
          <strong>{plural(photos, 'photo')} can't be imported.</strong> {plan.source} keeps photos online, and BrewHive doesn't download from other apps. Their captions come in as notes, and you can add
          the photos to those entries afterwards.
        </p>
      )}
      {bottlings.length > 0 && (
        <section className="card import-bottlings">
          <h2>Bottlings</h2>
          <p className="field-hint">Anything over 1.5 liters starts as Racked. It goes on the timeline, not in the Cellar.</p>
          <ul className="import-lines">
            {bottlings.map(({ entry, bottles: b }) => (
              <li key={b.key} className="import-line">
                <span className="import-line-text">
                  <strong>
                    {b.count} × {b.size}
                  </strong>
                  <span className="muted import-bottling-note">{[fmtDate(entry.date), b.note.replace(/\s*\n\s*/g, ' · ')].filter(Boolean).join(' · ')}</span>
                </span>
                <select
                  name={`filled-${b.key}`}
                  aria-label={`${b.count} × ${b.size}, ${fmtDate(entry.date)}`}
                  value={racked.has(b.key) ? 'racked' : 'bottles'}
                  onChange={(e) =>
                    setRacked((now) => {
                      const next = new Set(now);
                      if (e.target.value === 'racked') next.add(b.key);
                      else next.delete(b.key);
                      return next;
                    })
                  }
                >
                  <option value="bottles">Bottles</option>
                  <option value="racked">Racked</option>
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plan.thinned > 0 && (
        <p className="field-hint import-thinned">
          The hydrometer's first reading comes in, then its last one each day. {plan.thinned.toLocaleString()} in between {plan.thinned === 1 ? 'is' : 'are'} left out.
        </p>
      )}
      {plan.skipped > 0 && (
        <p className="field-hint">
          {plural(plan.skipped, 'row')} couldn't be read, such as a reading with no value, and {plan.skipped === 1 ? 'is' : 'are'} left out.
        </p>
      )}

      <details className="card import-section">
        <summary>Ingredients ({lines.length})</summary>
        <p className="field-hint">Additions of the same ingredient are added up into one line. Each line's stage comes from when it went in.</p>
        {lines.length ? (
          <ul className="import-lines">
            {lines.map((line) => (
              <li key={line.key} className="import-line">
                <span className="import-line-text">
                  <span>
                    <strong>{line.name}</strong> · {[line.quantity, line.unit].filter(Boolean).join(' ')}
                  </span>
                  <span className="muted">{[categoriesOf(settings).find((c) => c.id === categoryOf(line.name))?.label ?? '', datesText(line.dates)].filter(Boolean).join(' · ')}</span>
                </span>
                <select name={`stage-${line.key}`} aria-label={`Stage for ${line.name}`} value={line.stage} onChange={(e) => setLines(lines.map((l) => (l.key === line.key ? { ...l, stage: e.target.value as IngredientStage } : l)))}>
                  {INGREDIENT_STAGES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button type="button" className="import-delete" aria-label={`Delete ${line.name}`} onClick={() => setLines(lines.filter((l) => l.key !== line.key))}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted import-empty">No ingredient list. The ingredient entries stay on the timeline.</p>
        )}
        <div className="import-links">
          <button type="button" className="link-button" onClick={() => setLines(lines.length ? [] : plan.lines)}>
            {lines.length ? 'Delete all' : 'Put them back'}
          </button>
        </div>
      </details>

      <details className="card import-section">
        <summary>Show every entry</summary>
        <div className="import-links">
          <p className="field-hint">Untick an entry to leave it out.</p>
          <button type="button" className="link-button" onClick={() => setTicked(new Set(ticked.size ? [] : plan.entries.map((e) => e.key)))}>
            {ticked.size ? 'Unselect all' : 'Select all'}
          </button>
        </div>
        {days.map(([day, entries]) => (
          <div key={day} className="import-day">
            <h3 className="import-day-head">{fmtDate(day)}</h3>
            {entries.map((e) => (
              <label key={e.key} className="import-entry">
                <input type="checkbox" name={`entry-${e.key}`} checked={ticked.has(e.key)} onChange={() => toggle(e.key)} />
                <span className="import-entry-text">
                  <strong>
                    {titleOf(e)}
                    {e.og && <span className="og-chip">OG</span>}
                    {e.final && <span className="final-chip">Final</span>}
                    {e.photoMissing && <span className="import-chip">Photo not imported</span>}
                  </strong>
                  <span className="muted">{[timeOf(e.date), detailOf(e)].filter(Boolean).join(' · ')}</span>
                </span>
              </label>
            ))}
          </div>
        ))}
      </details>

      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="button" className="btn" onClick={() => goBack('/more')}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {kept.length ? `Import ${plural(kept.length, 'entry', 'entries')}` : 'Import batch'}
        </button>
      </div>
    </form>
  );
}

const statusName = (s: BatchStatus) => BATCH_STATUSES.find((x) => x.id === s)?.label ?? s;

/** "Oct 14", or "3 additions, Oct 14 to Oct 16". */
function datesText(dates: string[]): string {
  const first = fmtDate(dates[0]);
  const last = fmtDate(dates[dates.length - 1]);
  if (dates.length === 1) return first;
  return `${dates.length} additions, ${first === last ? first : `${first} to ${last}`}`;
}

/** "3:43 PM" from a local yyyy-mm-ddThh:mm. */
function timeOf(date: string): string {
  const [h, m] = date.slice(11, 16).split(':').map(Number);
  if (Number.isNaN(h)) return '';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function groupByDay(entries: ImportEntry[]): [string, ImportEntry[]][] {
  const days: [string, ImportEntry[]][] = [];
  for (const e of entries) {
    const day = e.date.slice(0, 10);
    const last = days[days.length - 1];
    if (last && last[0] === day) last[1].push(e);
    else days.push([day, [e]]);
  }
  return days;
}
