// Importing a whole account from another app: its batches, each ticked unless you already have it, and what
// else comes with them. Tapping one opens the same preview as a single batch's (see Import.tsx).

import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { batches, ingredients, useFeature, useQuery, useSettings } from '../db/store.ts';
import { saveImport, undoImport } from '../db/importBatch.ts';
import { statusLabel, type LibraryIngredient } from '../db/types.ts';
import { Switch, toast } from '../components/ui.tsx';
import { FlavorIcons } from '../icons/FlavorIcon.tsx';
import { Icon } from '../icons/Icon.tsx';
import { splitsOffNote } from '../lib/features.ts';
import { batchAbv } from '../lib/batch.ts';
import { listNames } from '../lib/equipment.ts';
import { fmtDate, fmtPercent, fmtVolume, newId, plural } from '../lib/format.ts';
import { alreadyHave, bottleTotals, choicesFrom, type ImportPicks, type ImportRecords } from '../lib/importing.ts';
import { buildImports, splitOf } from '../lib/importSplit.ts';
import { newIngredients, type AccountPlan } from '../lib/meadcornerAccount.ts';
import { Link, goBack, navigate } from '../lib/router.tsx';

/** The file being imported, and a way to choose another. */
export function ImportFile({ name, detail, source, onOther }: { name: string; detail: string; source: string; onOther: () => void }) {
  return (
    <>
      <div className="import-file">
        <span className="import-file-text">
          <strong>{name}</strong>
          <span className="muted">{detail}</span>
        </span>
        <span className="import-source">{source}</span>
      </div>
      <button type="button" className="link-button import-other" onClick={onOther}>
        Choose another file
      </button>
    </>
  );
}

interface Props {
  account: AccountPlan;
  picks: Map<string, ImportPicks>;
  chosen: Set<string>;
  onChosen: Dispatch<SetStateAction<Set<string>>>;
  toCellar: boolean;
  onToCellar: (on: boolean) => void;
  addIngredients: boolean;
  onAddIngredients: (on: boolean) => void;
  onOtherFile: () => void;
}

/** Batches are saved as if a few seconds apart, oldest first, so each one's records keep their order. */
const APART_MS = 5000;

