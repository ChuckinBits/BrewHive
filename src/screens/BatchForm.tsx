// New batch and edit batch. The form stays short: a name is the only
// required field, everything else can be filled in later.

import { useEffect, useRef, useState } from 'react';
import { volumeUnitOf } from '../lib/units.ts';
import { recordStatusEntry } from '../db/actions.ts';
import { withStartDate } from '../lib/nutrients.ts';
import { parentOf, sharedOg, timelineOf } from '../lib/split.ts';
import { pinVersion, recipeAt, versionOf } from '../lib/versions.ts';
import { batches, events, ingredients, loadSettings, recipes, syncOgEntry, useFeature, useQuery, useSettings } from '../db/store.ts';
import { BATCH_STATUSES, type Batch, type BatchEvent, type BatchStatus, type BeverageType, type IngredientLine, type Settings, type TargetMode, type VesselFill, type VolumeUnit } from '../db/types.ts';
import { IconPicker } from '../components/IconPicker.tsx';
import { EditableIngredients, IngredientSheet } from '../components/StagedIngredients.tsx';
import { L_PER_GAL, brixToSg, sgToBrix } from '../lib/calc.ts';
import { estimatedOg, toleranceOf, yeastLimit, yeastStopsAt } from '../lib/fruit.ts';
import { Icon } from '../icons/Icon.tsx';
import { StyleField, useNameAndStyle } from '../components/StyleField.tsx';
import { TypeField } from '../components/TypeField.tsx';
import { Field, TopBar, GRAVITY_UNITS, UnitField, VOLUME_UNITS, toast } from '../components/ui.tsx';
import { startingType } from '../lib/brews.ts';
import { NAME_EXAMPLES, defaultIcon } from '../lib/suggest.ts';
import { getFlavor } from '../icons/FlavorIcon.tsx';
import { cleanIngredients, entryFromLine } from '../lib/stages.ts';
import { currentCost } from '../components/CostCard.tsx';
import { TargetField, ogSuggestion, suggestedOg, targetError, targetValues } from '../components/TargetField.tsx';
import { DEFAULT_TARGET_FG, batchAbv, ogEntry, effectiveOG, finalReading, heldToYeast, stopsShort, isFermentationComplete, projectedAbv, targetFinalGravity, sweetnessOf } from '../lib/batch.ts';
import { fmtFed, fmtPercent, fmtSG, fmtVolume, newId, nowLocal, parseNum, today, volumeFromInput, volumeToInput } from '../lib/format.ts';
import { FinalReadingFields, NO_FINAL_READING, finalReadingEntry, finalReadingError, saveFinalReading, type FinalReading } from '../components/FinalReading.tsx';
import { Link, goBack, navigate } from '../lib/router.tsx';
import { VesselField } from '../components/VesselField.tsx';
import { fillsOf, normalizeFills } from '../lib/equipment.ts';
import { fmtFactor, isYeast, scaleForVolume } from '../lib/scale.ts';

/** The OG a Brix reading comes to, before any alcohol: a hydrometer's or a refractometer's. Null when it isn't one. */
function brixOg(text: string): number | null {
  const brix = parseNum(text);
  return brix != null && brix >= 0 && brix <= 45 ? brixToSg(brix) : null;
}

interface Draft {
  name: string;
  recipeId: string | null;
  beverageType: BeverageType;
  style: string;
  status: BatchStatus;
  startDate: string;
  volumeUnit: VolumeUnit;
  volume: string;
  /** The OG as a gravity, whichever unit it's typed in. */
  og: string;
  /** The Brix it's typed as; null when it's typed as a gravity. */
  ogBrix: string | null;
  /** Asked for when the batch is past fermentation and wasn't before. */
  final: FinalReading;
  targetMode: TargetMode;
  targetFG: string;
  targetAbv: string;
  ingredients: IngredientLine[];
  icon: string;
  extraIcons: string[];
  color: string;
  notes: string;
  vessels: VesselFill[];
}

