// Recipes: the list, one recipe, and the recipe form.

import { useEffect, useMemo, useState } from 'react';
import { volumeUnitOf } from '../lib/units.ts';
import { batches, loadSettings, photos, recipes, releasePhotos, useFeature, usePrefs, useQuery, useSettings } from '../db/store.ts';
import { ChangesBanner, SaveFirstSheet, VersionTag } from '../components/Versions.tsx';
import { currentOf, hasUnsavedChanges, markShared, pinVersion } from '../lib/versions.ts';
import { coverChoices, coverPhoto } from '../lib/photoLinks.ts';
import { CoverSheet } from '../components/CoverSheet.tsx';
import { BEVERAGE_TYPES, type AgeUnit, type BeverageType, type IngredientLine, type Recipe, type Settings, type TargetMode, type VolumeUnit } from '../db/types.ts';
import { IconPicker } from '../components/IconPicker.tsx';
import { TargetField, ogSuggestion, suggestedOg, targetError, targetValues } from '../components/TargetField.tsx';
import { StyleField, useNameAndStyle } from '../components/StyleField.tsx';
import { EditableIngredients, IngredientSheet, IngredientsByStage } from '../components/StagedIngredients.tsx';
import { CostCard } from '../components/CostCard.tsx';
import { CloudLinksRow, linksStayText } from '../components/CloudLinks.tsx';
import { countLinks } from '../lib/shortLink.ts';
import { ShareSheet } from '../components/ShareSheet.tsx';
import { MakeMineSheet, RecipeNotesSheet } from '../components/MineSheet.tsx';
import { toShared } from '../lib/recipeShare.ts';
import { fmtAgeFor, recipeFacts } from '../lib/share.ts';
import { cleanIngredients } from '../lib/stages.ts';
import { Collection, SortSelect, ViewToggle, byRating, type ShelfEntry } from '../components/Shelf.tsx';
import { Book } from '../components/Vessels.tsx';
import { ConfirmSheet, EmptyState, Fab, Field, RatingBadge, RatingCard, Stat, TopBar, UnitField, VOLUME_UNITS, toast } from '../components/ui.tsx';
import { DEFAULT_FLAVOR, getFlavor, iconsOf } from '../icons/FlavorIcon.tsx';
import { Icon } from '../icons/Icon.tsx';
import { L_PER_GAL, abv, withFed } from '../lib/calc.ts';
import { fmtDateShort, fmtFed, fmtPercent, fmtSG, fmtVolume, fmtVolumeBoth, parseNum, plural, volumeFromInput, volumeToInput, toLocalMinute } from '../lib/format.ts';
import { goBack, Link, navigate } from '../lib/router.tsx';
import { batchSubtitle } from './Batches.tsx';

const AGE_UNITS = [
  { id: 'weeks' as const, label: 'wk', name: 'Weeks' },
  { id: 'months' as const, label: 'mo', name: 'Months' },
];

const SORTS = [
  { id: 'name', label: 'Name' },
  { id: 'rating', label: 'Rating' },
  { id: 'newest', label: 'Newest' },
];

/** The ABV the recipe aims for: its target ABV, or what its OG and FG give. */
const estimatedAbv = (recipe: Recipe) =>
  recipe.targetMode === 'abv' && recipe.targetAbv != null ? recipe.targetAbv : recipe.targetOG != null && recipe.targetFG != null ? abv(withFed(recipe.targetOG, recipe.fedPoints), recipe.targetFG) : null;

