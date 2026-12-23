// "Save as recipe" and "Update recipe" on the batch page.

import { useState } from 'react';
import { volumeUnitOf } from '../lib/units.ts';
import { batches, ingredients as libraryStore, photos as photoStore, recipes, useFeature, useQuery } from '../db/store.ts';
import { draftSteps } from '../lib/draftSteps.ts';
import { entryCategory } from '../screens/batch/entries.ts';
import type { Batch, BatchEvent, Recipe, Settings } from '../db/types.ts';
import { fmtVolume, plural } from '../lib/format.ts';
import { applyRecipeChanges, otherBatchesFrom, recipeChanges, recipeFieldsFromBatch, suggestRecipeName, type RecipeChange } from '../lib/recipeFromBatch.ts';
import { makeMine } from '../lib/recipeShare.ts';
import { navigate } from '../lib/router.tsx';
import { Field, Segmented, Sheet, toast } from './ui.tsx';

interface Props {
  batch: Batch;
  events: BatchEvent[];
  /** The batch's recipe, or null when it has none (or it was deleted). */
  recipe: Recipe | null;
  settings: Settings;
  onClose: () => void;
}

export function RecipeSheet({ batch, events, recipe, settings, onClose }: Props) {
  // With a recipe the sheet starts as an update; "Save as a new recipe" switches it. Someone else's
  // recipe stays as they wrote it, so a batch of it always saves as a new one, based on theirs.
  const theirs = recipe?.sharedFrom ? recipe : null;
  const [mode, setMode] = useState<'new' | 'update'>(recipe && !theirs ? 'update' : 'new');
  const [name, setName] = useState(suggestRecipeName(batch.name));
  const [error, setError] = useState('');
  // Changes you unticked in Update recipe; everything else is applied.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const allBatches = useQuery(() => batches.list()) ?? [];
  const allPhotos = useQuery(() => photoStore.list()) ?? [];
  const library = useQuery(() => libraryStore.list()) ?? [];
  const versionsOn = useFeature('versions');
  // Steps drafted from the batch's timeline, if asked for, with days and notes or without: added to the recipe's steps, or in their place.
  const [drafting, setDrafting] = useState(false);
  const [withNotes, setWithNotes] = useState(false);
  const [withDays, setWithDays] = useState(false);
  const [stepMode, setStepMode] = useState<'add' | 'replace'>('add');
  const fields = recipeFieldsFromBatch(batch, events);
  const changes = mode === 'update' && recipe ? recipeChanges(recipe, fields, (l) => fmtVolume(l, volumeUnitOf(settings))) : null;
  // The ingredients the recipe will have, unticked changes left out: the drafted steps leave their amounts to them.
  const listed = recipe && changes ? applyRecipeChanges(recipe, fields, new Set(changes.ingredients.map((c) => c.key).filter((k) => !skipped.has(k)))).ingredients : fields.ingredients;
  const drafted = drafting ? draftSteps(batch, events, { notes: withNotes, days: withDays, listed, categoryOf: (e) => entryCategory(e, library) }) : [];
  const stepsSection = (existing: string[]) => (
    <div className="change-list">
      <h3 className="stage-divider">Steps</h3>
      <label className="check-field">
        <input name="draft-steps" type="checkbox" checked={drafting} onChange={(e) => setDrafting(e.target.checked)} />
        Draft steps from this batch’s timeline
      </label>
      {drafting && (
        <>
          <label className="check-field">
            <input name="draft-notes" type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />
            Include notes
          </label>
          <label className="check-field">
            <input name="draft-days" type="checkbox" checked={withDays} onChange={(e) => setWithDays(e.target.checked)} />
            Include days
          </label>
          {drafted.length > 0 ? (
            <ol className="drafted-steps">
              {drafted.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          ) : (
            <p className="field-hint">Nothing on the timeline makes a step yet: additions, racking, stage changes and the like do.</p>
          )}
          {existing.length > 0 && drafted.length > 0 && (
            <Segmented
              label="Steps"
              value={stepMode}
              options={[
                { id: 'add', label: 'Add to the steps' },
                { id: 'replace', label: 'Replace them' },
              ]}
              onChange={setStepMode}
            />
          )}
          {drafted.length > 0 && <p className="field-hint">You can edit them on the recipe afterwards.</p>}
        </>
      )}
    </div>
  );
  const stepsAfter = (existing: string[]) => (drafted.length === 0 ? existing : stepMode === 'replace' || existing.length === 0 ? drafted : [...existing, ...drafted]);
  // The batch's cover goes with it: the same photo, so its position comes too.
  const cover = batch.coverPhotoId ? (allPhotos.find((p) => p.id === batch.coverPhotoId && !p.deletedAt && p.bytes > 0) ?? null) : null;

  const stamp = { updatedFromBatchId: batch.id, updatedFromAt: new Date().toISOString() };

  const saveNew = async () => {
    if (!name.trim()) return setError('Give the recipe a name.');
    // The recipe starts with the batch's rating (fields.rating).
    const saved = await recipes.save({ ...fields, ...stamp, name: name.trim(), steps: stepsAfter([]), notes: batch.notes, isPublished: false, coverPhotoId: cover?.id ?? null, ...(theirs ? { basedOn: makeMine(theirs, batch.recipeVersion ?? undefined).basedOn } : {}) });
    await batches.save({ ...batch, recipeId: saved.id, recipeVersion: 1 });
    toast('Saved as a recipe');
    onClose();
    navigate(`/recipes/${saved.id}`);
  };

  if (recipe && changes) {
    const recipeCover = recipe.coverPhotoId ? (allPhotos.find((p) => p.id === recipe.coverPhotoId && !p.deletedAt && p.bytes > 0) ?? null) : null;
    if (cover && recipe.coverPhotoId !== cover.id) changes.fields.push({ key: 'cover', label: recipeCover ? 'Cover photo → this batch’s cover' : 'Cover photo: this batch’s cover' });
    // No cover on the batch, but the recipe's is one of its photos (as when the batch's cover was
    // just removed): the recipe's can go too, to match. A cover from elsewhere is left alone.
    if (!cover && recipeCover?.batchId === batch.id) changes.fields.push({ key: 'cover', label: 'Remove the cover photo' });
    const newSteps = stepsAfter(recipe.steps);
    const stepsChange = newSteps.join('\n') !== recipe.steps.join('\n');
    const upToDate = changes.fields.length === 0 && changes.ingredients.length === 0 && !stepsChange;
    const others = otherBatchesFrom(recipe.id, allBatches, batch.id);
    const all = [...changes.fields, ...changes.ingredients];
    const picked = new Set(all.map((c) => c.key).filter((k) => !skipped.has(k)));
    const update = async () => {
      if (picked.size === 0 && !stepsChange) return setError('Tick at least one change, or close this to leave the recipe as it is.');
      // Name, notes and steps stay as they are on the recipe, and so does anything unticked.
      const withCover = picked.has('cover');
      await recipes.save({ ...applyRecipeChanges(recipe, fields, picked), ...stamp, ...(withCover ? { coverPhotoId: cover?.id ?? null } : {}), steps: newSteps });
      // A photo taken for the recipe's old cover stays, to pick again in its Cover photo.
      toast(picked.size === all.length || picked.size === 0 ? 'Recipe updated' : `Recipe updated with ${plural(picked.size, 'change', 'changes')}`);
      onClose();
    };
    const toggle = (key: string, on: boolean) => {
      setError('');
      setSkipped((s) => {
        const n = new Set(s);
        if (on) n.delete(key);
        else n.add(key);
        return n;
      });
    };
    const pickList = (items: RecipeChange[]) => (
      <ul className="change-picks">
        {items.map((c) => (
          <li key={c.key}>
            <label className="check-field">
              <input name="include" type="checkbox" checked={!skipped.has(c.key)} onChange={(e) => toggle(c.key, e.target.checked)} />
              {c.label}
            </label>
          </li>
        ))}
      </ul>
    );
    return (
      <Sheet title="Update recipe" onClose={onClose}>
        <div className="form">
          <p>
            Update <strong>{recipe.name}</strong> to match this batch.
          </p>
          {all.length === 0 ? (
            <p className="notice-inline">The recipe already matches this batch{stepsChange ? ', apart from the steps' : ''}.</p>
          ) : (
            <div className="change-list">
              <h3 className="stage-divider">What will change</h3>
              <p className="field-hint">Untick anything you want to leave as it is on the recipe.</p>
              {changes.fields.length > 0 && pickList(changes.fields)}
              {changes.fields.length > 0 && changes.ingredients.length > 0 && <h4 className="change-group">Ingredients</h4>}
              {changes.ingredients.length > 0 && pickList(changes.ingredients)}
              <p className="field-hint">The recipe's name and notes stay as they are{batch.rating == null ? ', and so does its rating, since this batch isn\'t rated' : ''}.</p>
            </div>
          )}
          {stepsSection(recipe.steps)}
          {versionsOn && !upToDate && <p className="field-hint">These become unsaved changes on the recipe, ready to save as a version.</p>}
          {others.length > 0 && !upToDate && (
            <p className="warning" role="note">
              {plural(others.length, 'other batch', 'other batches')} {others.length === 1 ? 'was' : 'were'} started from this recipe:{' '}
              {others.map((b) => b.name).join(', ')}. {others.length === 1 ? 'It keeps' : 'They keep'} {others.length === 1 ? 'its' : 'their'} own
              ingredients; only the recipe changes.
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={upToDate} onClick={() => void update()}>
            {upToDate || picked.size === all.length || all.length === 0 ? 'Update recipe' : `Update recipe with ${plural(picked.size, 'change', 'changes')}`}
          </button>
          <button type="button" className="btn btn-block" onClick={() => setMode('new')}>
            Save as a new recipe instead
          </button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="Save as recipe" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveNew();
        }}
      >
        <p className="muted">Saves this batch's style, size, gravities, ingredients with their stages, icon, color{cover ? ', rating and cover photo' : ' and rating'} as a recipe you can brew again.</p>
        <Field label="Recipe name">
          <input type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
        </Field>
        {recipe && <p className="field-hint">This batch will then belong to the new recipe. {recipe.name} stays as it is{theirs ? `, as ${theirs.sharedFrom?.by || 'its author'} wrote it, and yours says it’s based on it` : ''}.</p>}
        {stepsSection([])}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          Save recipe
        </button>
      </form>
    </Sheet>
  );
}
