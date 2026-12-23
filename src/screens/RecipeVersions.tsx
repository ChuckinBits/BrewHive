// A recipe's versions: the list, one version's sheet, and comparing two side by side.

import { useMemo, useState } from 'react';
import { batches, photos as photoStore, recipes, useQuery, useSettings } from '../db/store.ts';
import type { Batch, Recipe } from '../db/types.ts';
import { ChangeList, NameField } from '../components/Versions.tsx';
import { ShareSheet } from '../components/ShareSheet.tsx';
import { Book } from '../components/Vessels.tsx';
import { ConfirmSheet, RatingBadge, Sheet, TopBar, toast } from '../components/ui.tsx';
import { coverPhoto } from '../lib/photoLinks.ts';
import { toShared } from '../lib/recipeShare.ts';
import { recipeFacts } from '../lib/share.ts';
import { volumeUnitOf } from '../lib/units.ts';
import { fmtDateShort, fmtVolume, plural, toLocalMinute } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import {
  averageRating,
  batchesOfVersion,
  changeSummary,
  compareRows,
  copyOfVersion,
  currentNumber,
  currentOf,
  deleteVersion,
  diffSnapshots,
  hasUnsavedChanges,
  markShared,
  recipeAt,
  renameVersion,
  restoreVersion,
  versionLabel,
  versionOf,
  versionsOf,
} from '../lib/versions.ts';
import { batchSubtitle } from './Batches.tsx';

function useRecipeData(id: string) {
  return useQuery(async () => {
    const recipe = (await recipes.get(id)) ?? null;
    const made = recipe ? (await batches.list()).filter((b) => b.recipeId === id) : [];
    return { recipe, made, photos: await photoStore.list() };
  }, [id]);
}

function Missing({ title }: { title: string }) {
  return (
    <>
      <TopBar title={title} back="/recipes" />
      <p className="notice">This recipe no longer exists.</p>
    </>
  );
}

function BrewedLine({ batch }: { batch: Batch }) {
  return (
    <li>
      <Link to={`/batches/${batch.id}`}>
        <span>{batch.name}</span>
        <span className="muted version-brewed-end">
          {batch.rating != null && <RatingBadge rating={batch.rating} small />}
          {batchSubtitle(batch)}
        </span>
      </Link>
    </li>
  );
}

export function RecipeVersionsScreen({ id }: { id: string }) {
  const settings = useSettings();
  const data = useRecipeData(id);
  const [open, setOpen] = useState<number | null>(null);
  if (!data) return <TopBar title="Versions" back={`/recipes/${id}`} />;
  const { recipe, made } = data;
  if (!recipe) return <Missing title="Versions" />;
  const formatVolume = (l: number | null) => fmtVolume(l, recipe.volumeUnit ?? volumeUnitOf(settings));
  const list = versionsOf(recipe);
  const current = currentNumber(recipe);
  return (
    <>
      <TopBar title="Versions" back={`/recipes/${id}`} />
      <p className="muted versions-sub">{recipe.name}</p>
      {hasUnsavedChanges(recipe) && (
        <p className="warning" role="note">
          The recipe has unsaved changes since v{current}. <Link to={`/recipes/${id}`}>Save or discard them on the recipe.</Link>
        </p>
      )}
      <ul className="version-list">
        {list
          .slice()
          .reverse()
          .map((v) => {
            const i = list.indexOf(v);
            const before = i > 0 ? list[i - 1] : null;
            const what = before ? changeSummary(diffSnapshots(before.snapshot, v.snapshot, formatVolume)) || 'No changes' : recipe.sharedFrom ? 'The first you added' : 'The first recipe';
            const brewed = batchesOfVersion(recipe, v.number, made);
            return (
              <li key={v.number} className={v.number === current ? 'version-card version-current' : 'version-card'}>
                <button type="button" className="version-card-btn" onClick={() => setOpen(v.number)}>
                  <span className="version-card-top">
                    <strong>{versionLabel(v)}</strong>
                    {v.number === current && <span className="version-pill">Current</span>}
                    {v.shared && <span className="version-pill version-pill-quiet">Shared</span>}
                  </span>
                  <span className="version-card-sum">
                    {fmtDateShort(toLocalMinute(v.savedAt))}
                    {v.note ? ` · ${v.note}` : ''} · {what}
                  </span>
                </button>
                {brewed.length > 0 ? (
                  <ul className="link-list version-brewed">
                    {brewed.map((b) => (
                      <BrewedLine key={b.id} batch={b} />
                    ))}
                  </ul>
                ) : (
                  <p className="muted version-brewed-none">Not brewed yet</p>
                )}
              </li>
            );
          })}
      </ul>
      {list.length > 1 && (
        <Link to={`/recipes/${id}/compare`} className="btn btn-block">
          Compare two versions
        </Link>
      )}
      {open != null && versionOf(recipe, open) && <VersionSheet recipe={recipe} number={open} made={made} photos={data.photos} onClose={() => setOpen(null)} />}
    </>
  );
}