export function RecipesScreen() {
  const { cloudSharing } = useSettings();
  const { view, sort, setView, setSort } = usePrefs('recipes', 'name');
  const list = useQuery(() => recipes.list());
  const allPhotos = useQuery(() => photos.list()) ?? [];
  if (!list) return <TopBar title="Recipes" />;

  const sorted = [...list].sort((a, b) => {
    if (sort === 'rating') return byRating(a, b);
    if (sort === 'newest') return b.createdAt.localeCompare(a.createdAt);
    return a.name.localeCompare(b.name);
  });

  const items: ShelfEntry[] = sorted.map((recipe) => {
    const est = estimatedAbv(recipe);
    const cover = coverPhoto(recipe, allPhotos);
    return {
      key: recipe.id,
      to: `/recipes/${recipe.id}`,
      visual: <Book icon={recipe.icon} extraIcons={recipe.extraIcons} color={recipe.color} photo={cover} />,
      photo: cover,
      icons: iconsOf(recipe),
      title: recipe.name,
      subtitle: recipe.style || 'Mead',
      meta: est != null ? `~${fmtPercent(est, 0)}` : undefined,
      rating: recipe.rating,
    };
  });

  return (
    <>
      <TopBar title="Recipes">{list.length > 0 && <ViewToggle value={view} onChange={setView} />}</TopBar>
      {list.length === 0 ? (
        <EmptyState art={<Book icon="traditional" color="#E8A33A" size={132} />} title="No recipes yet">
          <p>Save a recipe once, then start a new batch from it with one tap.</p>
          <div className="button-row button-row-center">
            <Link to="/recipes/new" className="btn btn-primary">
              Write a recipe
            </Link>
            <Link to="/recipes/import" className="btn">
              Import a recipe
            </Link>
            {cloudSharing && (
              <Link to="/recipes/public" className="btn">
                Public recipes
              </Link>
            )}
          </div>
        </EmptyState>
      ) : (
        <>
          <div className="toolbar">
            <span className="muted">{plural(list.length, 'recipe')}</span>
            <SortSelect value={sort} options={SORTS} onChange={setSort} />
          </div>
          <div className="recipe-tools">
            <Link to="/recipes/import" className="btn btn-small">
              Import a recipe
            </Link>
            {cloudSharing && (
              <Link to="/recipes/public" className="btn btn-small">
                Public recipes
              </Link>
            )}
          </div>
          <Collection view={view} items={items} />
          <Fab to="/recipes/new" label="New recipe" />
        </>
      )}
    </>
  );
}