interface Loaded {
  draft: Draft;
  existing: Batch | null;
  targetOG: number | null;
  /** The recipe's points from step feeding, for the OG's hint. */
  targetFed?: number | null;
  /** The batch's own timeline entries, which an edit can change. Empty for a new batch. */
  timeline: BatchEvent[];
  /** Its whole timeline, a sub-batch's from before the split too: what the ABV and final reading come from. */
  history: BatchEvent[];
  /** For a sub-batch: the batch it was split from, and what of its shared history shows here read-only. */
  shared: { parent: Batch; og: boolean; startDate: boolean; lines: ReadonlySet<string> } | null;
  /** A new batch from a version picked in the recipe's versions list. */
  version?: number;
}

/** `section: 'ingredients'` opens the form scrolled to its ingredients. */
export function BatchFormScreen({ id, recipeId, version, section }: { id?: string; recipeId?: string; version?: number; section?: string }) {
  const settings = useSettings();
  const loaded = useQuery<Loaded | null>(async () => {
    const brews = await startingType();
    const volumeUnit = volumeUnitOf(await loadSettings());
    if (id) {
      const batch = await batches.get(id);
      if (!batch) return null;
      const allBatches = await batches.list();
      const { events: history, inherited } = timelineOf(batch, allBatches, await events.list());
      const parent = parentOf(batch, allBatches);
      const ogTyped = ogEntry(history);
      return {
        existing: batch,
        targetOG: null,
        timeline: history.filter((e) => e.batchId === batch.id),
        history,
        shared: parent
          ? {
              parent,
              og: sharedOg(batch, allBatches) != null,
              // A batch split while still Planned starts when each part does.
              startDate: batch.status !== 'planned' && batch.startDate === parent.startDate,
              lines: new Set(history.flatMap((e) => (inherited.has(e.id) && e.ingredientLineId ? [e.ingredientLineId] : []))),
            }
          : null,
        draft: {
          name: batch.name,
          recipeId: batch.recipeId,
          beverageType: batch.beverageType,
          style: batch.style,
          status: batch.status,
          startDate: batch.startDate,
          volume: volumeToInput(batch.volumeL, batch.volumeUnit ?? volumeUnit),
          volumeUnit: batch.volumeUnit ?? volumeUnit,
          og: batch.og != null ? fmtSG(batch.og) : '',
          ogBrix: ogTyped?.brix != null && ogTyped.value === batch.og ? String(ogTyped.brix) : null,
          final: NO_FINAL_READING,
          targetMode: batch.targetMode ?? 'fg',
          targetFG: fmtSG(targetFinalGravity(batch)),
          targetAbv: batch.targetAbv != null ? String(batch.targetAbv) : '',
          ingredients: batch.ingredients,
          icon: batch.icon,
          extraIcons: batch.extraIcons ?? [],
          color: batch.color,
          notes: batch.notes,
          vessels: fillsOf(batch),
        },
      };
    }
    // From a version in the versions list: that version's ingredients, steps and targets.
    const found = recipeId ? await recipes.get(recipeId) : undefined;
    const recipe = found && version != null && versionOf(found, version) ? recipeAt(found, version) : found;
    return {
      existing: null,
      version: recipe && found && recipe !== found ? version : undefined,
      targetOG: recipe?.targetOG ?? null,
      targetFed: recipe?.fedPoints ?? null,
      timeline: [],
      history: [],
      shared: null,
      draft: {
        name: recipe?.name ?? '',
        recipeId: recipe?.id ?? null,
        beverageType: recipe?.beverageType ?? brews,
        style: recipe?.style ?? '',
        status: 'primary',
        startDate: today(),
        volume: volumeToInput(recipe?.batchSizeL ?? null, recipe?.volumeUnit ?? volumeUnit),
        volumeUnit: recipe?.volumeUnit ?? volumeUnit,
        og: '',
        ogBrix: null,
        final: NO_FINAL_READING,
        targetMode: recipe?.targetMode ?? 'fg',
        targetFG: fmtSG(recipe?.targetFG ?? DEFAULT_TARGET_FG),
        targetAbv: recipe?.targetAbv != null ? String(recipe.targetAbv) : '',
        // Fresh ids, so editing the batch never changes the recipe's own lines.
        ingredients: (recipe?.ingredients ?? []).map((line) => ({ ...line, id: newId() })),
        icon: recipe?.icon ?? defaultIcon(brews),
        extraIcons: recipe?.extraIcons ?? [],
        color: recipe?.color ?? getFlavor(defaultIcon(brews)).color,
        notes: '',
        vessels: [],
      },
    };
  }, [id, recipeId, version]);

  const back = id ? `/batches/${id}` : recipeId ? `/recipes/${recipeId}` : '/';
  const title = id ? 'Edit batch' : 'New batch';

  if (loaded === undefined) return <TopBar title={title} back={back} />;
  if (loaded === null) {
    return (
      <>
        <TopBar title={title} back="/" />
        <p className="notice">This batch no longer exists.</p>
      </>
    );
  }
  return <BatchForm key={id ?? 'new'} loaded={loaded} settings={settings} back={back} title={title} section={section} />;
}

