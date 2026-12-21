// Recipe versions on the recipe page: the version tag, the unsaved changes banner and its sheets.

import { useState } from 'react';
import type { Batch, Recipe } from '../db/types.ts';
import { recipes } from '../db/store.ts';
import { plural } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import {
  VERSION_NAME_MAX,
  changeSummary,
  currentOf,
  diffSnapshots,
  discardChanges,
  lockedBecause,
  saveAsNewVersion,
  saveIntoCurrent,
  snapshotOf,
  versionLabel,
  versionLabelLong,
  versionsOf,
  type VersionChange,
} from '../lib/versions.ts';
import { ConfirmSheet, Field, Sheet, toast } from './ui.tsx';

/** The color-coded list of changes: + added, − removed, ~ changed. */
export function ChangeList({ changes }: { changes: VersionChange[] }) {
  if (!changes.length) return <p className="notice-inline">No differences in ingredients, steps, targets, batch size or age.</p>;
  return (
    <ul className="version-diff">
      {changes.map((c, i) => (
        <li key={i} className={`diff-${c.kind}`}>
          <b aria-hidden="true">{c.kind === 'add' ? '+' : c.kind === 'remove' ? '−' : '~'}</b>
          <span>
            <span className="visually-hidden">{c.kind === 'add' ? 'Added: ' : c.kind === 'remove' ? 'Removed: ' : 'Changed: '}</span>
            {c.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Version 2 · Sweeter · 3 versions ›", linking to the versions list. */
export function VersionTag({ recipe }: { recipe: Recipe }) {
  const count = versionsOf(recipe).length;
  return (
    <p className="hero-version">
      <Link to={`/recipes/${recipe.id}/versions`} className="version-tag" aria-label={`${versionLabelLong(currentOf(recipe))}, ${plural(count, 'version', 'versions')}`}>
        {versionLabel(currentOf(recipe))}
        <span> · {plural(count, 'version', 'versions')} ›</span>
      </Link>
    </p>
  );
}

interface BannerProps {
  recipe: Recipe;
  /** Batches from this recipe: a version brewed from can't take changes. */
  made: Batch[];
  formatVolume: (liters: number | null) => string;
}

/** Shown when ingredients, steps, targets, batch size or age differ from the current version. */
export function ChangesBanner({ recipe, made, formatVolume }: BannerProps) {
  const [naming, setNaming] = useState(false);
  const [seeing, setSeeing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const current = currentOf(recipe);
  const changes = diffSnapshots(current.snapshot, snapshotOf(recipe), formatVolume);
  const locked = lockedBecause(recipe, made);
  const next = Math.max(...versionsOf(recipe).map((v) => v.number)) + 1;
  const saveInto = async () => {
    await recipes.save(saveIntoCurrent(recipe));
    toast(`Saved to v${current.number}`);
  };
  return (
    <section className="version-banner" aria-label="Unsaved changes">
      <h2>{locked ? `Unsaved changes since v${current.number}` : `Unsaved changes to v${current.number}`}</h2>
      <p className="version-banner-summary">{changeSummary(changes)}</p>
      {locked && <p className="version-banner-why">{lockedText(current.number, locked)}</p>}
      <div className="version-banner-buttons">
        {!locked && (
          <button type="button" className="btn btn-primary btn-small" aria-label={`Save to version ${current.number}`} onClick={() => void saveInto()}>
            Save to v{current.number}
          </button>
        )}
        <button type="button" className={locked ? 'btn btn-primary btn-small' : 'btn btn-small'} aria-label={`Save as version ${next}`} onClick={() => setNaming(true)}>
          Save as v{next}
        </button>
        <button type="button" className="btn btn-small" onClick={() => setSeeing(true)}>
          See changes
        </button>
        <button type="button" className="btn btn-small" onClick={() => setDiscarding(true)}>
          Discard
        </button>
      </div>
      {naming && <SaveVersionSheet recipe={recipe} changes={changes} onClose={() => setNaming(false)} onSaved={() => setNaming(false)} />}
      {seeing && (
        <Sheet title={`Changes since v${current.number}`} onClose={() => setSeeing(false)}>
          <ChangeList changes={changes} />
        </Sheet>
      )}
      {discarding && (
        <ConfirmSheet
          title="Discard these changes?"
          message={`Ingredients, steps, targets, batch size and age go back to v${current.number}.`}
          confirmLabel="Discard changes"
          onClose={() => setDiscarding(false)}
          onConfirm={async () => {
            await recipes.save(discardChanges(recipe));
            setDiscarding(false);
            toast(`Back to v${current.number}`);
          }}
        />
      )}
    </section>
  );
}

export function lockedText(number: number, locked: { batches: Batch[]; shared: boolean }): string {
  if (locked.batches.length) {
    const names = locked.batches.map((b) => b.name);
    const list = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${plural(names.length - 2, 'more')}` : names.join(' and ');
    return `v${number} was brewed in ${list}, so changes become a new version.`;
  }
  return `You shared v${number}, so changes become a new version.`;
}

/** Save as version N: what changed, and an optional short name. */
export function SaveVersionSheet({ recipe, changes, onClose, onSaved }: { recipe: Recipe; changes: VersionChange[]; onClose: () => void; onSaved: (saved: Recipe) => void }) {
  const [name, setName] = useState('');
  const current = currentOf(recipe);
  const next = Math.max(...versionsOf(recipe).map((v) => v.number)) + 1;
  const save = async () => {
    const saved = await recipes.save(saveAsNewVersion(recipe, name));
    toast(`Saved as v${next}`);
    onSaved(saved);
  };
  return (
    <Sheet title={`Save as v${next}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3 className="stage-divider">What changed since v{current.number}</h3>
        <ChangeList changes={changes} />
        <NameField value={name} onChange={setName} />
        <button type="submit" className="btn btn-primary btn-block" aria-label={`Save version ${next}`}>
          Save v{next}
        </button>
      </form>
    </Sheet>
  );
}

export function NameField({ value, onChange, autoFocus = false }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <Field label="Name (optional)" hint={`A short label, like Sweeter. Up to ${VERSION_NAME_MAX} characters.`}>
      <input type="text" name="version-name" value={value} maxLength={VERSION_NAME_MAX} placeholder="Like Sweeter" autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/**
 * Starting a batch or sharing with unsaved changes: save them first, so the batch or the share points
 * to a real version. Cancel leaves everything as it was.
 */
export function SaveFirstSheet({ recipe, made, purpose, onDone, onClose }: { recipe: Recipe; made: Batch[]; purpose: 'batch' | 'share'; onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const current = currentOf(recipe);
  const locked = lockedBecause(recipe, made);
  const next = Math.max(...versionsOf(recipe).map((v) => v.number)) + 1;
  const verb = purpose === 'batch' ? 'start' : 'share';
  const saveInto = async () => {
    await recipes.save(saveIntoCurrent(recipe));
    onDone();
  };
  const saveAs = async () => {
    await recipes.save(saveAsNewVersion(recipe, name));
    onDone();
  };
  return (
    <Sheet title="Save your changes first?" onClose={onClose}>
      <div className="form">
        <p>
          {purpose === 'batch' ? 'Every batch points to a real version' : 'What you share is a real version'}
          {locked ? `. ${lockedText(current.number, locked)}` : `. v${current.number} hasn’t been brewed or shared yet, so your changes can go into it.`}
        </p>
        {locked && <NameField value={name} onChange={setName} />}
        {!locked && (
          <button type="button" className="btn btn-primary btn-block" aria-label={`Save to version ${current.number} and ${verb}`} onClick={() => void saveInto()}>
            Save to v{current.number} and {verb}
          </button>
        )}
        <button type="button" className={locked ? 'btn btn-primary btn-block' : 'btn btn-block'} aria-label={`Save as version ${next} and ${verb}`} onClick={() => void saveAs()}>
          Save as v{next} and {verb}
        </button>
        <button type="button" className="btn btn-block" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