export function RecipeDetailScreen({ id }: { id: string }) {
  const settings = useSettings();
  const data = useQuery(async () => {
    const recipe = (await recipes.get(id)) ?? null;
    const made = recipe ? (await batches.list()).filter((b) => b.recipeId === id).sort((a, b) => b.startDate.localeCompare(a.startDate)) : [];
    const source = recipe?.updatedFromBatchId ? ((await batches.get(recipe.updatedFromBatchId)) ?? null) : null;
    const hasOriginal = !!recipe?.basedOn?.recipeId && !!(await recipes.get(recipe.basedOn.recipeId));
    return { recipe, made, source, hasOriginal, photos: await photos.list() };
  }, [id]);
  const [deleting, setDeleting] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Someone else's recipe: Edit and Make it mine offer a copy to change.
  const [mining, setMining] = useState<'copy' | 'edit' | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  // Start a batch or Share with unsaved changes asks to save them first.
  const [saveFirst, setSaveFirst] = useState<'batch' | 'share' | null>(null);
  const versionsOn = useFeature('versions');
  const recipeForShare = data?.recipe ?? null;
  const facts = useMemo(
    () => (recipeForShare ? recipeFacts(recipeForShare, recipeForShare.batchSizeL != null ? fmtVolume(recipeForShare.batchSizeL, recipeForShare.volumeUnit ?? volumeUnitOf(settings)) : '') : null),
    [recipeForShare, settings],
  );

  if (!data) return <TopBar title="Recipe" back="/recipes" />;
  const { recipe } = data;
  if (!recipe) {
    return (
      <>
        <TopBar title="Recipe" back="/recipes" />
        <p className="notice">This recipe no longer exists.</p>
      </>
    );
  }
  const est = estimatedAbv(recipe);
  const unsaved = versionsOn && hasUnsavedChanges(recipe);
  const formatVolume = (l: number | null) => fmtVolume(l, recipe.volumeUnit ?? volumeUnitOf(settings));
  const share = () => (unsaved ? setSaveFirst('share') : setSharing(true));
  // What was shared is a version: it can't take changes any more. With versions off, one is saved first if needed.
  const onShared = async (shareId: string) => {
    const fresh = await recipes.get(recipe.id);
    if (!fresh) return;
    const pinned = pinVersion(fresh, await batches.list(), 'Saved when shared');
    await recipes.save({ ...markShared(pinned.recipe, pinned.number), shareId: fresh.shareId ?? shareId });
  };

  return (
    <>
      <TopBar title={recipe.name} back="/recipes">
        <button type="button" className="icon-btn" aria-label="Share recipe" onClick={share}>
          <Icon name="share" />
        </button>
        <button type="button" className="icon-btn" aria-label="Cover photo" onClick={() => setCoverOpen(true)}>
          <Icon name="camera" />
        </button>
        {recipe.sharedFrom ? (
          <button type="button" className="icon-btn" aria-label="Edit recipe" onClick={() => setMining('edit')}>
            <Icon name="edit" />
          </button>
        ) : (
          <Link to={`/recipes/${recipe.id}/edit`} className="icon-btn" aria-label="Edit recipe">
            <Icon name="edit" />
          </Link>
        )}
      </TopBar>

      <section className="hero">
        <RatingBadge rating={recipe.rating} reserve />
        <button type="button" className="hero-art-btn" aria-label={coverPhoto(recipe, data.photos) ? 'Change cover photo' : 'Add a cover photo'} onClick={() => setCoverOpen(true)}>
          <Book icon={recipe.icon} extraIcons={recipe.extraIcons} color={recipe.color} size={168} photo={coverPhoto(recipe, data.photos)} />
        </button>
        <p className="hero-sub">
          {recipe.style || 'Mead'}
          {recipe.batchSizeL != null && ` · ${fmtVolumeBoth(recipe.batchSizeL, recipe.volumeUnit, volumeUnitOf(settings))}`}
          {recipe.ageFor && ` · Age ${fmtAgeFor(recipe.ageFor)}`}
        </p>
        {recipe.sharedFrom && (
          <p className="hero-note">
            {recipe.sharedFrom.by ? (
              <>
                Shared by <strong>{recipe.sharedFrom.by}</strong>
              </>
            ) : (
              'Shared with you'
            )}{' '}
            · added {fmtDateShort(toLocalMinute(recipe.sharedFrom.addedAt))}
          </p>
        )}
        {versionsOn && <VersionTag recipe={recipe} />}
        {recipe.basedOn && (
          <p className="hero-version">
            Based on {data.hasOriginal ? <Link to={`/recipes/${recipe.basedOn.recipeId}`}>{recipe.basedOn.name}</Link> : recipe.basedOn.name}
            {recipe.basedOn.by ? ` by ${recipe.basedOn.by}` : ''}, v{recipe.basedOn.version}
            {recipe.basedOn.versionName ? ` · ${recipe.basedOn.versionName}` : ''}
          </p>
        )}
        {data.source && recipe.updatedFromAt && (
          <p className="hero-note">
            Updated from <Link to={`/batches/${data.source.id}`}>{data.source.name}</Link> on {fmtDateShort(toLocalMinute(recipe.updatedFromAt))}
          </p>
        )}
        {unsaved ? (
          <button type="button" className="btn btn-primary" onClick={() => setSaveFirst('batch')}>
            <Icon name="batches" size={20} />
            Start a batch
          </button>
        ) : (
          <Link to={`/batches/new?recipe=${recipe.id}`} className="btn btn-primary">
            <Icon name="batches" size={20} />
            Start a batch
          </Link>
        )}
        {recipe.sharedFrom && (
          <button type="button" className="btn" onClick={() => setMining('copy')}>
            Make it mine
          </button>
        )}
      </section>

      {settings.cloudSharing && <CloudLinksRow owner={{ kind: 'recipe', id: recipe.id, links: recipe.shortLinks ?? [] }} name={recipe.name} />}

      {unsaved && <ChangesBanner recipe={recipe} made={data.made} formatVolume={formatVolume} />}

      {recipe.targetMode === 'abv' && recipe.targetAbv != null ? (
        <div className="stats stats-3">
          <Stat label="Target OG" value={fmtSG(recipe.targetOG)} extra={recipe.fedPoints ? `${fmtFed(recipe.fedPoints)} fed` : undefined} />
          <Stat label="Target ABV" value={fmtPercent(recipe.targetAbv)} />
          <Stat label="Finishes ≈" value={recipe.targetOG != null ? fmtSG(withFed(recipe.targetOG, recipe.fedPoints) - recipe.targetAbv / 131.25) : '–'} />
        </div>
      ) : (
        (recipe.targetOG != null || recipe.targetFG != null) && (
          <div className="stats stats-3">
            <Stat label="Target OG" value={fmtSG(recipe.targetOG)} extra={recipe.fedPoints ? `${fmtFed(recipe.fedPoints)} fed` : undefined} />
            <Stat label="Target FG" value={fmtSG(recipe.targetFG)} />
            <Stat label="Est. ABV" value={fmtPercent(est)} />
          </div>
        )
      )}

      <RatingCard value={recipe.rating} name={recipe.name} onChange={(rating) => recipes.save({ ...recipe, rating })} />

      {recipe.ingredients.length > 0 && (
        <section className="card">
          <h2>Ingredients</h2>
          <IngredientsByStage lines={recipe.ingredients} />
        </section>
      )}

      <CostCard lines={recipe.ingredients} volumeL={recipe.batchSizeL} useSaved={false} />

      {recipe.steps.length > 0 && (
        <section className="card">
          <h2>Steps</h2>
          <ol className="steps-list">
            {recipe.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </section>
      )}

      {(recipe.notes || recipe.sharedFrom) && (
        <section className="card">
          <h2>Notes</h2>
          {recipe.notes && <p className="prose">{recipe.notes}</p>}
          {recipe.sharedFrom && (
            <button type="button" className="btn btn-small" onClick={() => setNotesOpen(true)}>
              {recipe.notes ? 'Edit notes' : 'Add notes'}
            </button>
          )}
        </section>
      )}

      {data.made.length > 0 && (
        <section className="card">
          <h2>Batches from this recipe</h2>
          <ul className="link-list">
            {data.made.map((batch) => (
              <li key={batch.id}>
                <Link to={`/batches/${batch.id}`}>
                  <span>{batch.name}</span>
                  <span className="muted">{batchSubtitle(batch)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="button-row">
        <button type="button" className="btn btn-danger-quiet" onClick={() => setDeleting(true)}>
          <Icon name="trash" size={20} />
          Delete
        </button>
      </div>

      {sharing && facts && (
        <ShareSheet
          facts={facts}
          art={<Book icon={recipe.icon} extraIcons={recipe.extraIcons} color={recipe.color} size={132} />}
          photos={(() => {
            const cover = coverPhoto(recipe, data.photos);
            const rest = coverChoices(recipe.id, data.made.map((b) => b.id), data.photos).filter((p) => p.id !== cover?.id);
            return cover ? [cover, ...rest] : rest;
          })()}
          onAddAge={recipe.ageFor || recipe.sharedFrom ? undefined : () => navigate(`/recipes/${recipe.id}/edit?focus=age`)}
          color={recipe.color}
          recipe={(choices) => {
            const pinned = pinVersion(recipe, data.made);
            return toShared(recipe, { number: pinned.number, name: currentOf(pinned.recipe).name }, choices);
          }}
          shareId={recipe.shareId}
          author={recipe.sharedFrom?.by}
          owner={{ kind: 'recipe', id: recipe.id, links: recipe.shortLinks ?? [] }}
          onShared={onShared}
          onClose={() => setSharing(false)}
        />
      )}
      {mining && <MakeMineSheet recipe={recipe} edit={mining === 'edit'} onClose={() => setMining(null)} />}
      {notesOpen && <RecipeNotesSheet recipe={recipe} onClose={() => setNotesOpen(false)} />}
      {saveFirst && (
        <SaveFirstSheet
          recipe={recipe}
          made={data.made}
          purpose={saveFirst}
          onClose={() => setSaveFirst(null)}
          onDone={() => {
            const purpose = saveFirst;
            setSaveFirst(null);
            if (purpose === 'batch') navigate(`/batches/new?recipe=${recipe.id}`);
            else setSharing(true);
          }}
        />
      )}
      {coverOpen && (
        <CoverSheet
          recipe={recipe}
          choices={coverChoices(recipe.id, data.made.map((b) => b.id), data.photos)}
          batchNames={new Map(data.made.map((b) => [b.id, b.name]))}
          onClose={() => setCoverOpen(false)}
        />
      )}
      {deleting && (
        <ConfirmSheet
          title="Delete this recipe?"
          message={`"${recipe.name}" will be deleted. Batches made from it stay.${linksStayText(countLinks([recipe]), 'Its')}`}
          confirmLabel="Delete recipe"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await recipes.remove(recipe.id);
            await releasePhotos({ recipeId: recipe.id });
            toast('Recipe deleted');
            navigate('/recipes', { replace: true });
          }}
        />
      )}
    </>
  );
}

interface Draft {
  name: string;
  beverageType: BeverageType;
  style: string;
  batchSize: string;
  volumeUnit: VolumeUnit;
  targetOG: string;
  fedPoints: string;
  targetMode: TargetMode;
  targetFG: string;
  targetAbv: string;
  ingredients: IngredientLine[];
  steps: string;
  icon: string;
  extraIcons: string[];
  color: string;
  notes: string;
  ageFor: string;
  ageUnit: AgeUnit;
}

interface Loaded {
  draft: Draft;
  existing: Recipe | null;
}

export function RecipeFormScreen({ id, focus }: { id?: string; focus?: string | null }) {
  const settings = useSettings();
  const loaded = useQuery<Loaded | null>(async () => {
    const volumeUnit = volumeUnitOf(await loadSettings());
    if (!id) {
      return {
        existing: null,
        draft: {
          name: '',
          beverageType: 'mead',
          style: '',
          batchSize: volumeToInput(volumeUnit === 'gal' ? L_PER_GAL : 4, volumeUnit),
          volumeUnit,
          targetOG: '',
          fedPoints: '',
          targetMode: 'fg',
          targetFG: '',
          targetAbv: '',
          ingredients: [],
          steps: '',
          icon: DEFAULT_FLAVOR,
          extraIcons: [],
          color: getFlavor(DEFAULT_FLAVOR).color,
          notes: '',
          ageFor: '',
          ageUnit: 'months',
        },
      };
    }
    const recipe = await recipes.get(id);
    if (!recipe) return null;
    return {
      existing: recipe,
      draft: {
        name: recipe.name,
        beverageType: recipe.beverageType,
        style: recipe.style,
        batchSize: volumeToInput(recipe.batchSizeL, recipe.volumeUnit ?? volumeUnit),
        volumeUnit: recipe.volumeUnit ?? volumeUnit,
        targetOG: recipe.targetOG != null ? fmtSG(recipe.targetOG) : '',
        fedPoints: recipe.fedPoints ? String(recipe.fedPoints) : '',
        targetMode: recipe.targetMode ?? 'fg',
        targetFG: recipe.targetFG != null ? fmtSG(recipe.targetFG) : '',
        targetAbv: recipe.targetAbv != null ? String(recipe.targetAbv) : '',
        ingredients: recipe.ingredients,
        steps: recipe.steps.join('\n'),
        icon: recipe.icon,
        extraIcons: recipe.extraIcons ?? [],
        color: recipe.color,
        notes: recipe.notes,
        ageFor: recipe.ageFor ? String(recipe.ageFor.amount) : '',
        ageUnit: recipe.ageFor?.unit ?? 'months',
      },
    };
  }, [id]);

  const back = id ? `/recipes/${id}` : '/recipes';
  const title = id ? 'Edit recipe' : 'New recipe';
  if (loaded === undefined) return <TopBar title={title} back={back} />;
  if (loaded === null) {
    return (
      <>
        <TopBar title={title} back="/recipes" />
        <p className="notice">This recipe no longer exists.</p>
      </>
    );
  }
  if (loaded.existing?.sharedFrom) {
    return (
      <>
        <TopBar title={title} back={back} />
        <p className="notice">
          This recipe is kept as {loaded.existing.sharedFrom.by || 'its author'} wrote it. <Link to={back}>Open it</Link> and tap Make it mine for a copy you can change.
        </p>
      </>
    );
  }
  return <RecipeForm key={id ?? 'new'} loaded={loaded} settings={settings} back={back} title={title} focus={focus} />;
}

function RecipeForm({ loaded, settings, back, title, focus }: { loaded: Loaded; settings: Settings; back: string; title: string; focus?: string | null }) {
  // Opened from Share's "Add how long to age it": straight to that field.
  useEffect(() => {
    if (focus !== 'age') return;
    const input = document.querySelector<HTMLInputElement>('#age-for input');
    input?.scrollIntoView({ block: 'center' });
    input?.focus({ preventScroll: true });
  }, [focus]);
  const [draft, setDraft] = useState(loaded.draft);
  const [error, setError] = useState('');
  // The ingredient open in the ingredient sheet: 'new' to add one, null when closed.
  const [editing, setEditing] = useState<IngredientLine | 'new' | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const naming = useNameAndStyle(draft, set);
  const isNew = !loaded.existing;
  // Sugar fed later raises where it finishes, so the target is worked out from the OG with it added.
  const targetsOn = useFeature('targets');
  const typedOg = parseNum(draft.targetOG);
  const fullOg = withFed(typedOg, parseNum(draft.fedPoints));
  const fedHint =
    typedOg != null && fullOg != null && fullOg > typedOg ? `Points of gravity from sugar fed later: ${fmtSG(typedOg)} comes to ${fmtSG(fullOg)} in all.` : 'Points of gravity from sugar fed later, such as 25 for 1.052 to 1.077.';

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return setError('Give the recipe a name.');
    const targetOG = parseNum(draft.targetOG);
    const targetProblem = targetError(draft);
    if (targetProblem) return setError(targetProblem);
    const target = targetValues(draft, null);
    for (const [label, value, text] of [['Target OG', targetOG, draft.targetOG]] as const) {
      if (text.trim() !== '' && (value == null || value < 0.98 || value > 1.2)) {
        return setError(`${label} should be a gravity between 0.980 and 1.200, such as 1.100.`);
      }
    }
    const fedPoints = parseNum(draft.fedPoints);
    if (draft.fedPoints.trim() !== '' && (fedPoints == null || fedPoints < 0 || fedPoints > 200)) return setError('Step feeding should be points of gravity between 0 and 200, such as 25.');
    const ageAmount = parseNum(draft.ageFor);
    if (draft.ageFor.trim() !== '' && (ageAmount == null || ageAmount <= 0 || ageAmount > 600)) return setError('Age for should be a number of weeks or months, such as 6.');
    const saved = await recipes.save({
      ...(loaded.existing ?? { rating: null, isPublished: false }),
      name,
      beverageType: draft.beverageType,
      style: draft.style.trim(),
      batchSizeL: volumeFromInput(draft.batchSize, draft.volumeUnit),
      volumeUnit: draft.volumeUnit,
      targetOG,
      fedPoints: Math.round(fedPoints ?? 0) || null,
      ...target,
      // Recipes use current prices, so lines don't keep a saved cost.
      ingredients: cleanIngredients(draft.ingredients).map(({ cost: _cost, ...line }) => line),
      steps: draft.steps
        .split('\n')
        .map((step) => step.trim())
        .filter(Boolean),
      icon: draft.icon,
      extraIcons: draft.extraIcons,
      color: draft.color,
      notes: draft.notes.trim(),
      ageFor: ageAmount != null && ageAmount > 0 ? { amount: ageAmount, unit: draft.ageUnit } : null,
    });
    toast(isNew ? 'Recipe saved' : 'Changes saved');
    // Edited: back to the recipe it was opened from. New: the recipe takes the form's place.
    if (isNew) navigate(`/recipes/${saved.id}`, { replace: true });
    else goBack(`/recipes/${saved.id}`);
  };

  return (
    <>
      <TopBar title={title} back={back} />
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name">
          <input type="text" value={draft.name} placeholder="Traditional Show Mead" autoFocus={isNew} onChange={(e) => naming.onName(e.target.value)} />
        </Field>

        <IconPicker icon={draft.icon} extraIcons={draft.extraIcons} color={draft.color} onChange={naming.onIcon} />

        <div className="form-pair">
          <Field label="Type">
            <select value={draft.beverageType} onChange={(e) => naming.onType(e.target.value as BeverageType)}>
              {BEVERAGE_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <StyleField value={draft.style} type={draft.beverageType} onChange={naming.onStyle} />
        </div>

        <UnitField
          label="Batch size"
          value={draft.batchSize}
          onChange={(batchSize) => set({ batchSize })}
          unit={draft.volumeUnit}
          units={VOLUME_UNITS}
          onUnit={(volumeUnit) => set({ volumeUnit })}
        />

        <Field label="Target OG" hint={draft.targetOG.trim() === '' ? ogSuggestion(draft) ?? undefined : undefined}>
          <input
            type="text"
            inputMode="decimal"
            value={draft.targetOG}
            placeholder={draft.targetOG.trim() === '' && suggestedOg(draft) != null ? fmtSG(suggestedOg(draft) as number) : '1.100'}
            onChange={(e) => set({ targetOG: e.target.value })}
          />
        </Field>
        {(targetsOn || loaded.draft.fedPoints !== '') && (
          <Field label="Step feeding adds (optional)" hint={fedHint}>
            <input type="text" inputMode="decimal" value={draft.fedPoints} placeholder="25" onChange={(e) => set({ fedPoints: e.target.value })} />
          </Field>
        )}
        <TargetField value={draft} onChange={set} og={fullOg} />

        <fieldset className="ingredient-editor">
          <legend className="field-label">Ingredients</legend>
          <EditableIngredients lines={draft.ingredients} onEdit={(line) => setEditing(line)} />
          <button type="button" className="btn btn-small" onClick={() => setEditing('new')}>
            <Icon name="plus" size={18} />
            Add ingredient
          </button>
        </fieldset>

        <Field label="Steps" hint="One step per line.">
          <textarea rows={6} value={draft.steps} onChange={(e) => set({ steps: e.target.value })} />
        </Field>

        <div id="age-for">
          <UnitField
            label="Age for"
            value={draft.ageFor}
            onChange={(ageFor) => set({ ageFor })}
            unit={draft.ageUnit}
            units={AGE_UNITS}
            onUnit={(ageUnit) => set({ ageUnit })}
            placeholder="Optional"
            hint="How long it should age before it's ready."
          />
        </div>

        <Field label="Notes">
          <textarea rows={3} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {isNew ? 'Save recipe' : 'Save changes'}
        </button>
      </form>

      {editing && (
        <IngredientSheet
          line={editing === 'new' ? null : editing}
          defaultStage="primary"
          defaultUnit={settings.units === 'us' ? 'lb' : 'g'}
          volumeL={volumeFromInput(draft.batchSize, draft.volumeUnit)}
          volumeLabel={fmtVolume(volumeFromInput(draft.batchSize, draft.volumeUnit), draft.volumeUnit)}
          onSave={(line) =>
            set({ ingredients: draft.ingredients.some((l) => l.id === line.id) ? draft.ingredients.map((l) => (l.id === line.id ? line : l)) : [...draft.ingredients, line] })
          }
          onRemove={(id) => set({ ingredients: draft.ingredients.filter((l) => l.id !== id) })}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