function VersionSheet({ recipe, number, made, photos, onClose }: { recipe: Recipe; number: number; made: Batch[]; photos: Awaited<ReturnType<typeof photoStore.list>>; onClose: () => void }) {
  const settings = useSettings();
  const version = versionOf(recipe, number)!;
  const current = currentOf(recipe);
  const isCurrent = number === current.number;
  const formatVolume = (l: number | null) => fmtVolume(l, recipe.volumeUnit ?? volumeUnitOf(settings));
  const brewed = batchesOfVersion(recipe, number, made);
  const rating = averageRating(brewed);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(version.name);
  const [confirm, setConfirm] = useState<'restore' | 'delete' | null>(null);
  const [sharing, setSharing] = useState(false);
  const at = recipeAt(recipe, number);
  const facts = useMemo(() => recipeFacts(at, at.batchSizeL != null ? fmtVolume(at.batchSizeL, at.volumeUnit ?? volumeUnitOf(settings)) : ''), [at, settings]);

  if (sharing) {
    const cover = coverPhoto(recipe, photos);
    return (
      <ShareSheet
        facts={facts}
        art={<Book icon={recipe.icon} extraIcons={recipe.extraIcons} color={recipe.color} size={132} />}
        photos={cover ? [cover] : []}
        color={recipe.color}
        recipe={(choices) => toShared(at, version, choices)}
        shareId={recipe.shareId}
        author={recipe.sharedFrom?.by}
        owner={{ kind: 'recipe', id: recipe.id, links: recipe.shortLinks ?? [] }}
        onShared={async (shareId) => {
          const fresh = await recipes.get(recipe.id);
          if (fresh) await recipes.save({ ...markShared(fresh, number), shareId: fresh.shareId ?? shareId });
        }}
        onClose={onClose}
      />
    );
  }

  const brewedText = brewed.length ? `brewed ${brewed.length === 1 ? 'once' : `${brewed.length} times`}: ${brewed.map((b) => b.name).join(', ')}${rating != null ? `, rated ${rating}` : ''}` : 'not brewed yet';
  const deleteMessage = [
    `v${number} will be deleted. The list keeps its numbers, so the others don't change.`,
    brewed.length ? `${plural(brewed.length, 'batch was', 'batches were')} brewed from it: ${brewed.map((b) => b.name).join(', ')}. ${brewed.length === 1 ? 'It keeps' : 'They keep'} everything; ${brewed.length === 1 ? 'it' : 'they'}’ll just no longer link to it.` : '',
    version.shared ? 'You shared it. Deleting it here doesn’t remove the copies others have.' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <Sheet title={versionLabel(version)} onClose={onClose}>
        <div className="form">
          <p className="muted">
            Saved {fmtDateShort(toLocalMinute(version.savedAt))}
            {version.note ? ` · ${version.note}` : ''} · {brewedText}
          </p>
          {isCurrent ? (
            <p className="notice-inline">This is the current version.</p>
          ) : (
            <>
              <h3 className="stage-divider">Compared to v{current.number} (current)</h3>
              <ChangeList changes={diffSnapshots(current.snapshot, version.snapshot, formatVolume)} />
            </>
          )}
          {renaming ? (
            <form
              className="form"
              onSubmit={async (e) => {
                e.preventDefault();
                await recipes.save(renameVersion(recipe, number, name));
                toast(name.trim() ? `Renamed ${name.trim()}` : 'Name removed');
                setRenaming(false);
              }}
            >
              <NameField value={name} onChange={setName} autoFocus />
              <button type="submit" className="btn btn-primary btn-block">
                Save name
              </button>
            </form>
          ) : (
            <div className="version-actions">
              <Link to={`/batches/new?recipe=${recipe.id}&version=${number}`} className="btn btn-primary btn-block" aria-label={`Start a batch from version ${number}`}>
                Start a batch from v{number}
              </Link>
              <button type="button" className="btn btn-block" onClick={() => setSharing(true)}>
                Share this version
              </button>
              <div className="button-row">
                {!isCurrent && !recipe.sharedFrom && (
                  <button type="button" className="btn" onClick={() => setConfirm('restore')}>
                    Restore
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    const copy = await recipes.save(copyOfVersion(recipe, number));
                    toast('Copy made');
                    navigate(`/recipes/${copy.id}`);
                  }}
                >
                  Make a copy
                </button>
              </div>
              <div className="button-row">
                {!recipe.sharedFrom && (
                  <button type="button" className="btn" onClick={() => setRenaming(true)}>
                    Rename
                  </button>
                )}
                {!isCurrent && (
                  <button type="button" className="btn btn-danger-quiet" onClick={() => setConfirm('delete')}>
                    Delete
                  </button>
                )}
              </div>
              {!isCurrent && !recipe.sharedFrom && <p className="field-hint">Restore adds a new version, a copy of this one. Nothing is lost.</p>}
            </div>
          )}
        </div>
      </Sheet>
      {confirm === 'restore' && (
        <ConfirmSheet
          title={`Restore v${number}?`}
          message={`This adds v${Math.max(...versionsOf(recipe).map((v) => v.number)) + 1}, a copy of v${number}, and makes it current. Every version stays.${hasUnsavedChanges(recipe) ? ' Your unsaved changes on the recipe are replaced.' : ''}`}
          confirmLabel="Restore"
          tone="normal"
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            const next = await recipes.save(restoreVersion(recipe, number));
            toast(`Restored as v${currentNumber(next)}`);
            navigate(`/recipes/${recipe.id}`);
          }}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmSheet
          title={`Delete v${number}?`}
          message={deleteMessage}
          confirmLabel={`Delete v${number}`}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            await recipes.save(deleteVersion(recipe, number));
            toast(`v${number} deleted`);
            onClose();
          }}
        />
      )}
    </>
  );
}