export function ImportAccount({ account, picks, chosen, onChosen, toCellar, onToCellar, addIngredients, onAddIngredients, onOtherFile }: Props) {
  const existing = useQuery(() => batches.list()) ?? [];
  const library = useQuery(() => ingredients.list());
  const settings = useSettings();
  const splittingOn = useFeature('splitting');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const own = library ? newIngredients(account.ingredients, library) : [];
  // Each batch as it would be saved (with its parts, if it's split), for its line in the list and the totals.
  const records = useMemo(() => new Map(account.batches.map((b) => [b.id, buildImports(b, choicesFrom(b, picks.get(b.id)!), [], new Date().toISOString(), newId)])), [account, picks]);
  const kept = account.batches.filter((b) => chosen.has(b.id));
  const total = (of: (r: ImportRecords) => number) => kept.reduce((sum, b) => sum + records.get(b.id)!.reduce((s, r) => s + of(r), 0), 0);
  const entries = kept.reduce((sum, b) => sum + picks.get(b.id)!.entryKeys.size, 0);
  const bottles = total((r) => r.cellar.reduce((sum, c) => sum + c.count, 0));
  const photos = total((r) => r.events.filter((e) => e.photoMissing).length);
  const reminders = total((r) => r.reminders.length);
  const thinned = kept.reduce((sum, b) => sum + b.thinned, 0);
  const skipped = kept.reduce((sum, b) => sum + b.skipped, 0);
  const splits = kept.filter((b) => b.split).length;
  const starts = account.batches.map((b) => b.startDate).sort();

  const toggle = (id: string) =>
    onChosen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const now = Date.now();
      const stamp = new Date(now).toISOString();
      const added: LibraryIngredient[] = addIngredients ? own.map((i) => ({ ...i, id: newId(), createdAt: stamp, updatedAt: stamp, deletedAt: null })) : [];
      const all = [...(await ingredients.list()), ...added];
      const oldestFirst = [...kept].reverse();
      const imports = oldestFirst.flatMap((b, i) => buildImports(b, { ...choicesFrom(b, picks.get(b.id)!), toCellar }, all, new Date(now - (oldestFirst.length - i) * APART_MS).toISOString(), newId));
      await saveImport(imports, added);
      navigate('/', { replace: true });
      toast(`Imported ${plural(kept.length, 'batch', 'batches')}`, {
        label: 'Undo',
        run: () => void undoImport(imports, added).then(() => toast('Import undone')),
      });
    } catch (e) {
      console.error(e);
      setSaving(false);
      setError('Nothing was saved. If the device is low on space, free some up and try again.');
    }
  };

  return (
    <div className="form import-form">
      <ImportFile name={account.fileName} detail={`${plural(account.batches.length, 'batch', 'batches')} · started ${fmtDate(starts[0])} to ${fmtDate(starts[starts.length - 1])}`} source="MeadCorner" onOther={onOtherFile} />

      <section className="card import-summary" aria-label="What will be imported">
        <h2>What will be imported</h2>
        <ul className="import-tally">
          <li className={kept.length ? undefined : 'import-none'}>{plural(kept.length, 'batch', 'batches')}</li>
          {entries > 0 && <li>{plural(entries, 'entry', 'entries')}</li>}
          {toCellar && bottles > 0 && <li>{plural(bottles, 'bottle')} to the Cellar</li>}
          {reminders > 0 && <li>{plural(reminders, 'reminder')}</li>}
          {addIngredients && own.length > 0 && <li>{plural(own.length, 'ingredient')} for your list</li>}
          {photos > 0 && <li className="import-tally-photo">{plural(photos, 'photo')}: caption only</li>}
        </ul>
      </section>

      {photos > 0 && <p className="field-hint">MeadCorner keeps photos online, where BrewHive can't download them. You can add them to their entries afterwards.</p>}
      {!splittingOn && splits > 0 && <p className="field-hint import-split-off">{splitsOffNote(settings, `${plural(splits, 'batch', 'batches')} ${splits === 1 ? 'looks' : 'look'} like ${splits === 1 ? 'it was' : 'they were'} split. ${splits === 1 ? 'It comes in' : 'Each comes in'}`)}</p>}
      {thinned > 0 && <p className="field-hint">Each hydrometer's first reading comes in, then its last one each day. {thinned.toLocaleString()} in between {thinned === 1 ? 'is' : 'are'} left out.</p>}
      {skipped > 0 && <p className="field-hint">{plural(skipped, 'entry', 'entries')} couldn't be read, such as a reading with no value, and {skipped === 1 ? 'is' : 'are'} left out.</p>}

      <section className="card import-batches">
        <div className="card-head">
          <h2>Batches</h2>
          <button type="button" className="link-button" onClick={() => onChosen(new Set(chosen.size ? [] : account.batches.map((b) => b.id)))}>
            {chosen.size ? 'Unselect all' : 'Select all'}
          </button>
        </div>
        <p className="field-hint">Tap a batch to see or change what comes in.</p>
        <ul>
          {account.batches.map((b) => {
            const pick = picks.get(b.id)!;
            const [{ batch, events }] = records.get(b.id)!;
            const split = splitOf(b, pick);
            const abv = batchAbv(batch, events);
            const inBottles = bottleTotals(b, pick);
            return (
              <li key={b.id} className="import-batch">
                <input type="checkbox" name={`import-${b.id}`} aria-label={`Import ${pick.name}`} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <Link to={`/import/${b.id}`} className="import-batch-link">
                  <span className="icon-tile">
                    <FlavorIcons icons={[batch.icon, ...(batch.extraIcons ?? [])]} size={28} />
                  </span>
                  <span className="import-batch-text">
                    <strong>
                      {batch.name}
                      {alreadyHave(existing, batch.name, batch.startDate) && <span className="import-chip">Already in BrewHive</span>}
                    </strong>
                    <span className="muted">
                      {[fmtDate(batch.startDate), batch.volumeL == null ? '' : fmtVolume(batch.volumeL, batch.volumeUnit ?? 'gal'), abv == null ? '' : fmtPercent(abv), split ? '' : statusLabel(batch.status)].filter(Boolean).join(' · ')}
                    </span>
                    {split && <span className="import-batch-left">Splits into {split.named ? listNames(split.parts.map((x) => x.tag)) : split.parts.length}</span>}
                    {toCellar && inBottles.left < inBottles.filled && (
                      <span className="import-batch-left">
                        {inBottles.left || 'None'} of {plural(inBottles.filled, 'bottle')} left
                      </span>
                    )}
                  </span>
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {(bottles > 0 || own.length > 0) && (
        <section className="card">
          {bottles > 0 && <Switch label="Add bottles to the Cellar" hint="Turn off if they're all gone. They still count as filled in Statistics. Tap a batch to say how many are left, and where the others went." on={toCellar} onChange={onToCellar} />}
          {own.length > 0 && (
            <Switch label={`Add ${plural(own.length, 'custom ingredient')}`} hint="To your ingredients, with their category. Any you already have are left alone." on={addIngredients} onChange={onAddIngredients} />
          )}
        </section>
      )}

      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="button" className="btn" onClick={() => goBack('/batches/new')}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={saving || kept.length === 0 || !library} onClick={() => void save()}>
          Import {plural(kept.length, 'batch', 'batches')}
        </button>
      </div>
    </div>
  );
}