function BatchForm({ loaded, settings, back, title, section }: { loaded: Loaded; settings: Settings; back: string; title: string; section?: string }) {
  // Opened from a batch's Edit ingredients: start at the Ingredients section (after the page's scroll to the top).
  const ingredientsRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (section !== 'ingredients') return;
    const frame = requestAnimationFrame(() => ingredientsRef.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [section]);
  const [draft, setDraft] = useState(loaded.draft);
  const [error, setError] = useState('');
  // The ingredient open in the ingredient sheet: 'new' to add one, null when closed.
  const [editing, setEditing] = useState<IngredientLine | 'new' | null>(null);
  // Ingredients whose timeline entries follow their changes when the batch is saved.
  const [syncLines, setSyncLines] = useState<Set<string>>(new Set());
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const loggedFor = (lineId: string) => loaded.timeline.filter((e) => e.type === 'ingredient' && e.ingredientLineId === lineId);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const naming = useNameAndStyle(draft, set);
  const targets = useFeature('targets');
  const isNew = !loaded.existing;

  // Scaling the ingredients to a new volume: offered when the volume changes from the one they're for
  // (the recipe's, or the batch's as saved). Yeast stays; ones already added to the timeline stay.
  const library = useQuery(() => ingredients.list()) ?? [];
  const volumeNow = volumeFromInput(draft.volume, draft.volumeUnit);
  const [scale, setScale] = useState<{ atL: number | null; exact: Map<string, number>; dismissedL: number | null }>(() => ({
    atL: loaded.existing ? loaded.existing.volumeL : volumeFromInput(loaded.draft.volume, loaded.draft.volumeUnit),
    exact: new Map(),
    dismissedL: null,
  }));
  // The last scaling, to undo: the lines and state before it, and what it did.
  const [scaled, setScaled] = useState<{ before: { lines: IngredientLine[]; scale: typeof scale }; factor: number; kept: string[]; toL: number } | null>(null);
  const differs = (a: number | null, b: number | null) => a != null && b != null && a > 0 && b > 0 && Math.abs(a - b) / b > 0.001;
  // Added before a split: shared with the other sub-batches, so it's changed on the batch it was split from.
  const shared = loaded.shared;
  const staysAsIs = (l: IngredientLine) => isYeast(l, library) || loggedFor(l.id).length > 0 || !!shared?.lines.has(l.id);
  const scalable = draft.ingredients.filter((l) => !staysAsIs(l));
  const offerScale = differs(volumeNow, scale.atL) && scalable.length > 0 && scale.dismissedL !== volumeNow && !(scaled && scaled.toL === volumeNow);
  const fromRecipe = isNew && !!draft.recipeId && scale.atL === volumeFromInput(loaded.draft.volume, loaded.draft.volumeUnit);
  const scaleNow = () => {
    if (volumeNow == null || scale.atL == null) return;
    const factor = volumeNow / scale.atL;
    const exact = new Map(scale.exact);
    const lines = draft.ingredients.map((l) => {
      if (staysAsIs(l)) return l;
      const r = scaleForVolume(l, factor, volumeNow, scale.exact.get(l.id));
      if (r.exact != null) exact.set(l.id, r.exact);
      return r.line;
    });
    setScaled({ before: { lines: draft.ingredients, scale }, factor, kept: draft.ingredients.filter(staysAsIs).map((l) => l.name), toL: volumeNow });
    setScale({ atL: volumeNow, exact, dismissedL: null });
    set({ ingredients: lines });
  };
  const undoScale = () => {
    if (!scaled) return;
    set({ ingredients: scaled.before.lines });
    setScale(scaled.before.scale);
    setScaled(null);
  };
  const volLabel = (l: number | null) => fmtVolume(l, draft.volumeUnit);

  // The ABV line updates as the gravities are typed.
  const inRange = (n: number | null) => (n != null && n >= 0.98 && n <= 1.2 ? n : null);
  const validOg = inRange(parseNum(draft.og));
  // Moving a batch past fermentation (or entering one that already is) asks for the final reading.
  // ...unless the timeline already has a final gravity reading.
  // A new batch started in Secondary may have finished fermenting already, so it's offered there too (optional).
  const finalInSecondary = isNew && draft.status === 'secondary';
  const asksFinal =
    (isFermentationComplete({ status: draft.status } as Batch) && !(loaded.existing && isFermentationComplete(loaded.existing)) && !finalReading(loaded.history)) || finalInSecondary;
  const finalEntry = asksFinal ? finalReadingEntry(loaded.existing?.id ?? '', draft.final, nowLocal()) : null;

  // Work the numbers out from the draft as typed, with the batch's timeline, so step feedings count.
  const preview = { ...(loaded.existing ?? loaded.draft), og: validOg, startDate: draft.startDate } as Batch;
  const previewEvents = finalEntry ? [...loaded.history, { ...finalEntry, id: 'final', createdAt: '\uffff', updatedAt: '', deletedAt: null } as BatchEvent] : loaded.history;
  const effectiveOg = validOg == null ? null : effectiveOG(preview, previewEvents);
  // The yeast's limit: past it, sugar stays as sweetness.
  const targetsOn = useFeature('targets');
  const yeast = targetsOn ? yeastLimit(draft.ingredients, library) : null;
  const unlimited = projectedAbv(effectiveOg, targetValues(draft, DEFAULT_TARGET_FG));
  const projected = heldToYeast(unlimited, effectiveOg, yeast?.tolerance ?? null);
  const abvParts: string[] = [];
  const finalAbv = validOg != null && asksFinal ? batchAbv(preview, previewEvents) : null;
  if (finalAbv != null) abvParts.push(`ABV ${draft.final.mode === 'estimate' ? '≈ ' : ''}${fmtPercent(finalAbv)}`);
  if (projected) abvParts.push(`Potential ${fmtPercent(projected.potential)}${projected.potential < unlimited!.potential ? ` (${yeast!.name}'s limit)` : projected.potentialFG < 0.9995 ? ` (at ${fmtSG(projected.potentialFG)})` : ''}`);
  if (projected?.showTarget && projected.target != null) abvParts.push(`Target ${fmtPercent(projected.target)}`);
  const abvLine = abvParts.join(' · ');

  // An OG and a different final gravity on the same day usually means the start date is still today.
  const finalFg = draft.final.mode === 'reading' ? inRange(parseNum(draft.final.fg)) : null;
  const sameDay =
    asksFinal && validOg != null && finalFg != null && Math.abs(finalFg - validOg) > 0.0005 && (draft.final.date || nowLocal()).slice(0, 10) === draft.startDate;

  // No OG yet with an ABV target: suggest one, finishing dry. It's only a hint; the OG is still a reading.
  const ogSuggested = loaded.targetOG == null && draft.og.trim() === '' ? suggestedOg(draft) : null;
  const ogHint = loaded.targetOG != null ? `Recipe target: ${fmtSG(loaded.targetOG)}${loaded.targetFed ? `, then ${fmtFed(loaded.targetFed)} fed` : ''}` : ogSuggested != null ? ogSuggestion(draft) ?? '' : 'Optional. You can add it later.';

  // No OG yet: what the honey, fruit and juice on the list should start it at.
  const calculatorsOn = useFeature('calculators');
  const fromIngredients = calculatorsOn && draft.og.trim() === '' && !shared?.og ? estimatedOg(draft.ingredients, volumeNow == null ? null : volumeNow / L_PER_GAL, library) : null;
  const aimAbv = draft.targetMode === 'abv' ? parseNum(draft.targetAbv.replace('%', '')) : null;
  const startsAt = effectiveOg ?? fromIngredients?.og ?? null;
  const stopsAt = yeast && startsAt != null ? yeastStopsAt(startsAt, yeast) : null;
  const pct = (n: number) => fmtPercent(n, Number.isInteger(n) ? 0 : 1);
  const tooStrong = yeast && aimAbv != null && aimAbv <= 25 && aimAbv > yeast.tolerance;
  // The gentlest two in your library that reach it.
  const stronger = tooStrong
    ? library
        .flatMap((i) => (toleranceOf(i) ?? 0) >= aimAbv! ? [{ name: i.name, tolerance: toleranceOf(i)! }] : [])
        .sort((a, b) => a.tolerance - b.tolerance || a.name.localeCompare(b.name))
        .slice(0, 2)
    : [];

  const save = async () => {
    const library = await ingredients.list();
    const name = draft.name.trim();
    if (!name) return setError('Give the batch a name.');
    const og = parseNum(draft.og);
    const target = targetValues(draft, DEFAULT_TARGET_FG);
    const targetProblem = targetError(draft);
    if (targetProblem) return setError(targetProblem);
    for (const [label, value, text] of [['Original gravity', og, draft.og]] as const) {
      if (text.trim() !== '' && draft.ogBrix != null && brixOg(draft.ogBrix) == null) return setError('The original gravity should be between 0 and 45 °Brix, such as 24.');
      if (text.trim() !== '' && (value == null || value < 0.98 || value > 1.2)) {
        return setError(`${label} should be a gravity between 0.980 and 1.200, such as 1.100.`);
      }
    }
    if (draft.volume.trim() !== '' && (parseNum(draft.volume) == null || (parseNum(draft.volume) as number) <= 0)) {
      return setError('Volume should be a number, such as 1 or 5.');
    }

    if (asksFinal) {
      const problem = finalReadingError(draft.final, draft.startDate);
      if (problem) return setError(problem);
    }
    const finishedAt = nowLocal();

    // A new batch points to a real version of its recipe: the one picked, or the current one, saved
    // first if the recipe has changed since (into it while nothing points to it, otherwise as a new one).
    let recipeVersion = loaded.existing?.recipeVersion;
    if (!loaded.existing && draft.recipeId) {
      const recipe = await recipes.get(draft.recipeId);
      if (recipe && loaded.version != null && versionOf(recipe, loaded.version)) recipeVersion = loaded.version;
      else if (recipe) {
        const pinned = pinVersion(recipe, await batches.list(), `Saved when ${name} started`);
        if (pinned.changed) await recipes.save(pinned.recipe);
        recipeVersion = pinned.number;
      }
    }

    const saved = await batches.save({
      ...(loaded.existing ?? { rating: null }),
      name,
      recipeId: draft.recipeId,
      ...(recipeVersion != null ? { recipeVersion } : {}),
      beverageType: draft.beverageType,
      style: draft.style.trim(),
      status: draft.status,
      // A new start date moves a nutrient schedule's pitch time with it.
      ...(loaded.existing ? withStartDate(loaded.existing, draft.startDate || today()) : { startDate: draft.startDate || today() }),
      volumeL: volumeFromInput(draft.volume, draft.volumeUnit),
      volumeUnit: draft.volumeUnit,
      // A shared OG stays exactly as it is, not as rounded for the field.
      og: shared?.og ? (loaded.existing?.og ?? og) : og,
      ...target,
      targetFG: target.targetFG ?? DEFAULT_TARGET_FG,
      // Each line keeps the price it had when first saved with the batch; new ones take today's.
      ingredients: cleanIngredients(draft.ingredients).map((line) => (line.cost ? line : { ...line, cost: currentCost(line, library) })),
      icon: draft.icon,
      extraIcons: draft.extraIcons,
      color: draft.color,
      notes: draft.notes.trim(),
      // Set by hand here, it's a correction: racking is what logs a move on the timeline.
      vessels: normalizeFills(draft.vessels),
      vesselId: undefined,
    });

    if (loaded.existing && loaded.existing.status !== saved.status) {
      await recordStatusEntry(saved.id, loaded.existing.status, saved.status);
    }
    // The OG's timeline entry follows the OG (and the start date, if it was on it).
    await syncOgEntry(saved, loaded.existing?.startDate, shared?.og ? undefined : draft.ogBrix != null ? parseNum(draft.ogBrix) : null);
    // The final gravity or the estimate goes on the timeline.
    if (asksFinal) await saveFinalReading(saved.id, draft.final, finishedAt);
    // Timeline entries of edited ingredients follow them; entries of removed ingredients stay, unlinked.
    for (const entry of loaded.timeline) {
      if (entry.type !== 'ingredient' || !entry.ingredientLineId) continue;
      const line = saved.ingredients.find((l) => l.id === entry.ingredientLineId);
      if (!line) await events.save({ ...entry, ingredientLineId: undefined });
      else if (syncLines.has(line.id)) await events.save({ ...entry, ...entryFromLine(line) });
    }
    toast(isNew ? 'Batch started' : 'Batch saved');
    // Edited: back to the batch it was opened from. New: the batch takes the form's place.
    if (isNew) navigate(`/batches/${saved.id}`, { replace: true });
    else goBack(`/batches/${saved.id}`);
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
          <input type="text" value={draft.name} placeholder={NAME_EXAMPLES[draft.beverageType]} autoFocus={isNew} onChange={(e) => naming.onName(e.target.value)} />
        </Field>

        <IconPicker icon={draft.icon} extraIcons={draft.extraIcons} color={draft.color} onChange={naming.onIcon} />

        <div className="form-pair">
          <TypeField value={draft.beverageType} onChange={naming.onType} />
          <StyleField value={draft.style} type={draft.beverageType} onChange={naming.onStyle} />
        </div>

        <div className="form-pair">
          <Field label="Status">
            <select value={draft.status} onChange={(e) => set({ status: e.target.value as BatchStatus })}>
              {/* Split only comes from splitting: listed just for a batch that already is. */}
              {BATCH_STATUSES.filter((s) => s.id !== 'split' || draft.status === 'split').map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={draft.status === 'planned' ? 'Planned start' : 'Start date'}>
            <input type="date" value={draft.startDate} readOnly={shared?.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </Field>
        </div>

        <div className="form-pair">
          <UnitField
            label="Volume"
            value={draft.volume}
            placeholder={draft.volumeUnit === 'gal' ? '1' : '4'}
            onChange={(volume) => set({ volume })}
            unit={draft.volumeUnit}
            units={VOLUME_UNITS}
            onUnit={(volumeUnit) => set({ volumeUnit })}
          />
          {shared?.og && (
            <Field label="Original gravity">
              <input type="text" inputMode="decimal" value={draft.og} readOnly />
            </Field>
          )}
        </div>
        {!shared?.og && (
          <UnitField
            name="og"
            label={draft.ogBrix == null ? 'Original gravity' : 'Original gravity (°Brix)'}
            unitLabel="SG or Brix"
            value={draft.ogBrix ?? draft.og}
            placeholder={draft.ogBrix == null ? fmtSG(ogSuggested ?? 1.1) : sgToBrix(ogSuggested ?? 1.1).toFixed(1)}
            onChange={(text) => {
              if (draft.ogBrix == null) return set({ og: text });
              // What can't be read stays as typed, so saving says so.
              const sg = brixOg(text);
              set({ ogBrix: text, og: sg != null ? fmtSG(sg) : text });
            }}
            unit={draft.ogBrix == null ? 'sg' : 'brix'}
            units={GRAVITY_UNITS}
            // What was typed carries over, in the other unit.
            onUnit={(unit) => {
              if (unit === 'sg') set({ ogBrix: null });
              else if (draft.ogBrix == null) set({ ogBrix: validOg != null ? sgToBrix(validOg).toFixed(1) : '', og: validOg != null ? draft.og : '' });
            }}
            hint={
              draft.ogBrix != null && validOg != null ? (
                <>
                  = <strong>{fmtSG(validOg)}</strong>. Saved as a gravity, with the Brix beside it.
                </>
              ) : (
                ogHint
              )
            }
          />
        )}
        {fromIngredients && (
          <div className="og-note" role="status">
            <p>
              About <strong>{fmtSG(fromIngredients.og)}</strong> from your ingredients: {fromIngredients.from.join(', ')}.{fromIngredients.missing.length > 0 && ` Not counting ${fromIngredients.missing.join(', ')}.`}
            </p>
            <div className="scale-actions">
              <button type="button" className="btn btn-small" onClick={() => set({ og: fmtSG(fromIngredients.og), ogBrix: draft.ogBrix == null ? null : sgToBrix(fromIngredients.og).toFixed(1) })}>
                Use {fmtSG(fromIngredients.og)}
              </button>
            </div>
          </div>
        )}
        {shared && (shared.og || shared.startDate || draft.ingredients.some((l) => shared.lines.has(l.id))) && (
          <p className="field-hint shared-note">
            What came before the split, like {[shared.startDate && 'the start date', shared.og && 'the OG'].filter(Boolean).join(', ') || 'the first ingredients'}{shared.lines.size > 0 && (shared.og || shared.startDate) ? ' and ingredients already added' : ''}, is shared. Change it on{' '}
            <Link to={`/batches/${shared.parent.id}`}>{shared.parent.name}</Link> and every split follows.
          </p>
        )}
        {offerScale && (
          <div className="scale-note" role="status">
            <p>
              {fromRecipe ? `The recipe is for ${volLabel(scale.atL)}.` : `The ingredients are for ${volLabel(scale.atL)}.`} Scale {fromRecipe ? 'its ingredients' : 'them'} to {volLabel(volumeNow)}?
              {loaded.existing && draft.ingredients.some((l) => loggedFor(l.id).length > 0 || shared?.lines.has(l.id)) ? ' Ones already added stay as they are.' : ''}
            </p>
            <div className="scale-actions">
              <button type="button" className="btn btn-small btn-primary" onClick={scaleNow}>
                Scale {fmtFactor((volumeNow ?? 1) / (scale.atL ?? 1))}
              </button>
              <button type="button" className="btn btn-small btn-quiet" onClick={() => setScale({ ...scale, dismissedL: volumeNow })}>
                Keep as is
              </button>
            </div>
          </div>
        )}
        {scaled && scaled.toL === volumeNow && !offerScale && (
          <div className="scale-note scale-done" role="status">
            <p>
              Ingredients scaled {fmtFactor(scaled.factor)} to {volLabel(scaled.toL)}.{scaled.kept.length ? ` ${scaled.kept.join(', ')} kept as ${scaled.kept.length === 1 ? 'it is' : 'they are'}.` : ''}
            </p>
            <button type="button" className="btn btn-small btn-quiet" onClick={undoScale}>
              Undo
            </button>
          </div>
        )}
        <VesselField
          value={draft.vessels}
          onChange={(vessels) => set({ vessels })}
          batch={{ id: loaded.existing?.id ?? '', volumeL: volumeFromInput(draft.volume, draft.volumeUnit) }}
          unit={draft.volumeUnit}
          current={loaded.existing ? fillsOf(loaded.existing).map((f) => f.vesselId) : []}
          hint={isNew ? 'What it ferments in. Racking it later asks where it goes next.' : 'Racking logs a move on the timeline; this just corrects it.'}
        />

        {/* With targets switched off (Simple), there may be nothing to put in it. */}
        {(targets || asksFinal || abvLine) && (
        <div className="gravity-group">
          <TargetField value={draft} onChange={set} og={effectiveOg} />
          {yeast && tooStrong ? (
            <p className="warning" role="note">
              {yeast.name} usually stops around {pct(yeast.tolerance)}. For {pct(aimAbv!)}, pick a stronger yeast{stronger.length > 0 && `, like ${stronger.map((y) => `${y.name} (${pct(y.tolerance)})`).join(' or ')}`}.
            </p>
          ) : yeast && stopsAt != null ? (
            <p className="field-hint">
              {stopsShort(stopsAt)
                ? `${yeast.name} usually stops around ${pct(yeast.tolerance)}, so expect it to finish near ${fmtSG(stopsAt)}, ${sweetnessOf(stopsAt).label.toLowerCase()}.`
                : `${yeast.name} can go to about ${pct(yeast.tolerance)}, so this can finish dry.`}
            </p>
          ) : null}
          {asksFinal && (
            <>
              <h3 className="stage-divider">Final reading</h3>
              <p className="field-hint">
                {finalInSecondary
                  ? 'If fermentation has already finished, add the final reading. Otherwise leave it empty.'
                  : isNew
                    ? 'This batch is past fermentation.'
                    : `Moving to ${draft.status === 'aging' ? 'Aging' : 'a finished stage'} means fermentation is done.`}
              </p>
              <FinalReadingFields value={draft.final} onChange={(final) => set({ final })} abvSoFar={validOg != null ? batchAbv(preview, loaded.history) : null} />
              {sameDay && (
                <p className="warning" role="note">
                  The OG and the final reading are on the same day. If the batch started earlier, set the Start date to the day you started it.
                </p>
              )}
            </>
          )}
          {abvLine && <p className="projection" aria-live="polite">{abvLine}</p>}
        </div>
        )}

        <fieldset className="ingredient-editor" ref={ingredientsRef}>
          <legend className="field-label">Ingredients</legend>
          <EditableIngredients lines={draft.ingredients} shared={shared?.lines} onEdit={(line) => setEditing(line)} />
          <button type="button" className="btn btn-small" onClick={() => setEditing('new')}>
            <Icon name="plus" size={18} />
            Add ingredient
          </button>
        </fieldset>

        <Field label="Notes">
          <textarea rows={4} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {isNew ? 'Start batch' : 'Save changes'}
        </button>
        {isNew && !draft.recipeId && (
          <Link to="/import" className="btn btn-block import-link">
            <Icon name="upload" size={20} />
            Import from MeadCorner
          </Link>
        )}
      </form>

      {editing && (
        <IngredientSheet
          line={editing === 'new' ? null : editing}
          defaultStage={draft.status === 'secondary' || draft.status === 'aging' ? draft.status : 'primary'}
          defaultUnit={settings.units === 'us' ? 'lb' : 'g'}
          logged={editing === 'new' ? [] : loggedFor(editing.id)}
          volumeL={volumeFromInput(draft.volume, draft.volumeUnit)}
          volumeLabel={fmtVolume(volumeFromInput(draft.volume, draft.volumeUnit), draft.volumeUnit)}
          syncLogged={editing === 'new' || !touched.has(editing.id) || syncLines.has(editing.id)}
          pricePaid
          onSave={(line, sync) => {
            set({ ingredients: draft.ingredients.some((l) => l.id === line.id) ? draft.ingredients.map((l) => (l.id === line.id ? line : l)) : [...draft.ingredients, line] });
            const next = new Set(syncLines);
            if (sync) next.add(line.id);
            else next.delete(line.id);
            setSyncLines(next);
            setTouched(new Set(touched).add(line.id));
            // Edited by hand: its amount is what was typed, for any scaling after.
            if (scale.exact.has(line.id)) {
              const exact = new Map(scale.exact);
              exact.delete(line.id);
              setScale({ ...scale, exact });
            }
          }}
          onRemove={(id) => set({ ingredients: draft.ingredients.filter((l) => l.id !== id) })}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