export function RecipeCompareScreen({ id, a, b }: { id: string; a?: string | null; b?: string | null }) {
  const settings = useSettings();
  const data = useRecipeData(id);
  const [left, setLeft] = useState<number | null>(a ? Number(a) : null);
  const [right, setRight] = useState<number | null>(b ? Number(b) : null);
  const [all, setAll] = useState(false);
  if (!data) return <TopBar title="Compare" back={`/recipes/${id}/versions`} />;
  const { recipe, made } = data;
  if (!recipe) return <Missing title="Compare" />;
  const list = versionsOf(recipe);
  const current = currentNumber(recipe);
  const vb = versionOf(recipe, right ?? current) ?? currentOf(recipe);
  const earlier = list.filter((v) => v.number !== vb.number);
  const va = versionOf(recipe, left ?? earlier.at(-1)?.number ?? vb.number) ?? vb;
  const formatVolume = (l: number | null) => fmtVolume(l, recipe.volumeUnit ?? volumeUnitOf(settings));
  const rows = compareRows(va.snapshot, vb.snapshot, formatVolume);
  const shown = all ? rows : rows.filter((r) => !r.same);
  const brewed = (n: number) => batchesOfVersion(recipe, n, made);
  const pick = (label: string, value: number, set: (n: number) => void) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <select name={label === 'Version' ? 'compare-a' : 'compare-b'} value={value} onChange={(e) => set(Number(e.target.value))}>
        {list.map((v) => (
          <option key={v.number} value={v.number}>
            {versionLabel(v)}
            {v.number === current ? ' (current)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
  const ratingText = (n: number) => {
    const r = averageRating(brewed(n));
    return r == null ? 'Not rated' : `${r}`;
  };
  return (
    <>
      <TopBar title="Compare" back={`/recipes/${id}/versions`} />
      <div className="compare-picks">
        {pick('Version', va.number, setLeft)}
        {pick('With', vb.number, setRight)}
      </div>
      <section className="card">
        {shown.length === 0 ? (
          <p className="muted">{va.number === vb.number ? 'Pick two different versions.' : 'These two versions are the same.'}</p>
        ) : (
          <table className="compare-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="visually-hidden">What</span>
                </th>
                <th scope="col">{versionLabel(va)}</th>
                <th scope="col">{versionLabel(vb)}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i} className={r.same ? '' : 'compare-diff'}>
                  <th scope="row">{r.label}</th>
                  <td>{r.a}</td>
                  <td>{r.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        <h2>How they brewed</h2>
        <table className="compare-table">
          <tbody>
            <tr>
              <th scope="row">Batches</th>
              <td>{brewed(va.number).map((x) => x.name).join(', ') || 'None yet'}</td>
              <td>{brewed(vb.number).map((x) => x.name).join(', ') || 'None yet'}</td>
            </tr>
            <tr>
              <th scope="row">Rating</th>
              <td>{ratingText(va.number)}</td>
              <td>{ratingText(vb.number)}</td>
            </tr>
          </tbody>
        </table>
      </section>
      <label className="check-field">
        <input name="compare-all" type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show everything, not only differences
      </label>
    </>
  );
}
