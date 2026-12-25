// Import from another app. For now: MeadCorner, one batch's journal (CSV) or a whole account (JSON, listed by
// ImportAccount.tsx). The file is read on this device; a preview shows what will come in, to change or leave
// out, before anything is saved.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { batches, categoriesOf, ingredients, useFeature, useQuery, useSettings } from '../db/store.ts';
import { saveImport, undoImport } from '../db/importBatch.ts';
import { BATCH_STATUSES, INGREDIENT_STAGES, POUR_TYPES, eventTitle, type BatchStatus, type IngredientStage } from '../db/types.ts';
import { IconPicker } from '../components/IconPicker.tsx';
import { StyleField, useNameAndStyle } from '../components/StyleField.tsx';
import { TypeField } from '../components/TypeField.tsx';
import { ImportAccount, ImportFile } from './ImportAccount.tsx';
import { Field, TopBar, UnitField, VOLUME_UNITS, toast } from '../components/ui.tsx';
import { Icon } from '../icons/Icon.tsx';
import { eventValue } from './batch/entries.ts';
import { alreadyHave, bottlesLeft, bottlesWent, bottleTotals, bottlingsOf, buildImport, choicesFrom, firstBottled, matchIngredient, picksError, stageFor, startPicks, type BottlesWent, type ImportEntry, type ImportLine, type ImportPicks, type ImportPlan } from '../lib/importing.ts';
import { SplitCards } from './ImportSplit.tsx';
import { buildImports, splitOf } from '../lib/importSplit.ts';
import { readMeadCorner } from '../lib/meadcorner.ts';
import { looksLikeJson, readMeadCornerAccount, type AccountPlan } from '../lib/meadcornerAccount.ts';
import { fmtDate, fmtSG, newId, plural } from '../lib/format.ts';
import { volumeUnitOf } from '../lib/units.ts';
import { goBack, navigate } from '../lib/router.tsx';

/** Bigger than any journal, even one with a year of hydrometer readings: a file this size is something else. */
const MAX_BYTES = 50 * 1024 * 1024;

/** `batch` is the one being looked at, when a whole account is being imported. */
export function ImportScreen({ batch }: { batch?: string }) {
  const settings = useSettings();
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const splittingOn = useFeature('splitting');
  const [account, setAccount] = useState<AccountPlan | null>(null);
  // What was changed in an account's batches, by their plan's id, and the ones to bring in.
  const [picks, setPicks] = useState<Map<string, ImportPicks>>(new Map());
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [toCellar, setToCellar] = useState(true);
  const [addIngredients, setAddIngredients] = useState(true);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseFile = () => fileInput.current?.click();

  const read = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    setError('');
    setPlan(null);
    setAccount(null);
    try {
      if (file.size > MAX_BYTES) throw new Error('This file is too big to be a MeadCorner export.');
      const text = await file.text();
      if (looksLikeJson(text)) {
        const found = readMeadCornerAccount(text, file.name, settings.tempUnit);
        const have = await batches.list();
        setPicks(new Map(found.batches.map((b) => [b.id, startPicks(b, volumeUnitOf(settings), splittingOn)])));
        setChosen(new Set(found.batches.filter((b) => !alreadyHave(have, b.name, b.startDate)).map((b) => b.id)));
        setToCellar(true);
        setAddIngredients(true);
        setAccount(found);
      } else setPlan(readMeadCorner(text, file.name, settings.tempUnit));
      listY.current = 0;
      setReading((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    }
  };

  const saveOne = async (one: ImportPlan, chose: ImportPicks) => {
    const imports = buildImports(one, choicesFrom(one, chose), await ingredients.list(), new Date().toISOString(), newId);
    const [records] = imports;
    await saveImport(imports);
    navigate(`/batches/${records.batch.id}`, { replace: true });
    toast(`Imported ${records.batch.name}`, {
      label: 'Undo',
      run: () => {
        navigate('/import', { replace: true });
        void undoImport(imports).then(() => toast('Import undone'));
      },
    });
  };

  const looking = account?.batches.find((b) => b.id === batch);
  // Back from a batch, the list is where you left it.
  const listing = !!account && !looking;
  const listY = useRef(0);
  useEffect(() => {
    if (!listing) return;
    const y = listY.current;
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
    const remember = () => {
      listY.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [listing, reading]);
  if (looking) {
    return (
      <>
        <TopBar title="Check a batch" back="/import" />
        <ImportPreview
          key={`${reading}-${looking.id}`}
          plan={looking}
          start={picks.get(looking.id)!}
          toCellar={toCellar}
          submit={() => 'Done'}
          onSubmit={(next) => {
            setPicks((now) => new Map(now).set(looking.id, next));
            goBack('/import');
          }}
          onCancel={() => goBack('/import')}
        />
      </>
    );
  }

  return (
    <>
      <TopBar title={account ? 'Import your account' : plan ? 'Import a batch' : 'Import'} back="/batches/new" />
      <input name="import-file" ref={fileInput} type="file" accept=".csv,.json,text/csv,application/json" className="visually-hidden" tabIndex={-1} aria-label="MeadCorner export" onChange={(e) => read(e.target.files?.[0])} />
      {error && (
        <p className="warning import-error" role="alert">
          {error}
        </p>
      )}
      {account ? (
        <ImportAccount
          key={reading}
          account={account}
          picks={picks}
          chosen={chosen}
          onChosen={setChosen}
          toCellar={toCellar}
          onToCellar={setToCellar}
          addIngredients={addIngredients}
          onAddIngredients={setAddIngredients}
          onOtherFile={chooseFile}
        />
      ) : plan ? (
        <ImportPreview
          key={reading}
          plan={plan}
          start={startPicks(plan, volumeUnitOf(settings), splittingOn)}
          submit={(n) => (n ? `Import ${plural(n, 'entry', 'entries')}` : 'Import batch')}
          onSubmit={(chose) => saveOne(plan, chose)}
          onCancel={() => goBack('/more')}
          head={<ImportFile name={plan.fileName} detail={`${plural(plan.rows, 'row')} · ${fmtDate(plan.firstDate)} to ${fmtDate(plan.lastDate)}`} source={plan.source} onOther={chooseFile} />}
        />
      ) : (
        <section className="card">
          <h2>From MeadCorner</h2>
          <p className="muted">Bring in everything at once with your account export (a JSON file), or one batch with its journal (a CSV file). BrewHive can tell which one you pick.</p>
          <p className="muted">You'll see what comes in, and can change or leave out anything, before it's saved. The file is read on this device and isn't sent anywhere.</p>
          <button type="button" className="btn btn-primary" onClick={chooseFile}>
            <Icon name="upload" size={20} />
            Choose a file
          </button>
        </section>
      )}
    </>
  );
}

/** A number of a bottling's bottles, from none up to `max`. */
function BottleCount({ label, name, value, max, of, onChange }: { label: string; name: string; value: number; max: number; of?: number; onChange: (value: number) => void }) {
  return (
    <div className="import-left" role="group" aria-label={`${label}, of ${name}`}>
      <span>{label}</span>
      <button type="button" aria-label="One fewer" disabled={value === 0} onClick={() => onChange(value - 1)}>
        <Icon name="minus" size={18} />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label="One more" disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" size={18} />
      </button>
      {of != null && <span className="muted">of {of}</span>}
    </div>
  );
}

/** Where the bottles that aren't left went, for those you remember. */
function WhereTheyWent({ name, went, onChange }: { name: string; went: ReturnType<typeof bottlesWent>; onChange: (went: BottlesWent) => void }) {
  const { gone, unsaid, ...said } = went;
  return (
    <div className="import-went" role="group" aria-label={`Where they went, of ${name}`}>
      <p>Where did {gone === 1 ? 'it' : `the ${gone}`} go?</p>
      {POUR_TYPES.map(({ id, label }) => {
        const type = id as keyof BottlesWent;
        return <BottleCount key={id} label={label} name={name} value={said[type]} max={said[type] + unsaid} onChange={(n) => onChange({ ...said, [type]: n })} />;
      })}
      {unsaid > 0 && (
        <small className="muted" aria-live="polite">
          {unsaid} not said. {unsaid === 1 ? 'It counts' : 'They count'} as filled only.
        </small>
      )}
    </div>
  );
}

interface PreviewProps {
  plan: ImportPlan;
  start: ImportPicks;
  /** False when the account's list leaves every bottle out of the Cellar. */
  toCellar?: boolean;
  /** The import button's words, for this many entries. */
  submit: (entries: number) => string;
  /** Saves it, or keeps the choices for later. Rejects if there was no room. */
  onSubmit: (picks: ImportPicks) => void | Promise<void>;
  onCancel: () => void;
  /** Shown on top: the file it's from. */
  head?: ReactNode;
}

function ImportPreview({ plan, start, toCellar = true, submit, onSubmit, onCancel, head }: PreviewProps) {
  const settings = useSettings();
  const library = useQuery(() => ingredients.list()) ?? [];
  const splittingOn = useFeature('splitting');
  const existing = useQuery(() => batches.list()) ?? [];
  const [draft, setDraft] = useState<ImportPicks>(start);
  const set = (patch: Partial<ImportPicks>) => setDraft((d) => ({ ...d, ...patch }));
  const { volume, volumeUnit, entryKeys: ticked, lines, racked, left, went } = draft;
  const setLines = (next: ImportLine[]) => set({ lines: next });
  const setTicked = (next: Set<string>) => set({ entryKeys: next });
  const naming = useNameAndStyle(draft, set);
  // The stage follows the bottlings until it's picked by hand.
  const guess = stageFor(plan.entries, racked, plan.done);
  const status = draft.status ?? guess.status;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Every entry as it would be saved, to show it with the timeline's own titles and values.
  const shown = useMemo(() => {
    const all = buildImport(plan, { ...choicesFrom(plan, draft), entryKeys: new Set(plan.entries.map((e) => e.key)), lines: plan.lines }, library, new Date().toISOString(), newId);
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
  const inBottles = bottleTotals(plan, draft);
  const bottles = toCellar ? inBottles.left : 0;
  const rackings = kept.filter((e) => e.bottles?.some((b) => racked.has(b.key) && !splitOf(plan, draft)?.bottleKeys.includes(b.key))).length;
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
  const split = splitOf(plan, draft);
  // The latest on top, as on a batch's timeline. The vessels of a split are its parts instead.
  const bottlings = bottlingsOf(kept)
    .filter(({ bottles: b }) => !split?.bottleKeys.includes(b.key))
    .reverse();
  const facts = [`Started ${fmtDate(plan.startDate)}`, og && ticked.has(og.key) ? `OG ${fmtSG(og.value!)}` : '', bottled ? `Bottled ${fmtDate(bottled.date)}` : ''].filter(Boolean).join(' · ');
  const duplicate = alreadyHave(existing, draft.name, plan.startDate);

  const flip = (set: Set<string>, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };
  const days = groupByDay([...plan.entries].reverse());

  const save = async () => {
    const wrong = picksError(draft);
    if (wrong) return setError(wrong);
    setSaving(true);
    try {
      await onSubmit(draft);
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
      {head}

      <Field label="Name">
        <input type="text" value={draft.name} onChange={(e) => naming.onName(e.target.value)} />
      </Field>
      <IconPicker icon={draft.icon} extraIcons={draft.extraIcons} color={draft.color} onChange={naming.onIcon} />
      <div className="form-pair">
        <TypeField value={draft.beverageType} onChange={naming.onType} />
        <StyleField value={draft.style} type={draft.beverageType} onChange={naming.onStyle} />
      </div>
      <div className="form-pair">
        <Field label="Stage" hint={split ? 'Split: each part gets a stage of its own.' : status === guess.status ? `${statusName(guess.status)}, because ${guess.statusReason}.` : undefined}>
          <select value={split ? 'split' : status} disabled={!!split} onChange={(e) => set({ status: e.target.value as BatchStatus })}>
            {split && <option value="split">Split</option>}
            {BATCH_STATUSES.filter((s) => s.id !== 'split' && s.id !== 'planned').map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <UnitField label="Volume" value={volume} hint={plan.volumeL == null ? 'Not in the file' : `From ${plan.source}`} onChange={(v) => set({ volume: v })} unit={volumeUnit} units={VOLUME_UNITS} onUnit={(u) => set({ volumeUnit: u })} />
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
          {split && <li>Splits into {split.parts.length}</li>}
          {plan.notes && <li>Batch notes</li>}
          {plan.reminders.length > 0 && <li>{plural(plan.reminders.length, 'reminder')}</li>}
          {photos > 0 && <li className="import-tally-photo">{plural(photos, 'photo')}: caption only</li>}
        </ul>
      </section>

      {photos > 0 && (
        <p className="warning import-photos" role="note">
          <strong>{plural(photos, 'photo')} can't be imported.</strong> {plan.source} keeps photos online, and BrewHive doesn't download from other apps. Their captions come in as notes, and you can add
          the photos to those entries afterwards.
        </p>
      )}
      {splittingOn && plan.split && <SplitCards plan={plan} split={plan.split} draft={draft} onChange={(patch) => set({ split: { ...draft.split, ...patch }, ...(patch.on ? { racked: new Set([...racked, ...plan.split!.bottleKeys]) } : {}) })} titleOf={titleOf} detailOf={detailOf} />}
      {bottlings.length > 0 && (
        <section className="card import-bottlings">
          <div className="card-head">
            <h2>Bottlings</h2>
            {toCellar && inBottles.filled > 0 && (
              <button
                type="button"
                className="link-button"
                onClick={() => set({ left: new Map(inBottles.left ? bottlings.filter(({ bottles: b }) => !racked.has(b.key)).map(({ bottles: b }) => [b.key, 0]) : []) })}
              >
                {inBottles.left ? 'None left' : 'All left'}
              </button>
            )}
          </div>
          <p className="field-hint">
            {toCellar && 'Set how many of each you still have, and where the others went if you remember. '}
            Anything over 1.5 liters starts as Racked.
          </p>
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
                  onChange={() => set({ racked: flip(racked, b.key) })}
                >
                  <option value="bottles">Bottles</option>
                  <option value="racked">Racked</option>
                </select>
                {toCellar && !racked.has(b.key) && (
                  <BottleCount label="Still have" name={`${b.count} × ${b.size}, ${fmtDate(entry.date)}`} value={bottlesLeft(b, left)} max={b.count} of={b.count} onChange={(n) => set({ left: new Map(left).set(b.key, n) })} />
                )}
                {toCellar && !racked.has(b.key) && bottlesLeft(b, left) < b.count && (
                  <WhereTheyWent name={`${b.count} × ${b.size}, ${fmtDate(entry.date)}`} went={bottlesWent(b, left, went)} onChange={(next) => set({ went: new Map(went).set(b.key, next) })} />
                )}
              </li>
            ))}
          </ul>
          {inBottles.filled > 0 && (
            <p className="import-bottles-total" aria-live="polite">
              {toCellar ? `${inBottles.left} of ${plural(inBottles.filled, 'bottle')} ${inBottles.filled === 1 ? 'goes' : 'go'} in the Cellar` : 'None are left in the Cellar, by the switch on the list. They count as filled.'}
            </p>
          )}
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
                <input type="checkbox" name={`entry-${e.key}`} checked={ticked.has(e.key)} onChange={() => setTicked(flip(ticked, e.key))} />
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
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {submit(kept.length)}
        </button>
      </div>
    </form>
  );
}

const statusName = (s: BatchStatus) => BATCH_STATUSES.find((x) => x.id === s)?.label ?? s;

/** "Oct 14", or "3 additions, Oct 14 to Oct 16". */
function datesText(dates: string[]): string {
  if (dates.length === 0) return 'Planned, not added';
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
