// Adding or editing a timeline entry: the Add entry grid and every kind of entry's fields.

import { useState } from 'react';
import { batches, cellar, events, ingredients, photos as photoStore, syncOgEntry, useQuery } from '../../db/store.ts';
import { AddPhotoButton, savePhotos, type ReadyPhoto } from '../../components/PhotoSheet.tsx';
import { PhotoImg, useBlobUrl } from '../../components/PhotoImg.tsx';
import { BATCH_STATUSES, CARB_LEVELS, CARB_METHODS, EVENT_TYPES, PRIMING_SUGARS, type CarbLevel, type CarbMethod, eventLabel, INGREDIENT_STAGES, STABILIZE_METHODS, statusLabel, type Batch, type BatchEvent, type BatchStatus, type EventType, type IngredientLine, type IngredientStage, type Photo, type Settings, type TempUnit, type VesselFill } from '../../db/types.ts';
import { useIngredientFields } from '../../components/StagedIngredients.tsx';
import { currentCost } from '../../components/CostCard.tsx';
import { ConfirmSheet, Field, RatingInput, Segmented, Sheet, TEMP_UNITS, UnitField, toast } from '../../components/ui.tsx';
import { Icon } from '../../icons/Icon.tsx';
import { batchAbv, finalReading, markedFinals, sweetnessOf, isFermentationComplete } from '../../lib/batch.ts';
import { ingredientStageAt, lineFromEntry, stageAfterRemoving } from '../../lib/stages.ts';
import { fmtDateShort, fmtRating, fmtSG, fmtTemp, newId, nowLocal, parseNum, plural, tempFromInput, tempToInput } from '../../lib/format.ts';
import { FinalReadingFields, NO_FINAL_READING, finalReadingError, saveFinalReading, type FinalReading } from '../../components/FinalReading.tsx';
import { EVENT_ICONS, isBottledEntry } from './entries.ts';
import { bottlingCellarEntries } from '../../lib/bottling.ts';
import { VesselField } from '../../components/VesselField.tsx';
import { fillsAfterRemovingRack, fillsOf, isLatestRack, normalizeFills, rackedFrom, rackedInto, sameFills } from '../../lib/equipment.ts';
import { ReminderSheet } from '../ReminderSheet.tsx';
import { kindOfEntry, suggestion } from '../../lib/reminders.ts';
import { backToPlannedPatch, startedPatch, withVessels } from '../../db/actions.ts';
import { volumeUnitOf } from '../../lib/units.ts';

/** The text a value input starts with when editing an entry. */
function valueToInput(event: BatchEvent, settings: Settings): string {
  if (event.value == null) return '';
  if (event.type === 'gravity' || event.type === 'feeding' || event.type === 'backsweeten') return fmtSG(event.value);
  if (event.type === 'temperature') return tempToInput(event.value, event.tempUnit ?? settings.tempUnit);
  return String(event.value);
}

/** Old stage entries stored only the words "Moved to Aging". Works out the stage from them. */
function stageFromNote(note: string): BatchStatus | undefined {
  return BATCH_STATUSES.find((s) => note.toLowerCase().includes(s.label.toLowerCase()))?.id;
}

interface EventSheetProps {
  batch: Batch;
  settings: Settings;
  /** The entry being edited, or null to add a new one. */
  existing: BatchEvent | null;
  /** A new entry's type to start at, such as a reading for a reminder's Done. */
  startType?: EventType;
  onClose: () => void;
  /** Called after a backsweetening ticked to ferment is added to a batch that is past fermentation. */
  onRestart: () => void;
  /** Called with each entry saved, and what it was before an edit: BatchDetail offers stage moves from it. */
  onLogged?: (saved: Partial<BatchEvent>, before: BatchEvent | null) => void;
  /** Called after a Stabilized entry is added to a batch that is still fermenting. */
  onStabilized: () => void;
  /** Called after a new Stage change entry moves the batch to Secondary, to offer racking into a vessel. */
  onSecondary?: () => void;
  /** Called after a new Racked entry puts the batch in several vessels, to offer sub-batches. */
  onSeveral?: (fills: VesselFill[], date: string) => void;
}

/** The stages in order, for working out the next one. */
const STAGE_ORDER: BatchStatus[] = ['planned', 'primary', 'secondary', 'aging', 'bottled'];

/** The stage after this one: Planned → Primary → Secondary → Aging → Bottled. */
function nextStage(status: BatchStatus): BatchStatus {
  const i = STAGE_ORDER.indexOf(status);
  return i < 0 ? 'bottled' : STAGE_ORDER[Math.min(i + 1, STAGE_ORDER.length - 1)];
}

/** Whether `to` comes after `from` (Archived never does: it's set from the stage buttons). */
function isLaterStage(to: BatchStatus, from: BatchStatus): boolean {
  // An archived or split batch isn't on the way through the stages: a stage entry only records history
  // there, and never brings the batch back out.
  if (from === 'archived' || from === 'split') return false;
  return to !== 'archived' && STAGE_ORDER.indexOf(to) > STAGE_ORDER.indexOf(from);
}

/**
 * What a new entry can be, most used first, as the Add entry grid shows them. Fining, Nutrients and
 * Yeast pitched are Ingredient entries now, titled by the ingredient's category; older entries of
 * those types keep their own.
 */
// An Estimated ABV entry is made from Gravity ("No reading? Enter an estimated ABV"), so it has no button of its own.
const ENTRY_ORDER: EventType[] = ['gravity', 'ingredient', 'tasting', 'note', 'status', 'rack', 'feeding', 'stabilize', 'carbonate', 'temperature', 'ph', 'moved'];
const SHORT_LABELS: Partial<Record<EventType, string>> = { gravity: 'Gravity', status: 'Stage change' };
/**
 * The grid button an entry type is under: an Estimated ABV is a kind of gravity entry, and step feeding
 * and backsweetening are both Sugar added (whether it ferments decides which).
 */
const gridChoice = (type: EventType): EventType => (type === 'estimate' ? 'gravity' : type === 'backsweeten' ? 'feeding' : type);
const GRID_LABELS: Partial<Record<EventType, string>> = { status: 'Stage change', feeding: 'Sugar added' };
const ENTRY_CHOICES = ENTRY_ORDER.map((id) => ({ id, label: GRID_LABELS[id] ?? EVENT_TYPES.find((t) => t.id === id)?.label ?? id }));

/** Adds a timeline entry, or edits one: its kind, date, reading and note. */
export function EventSheet({ batch, settings, existing, startType, onClose, onRestart, onLogged, onStabilized, onSecondary, onSeveral }: EventSheetProps) {
  const isStage = existing?.type === 'status';
  // "Batch rating" entries come from the rating slider; they are edited, not added, here.
  const isReview = existing?.type === 'review';
  // The OG's entry: its value is the batch's OG, so it stays a gravity reading and is never the final one.
  const isOg = existing?.type === 'gravity' && existing.og === true;
  const [type, setType] = useState<EventType>(existing?.type ?? startType ?? 'gravity');
  const [reminding, setReminding] = useState(false);
  // A new stage change starts on the stage after the timeline's latest (see below), unless one is picked.
  const [pickedStage, setStage] = useState<BatchStatus | null>(existing ? (existing.toStatus ?? stageFromNote(existing.note ?? '') ?? batch.status) : null);
  const [date, setDate] = useState(existing ? existing.date.slice(0, 16) : nowLocal());
  const [value, setValue] = useState(existing ? valueToInput(existing, settings) : '');
  const [place, setPlace] = useState(existing?.place ?? '');
  const [tempUnit, setTempUnit] = useState<TempUnit>(existing?.tempUnit ?? settings.tempUnit);
  // An old stage entry's note is its title, so it starts empty here.
  const [note, setNote] = useState(isStage && !existing?.toStatus ? '' : (existing?.note ?? ''));
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Removing a bottling: its bottles in the cellar can go with it (ticked to start).
  const cellarNow = useQuery(() => (existing && isBottledEntry(existing) ? cellar.list() : Promise.resolve([])), [existing?.id]);
  const bottlesOf = existing && isBottledEntry(existing) && existing.note ? bottlingCellarEntries(existing, cellarNow ?? []) : [];
  const [removeBottles, setRemoveBottles] = useState(true);
  // Sugar added: ticking "This will ferment" makes it a step feeding, unticked a backsweetening.
  // An older backsweetening marked to ferment stays one, with the box ticked.
  const [ferments, setFerments] = useState(existing?.ferments === true);
  const keepsBacksweeten = existing?.type === 'backsweeten';
  // Gravity readings: whether this is the final gravity. Off unless ticked; a batch has only one.
  const [isFinal, setIsFinal] = useState(existing?.final === true);
  // The same ingredient fields as the batch's ingredient sheet, with the date in place of the stage.
  const ingredient = useIngredientFields(
    existing?.type === 'ingredient' ? { name: existing.ingredient ?? '', amount: existing.amount ?? '', quantity: existing.quantity, unit: existing.unit, ingredientId: existing.ingredientId } : null,
    settings.units === 'us' ? 'lb' : 'g',
  );
  // The batch ingredient this entry logged, if it's still on the list: offered to update along with it.
  const linkedLine = existing?.ingredientLineId ? batch.ingredients.find((l) => l.id === existing.ingredientLineId) : undefined;
  const [updateList, setUpdateList] = useState(true);
  // New ingredient entries also add the ingredient to the batch's list, ticked off, in the current stage.
  // Older entries that aren't on the list can be added too, but aren't by default.
  const [addToList, setAddToList] = useState(!existing);
  const [method, setMethod] = useState(existing?.method ?? STABILIZE_METHODS[0]);
  // Pasteurization's temperature and hold time, both optional.
  const [pasteurTemp, setPasteurTemp] = useState(existing?.type === 'stabilize' && existing.value != null ? tempToInput(existing.value, existing.tempUnit ?? settings.tempUnit) : '');
  const [minutes, setMinutes] = useState(existing?.minutes != null ? String(existing.minutes) : '');
  // Carbonated: how and how fizzy, plus the priming sugar (natural) or pressure (forced), both optional.
  const [carbMethod, setCarbMethod] = useState<CarbMethod>(existing?.carbMethod ?? 'natural');
  const [carbLevel, setCarbLevel] = useState<CarbLevel>(existing?.carbLevel ?? 'sparkling');
  const [primer, setPrimer] = useState(existing?.primer ?? PRIMING_SUGARS[0]);
  const [primerAmount, setPrimerAmount] = useState(existing?.primerAmount ?? '');
  const [psi, setPsi] = useState(existing?.psi != null ? String(existing.psi) : '');
  const [rating, setRating] = useState<number | null>(existing?.rating ?? null);
  // Racking: the vessel it went into. Shown only once you have vessels (More → Equipment).
  const [rackFills, setRackFills] = useState<VesselFill[]>(existing ? (rackedInto(existing) ?? []) : []);

  const [taster, setTaster] = useState(existing?.taster ?? '');
  // New tastings set the batch rating by default. Editing an old tasting leaves the batch alone unless ticked.
  const [setAsBatch, setSetAsBatch] = useState(!existing);
  const allEntries = useQuery(() => events.list());
  const knownTasters = [...new Set((allEntries ?? []).map((e) => e.taster?.trim()).filter((t): t is string => !!t))].sort();

  // How sweet the backsweetened gravity is, as it's typed.
  const typedSg = parseNum(value);
  const sweetness = typedSg != null && typedSg >= 0.98 && typedSg <= 1.2 ? sweetnessOf(typedSg) : null;
  // A new Stage change entry: records a stage and when, for a past brew or a change made earlier.
  const newStage = !existing && type === 'status';
  const batchEntries = (allEntries ?? []).filter((e) => e.batchId === batch.id && !e.deletedAt);
  const stageEntries = batchEntries.filter((e) => e.type === 'status' && e.toStatus && e.id !== existing?.id);
  // The timeline's latest stage: its newest stage change, or Primary (where its first entries are)
  // when it has none. A new stage change starts on the one after it.
  const latestOnTimeline =
    [...stageEntries]
      .filter((e) => e.toStatus !== 'archived' && e.toStatus !== 'split')
      .sort((a, b) => a.date.localeCompare(b.date))
      .pop()?.toStatus ?? (batch.status === 'planned' ? 'planned' : 'primary');
  const stage = pickedStage ?? nextStage(latestOnTimeline);
  // The newest stage entry decides the batch's stage; an older one only records history.
  const stageIsNewest = !stageEntries.some((e) => e.date.slice(0, 16) > (date || nowLocal()));
  // A stage change on the timeline only moves the batch forward; the stage buttons move it back.
  const stageMovesBatch = stageIsNewest && isLaterStage(stage, batch.status);
  // Removing the latest stage change takes the batch back to the stage before it.
  // A Batch rating entry that the batch's current rating came from: the latest one, with the same rating.
  // Editing it changes the batch rating too; an older one, or one a tasting has since replaced, doesn't.
  const drivesBatchRating =
    isReview && existing != null && existing.rating === batch.rating &&
    !batchEntries.some((e) => e.type === 'review' && e.id !== existing.id && e.date > existing.date);
  const removalGoesBackTo = existing ? stageAfterRemoving(existing, batch.status, batchEntries) : null;
  // An ingredient added to the batch's list goes in the stage the batch was in on the entry's date,
  // unless one is picked.
  const [pickedLineStage, setLineStage] = useState<IngredientStage | null>(null);
  const lineStage = pickedLineStage ?? ingredientStageAt(date || nowLocal(), batch.status, batchEntries);
  const [final, setFinal] = useState<FinalReading>(NO_FINAL_READING);
  // Moving from fermenting to Aging or Bottled this way asks for the final reading, as the stage buttons do.
  const stageAsksFinal = newStage && stageMovesBatch && (stage === 'aging' || stage === 'bottled') && !isFermentationComplete(batch) && !finalReading(batchEntries);
  const kind = isStage ? undefined : isReview ? 'rating' : EVENT_TYPES.find((t) => t.id === type)?.value;
  const pasteurizing = kind === 'method' && method === 'Pasteurization';
  // The batch's current final gravity reading, other than this one.
  const otherFinal = finalReading((allEntries ?? []).filter((e) => e.batchId === batch.id && e.id !== existing?.id));
  // A step feeding, or a backsweetening ticked to ferment, logged after the final reading.
  const fermentingSugar = type === 'feeding' || (type === 'backsweeten' && ferments);
  // Only shown: the final reading keeps its mark, and counts again if this sugar is unticked or removed.
  const pausesFinal = !!otherFinal && fermentingSugar && (date || nowLocal()) >= otherFinal.date.slice(0, 16);

  // Photos: a new entry's wait until it's saved (under the id it will have); an entry's own show here.
  const [entryId] = useState(() => newId());
  const [pendingPhotos, setPendingPhotos] = useState<ReadyPhoto[]>([]);
  const entryPhotos = (useQuery(() => photoStore.list()) ?? []).filter((p) => !!existing && p.eventId === existing.id && p.bytes > 0);
  const [deletingPhoto, setDeletingPhoto] = useState<Photo | null>(null);

  const save = async () => {
    let parsed: number | null = null;
    if (kind === 'sg') {
      parsed = parseNum(value);
      if (parsed == null || parsed < 0.98 || parsed > 1.2) return setError('Enter a gravity between 0.980 and 1.200, such as 1.045.');
    } else if (kind === 'temp') {
      parsed = tempFromInput(value, tempUnit);
      if (parsed == null) return setError('Enter a temperature.');
    } else if (kind === 'ph') {
      parsed = parseNum(value);
      if (parsed == null || parsed < 0 || parsed > 14) return setError('Enter a pH between 0 and 14.');
    } else if (kind === 'abv') {
      parsed = parseNum(value.replace('%', ''));
      if (parsed == null || parsed < 0 || parsed > 25) return setError('Enter an ABV between 0 and 25, such as 12.');
    } else if (kind === 'sg-after' && value.trim() !== '') {
      parsed = parseNum(value);
      if (parsed == null || parsed < 0.98 || parsed > 1.2) return setError('Enter the gravity after adding, between 0.980 and 1.200, or leave it empty.');
    } else if (pasteurizing) {
      if (pasteurTemp.trim() !== '') {
        parsed = tempFromInput(pasteurTemp, tempUnit);
        if (parsed == null) return setError('Enter the temperature, or leave it empty.');
      }
      if (minutes.trim() !== '' && !((parseNum(minutes) ?? -1) > 0)) return setError('Enter how many minutes, or leave it empty.');
    } else if (kind === 'carb' && carbMethod === 'forced' && psi.trim() !== '' && !((parseNum(psi) ?? -1) > 0 && (parseNum(psi) ?? 99) <= 60)) {
      return setError('Enter the pressure in PSI, between 1 and 60, or leave it empty.');
    } else if (kind === 'place' && !place.trim()) {
      return setError('Enter where the batch went, such as Basement.');
    } else if (kind === 'ingredient' && !ingredient.name.trim()) {
      return setError('Enter what you added, such as Oak cubes.');
    } else if (isReview && rating == null) {
      return setError('Pick a rating, or remove this entry.');
    }

    const picked = kind === 'ingredient' ? await ingredient.commit() : null;
    const fields = {
      id: existing?.id ?? entryId,
      batchId: batch.id,
      date: date || nowLocal(),
      note: note.trim(),
      value: parsed,
      place: kind === 'place' ? place.trim() : undefined,
      ferments: type === 'backsweeten' && ferments ? true : undefined,
      ingredient: picked?.name,
      amount: picked?.amount,
      quantity: picked?.quantity,
      unit: picked?.unit,
      ingredientId: picked?.ingredientId,
      method: kind === 'method' ? method : undefined,
      carbMethod: kind === 'carb' ? carbMethod : undefined,
      carbLevel: kind === 'carb' ? carbLevel : undefined,
      primer: kind === 'carb' && carbMethod === 'natural' ? primer : undefined,
      primerAmount: kind === 'carb' && carbMethod === 'natural' && primerAmount.trim() ? primerAmount.trim() : undefined,
      psi: kind === 'carb' && carbMethod === 'forced' && psi.trim() !== '' ? (parseNum(psi) ?? undefined) : undefined,
      rating: kind === 'rating' ? rating : undefined,
      taster: type === 'tasting' && taster.trim() ? taster.trim() : undefined,
      tempUnit: kind === 'temp' || (pasteurizing && parsed != null) ? tempUnit : undefined,
      minutes: pasteurizing && minutes.trim() !== '' ? (parseNum(minutes) ?? undefined) : undefined,
      // Unticking a final reading keeps it marked as a former final (a measurement, never sugar).
      final: type === 'gravity' && !isOg ? (isFinal ? true : existing?.final != null ? false : undefined) : undefined,
      // Racking with vessels tracked: where it went, and (for a new entry) where it came from.
      ...(type === 'rack' && (rackFills.length > 0 || (existing && rackedInto(existing) !== undefined) || (!existing && fillsOf(batch).length > 0))
        ? { vessels: normalizeFills(rackFills), fromVessels: existing ? rackedFrom(existing) : fillsOf(batch), fromVolumeL: existing ? existing.fromVolumeL : batch.volumeL }
        : {}),
    };
    if (newStage) {
      if (stageAsksFinal) {
        const problem = finalReadingError(final, batch.startDate);
        if (problem) return setError(problem);
      }
      // Where the batch was before this change: the stage entry just before it, or the batch's stage now.
      // Archiving and splitting aren't stages a batch moves on from, so they're skipped.
      const before = [...stageEntries]
        .filter((e) => e.date.slice(0, 16) <= fields.date && e.toStatus !== 'archived' && e.toStatus !== 'split')
        .sort((a, b) => a.date.localeCompare(b.date))
        .pop();
      const fromStatus = stageMovesBatch ? batch.status : (before?.toStatus ?? (batch.status === 'planned' ? 'planned' : 'primary'));
      if (stageAsksFinal) await saveFinalReading(batch.id, { ...final, date: final.date || fields.date }, fields.date);
      await events.save({ ...fields, type: 'status', value: null, toStatus: stage, fromStatus, auto: false });
      if (stageMovesBatch) {
        // A planned batch started when this says: its start date (and schedule) move to then.
        const saved = await batches.save({ ...batch, ...startedPatch(batch, stage, fields.date), status: stage });
        if (saved.startDate !== batch.startDate) await syncOgEntry(saved, batch.startDate);
      }
      await savePhotos(pendingPhotos, { batchId: batch.id, eventId: fields.id });
      toast(stageMovesBatch ? `Moved to ${statusLabel(stage)}` : 'Added to the timeline');
      onClose();
      if (stageMovesBatch && stage === 'secondary') onSecondary?.();
      return;
    }
    if (existing && isStage) {
      // Editing a stage entry by hand makes it permanent: stage taps later the same day add a new entry instead of replacing it.
      await events.save({ ...existing, ...fields, value: null, toStatus: stage, auto: false });
      // The newest stage entry moves the batch forward, never back.
      if (stageMovesBatch) await batches.save({ ...batch, status: stage });
    } else if (existing && isOg) {
      await events.save({ ...existing, ...fields, type, og: true });
      if (parsed !== batch.og) await batches.save({ ...batch, og: parsed });
    } else if (existing && isReview) {
      // Editing a rating entry by hand keeps it, even if the batch rating changes again today.
      await events.save({ ...existing, ...fields, auto: false });
      if (drivesBatchRating && rating !== batch.rating) await batches.save({ ...batch, rating });
    } else if (existing && kind === 'ingredient' && linkedLine) {
      await events.save({ ...existing, ...fields, type });
      if (updateList) await batches.save({ ...batch, ingredients: batch.ingredients.map((l) => (l.id === linkedLine.id ? lineFromEntry(l, fields) : l)) });
    } else if (kind === 'ingredient' && addToList) {
      const line: IngredientLine = { id: newId(), name: picked?.name ?? '', amount: picked?.amount ?? '', quantity: picked?.quantity, unit: picked?.unit, ingredientId: picked?.ingredientId, stage: lineStage };
      line.cost = currentCost(line, await ingredients.list());
      await batches.save({ ...batch, ingredients: [...batch.ingredients, line] });
      await events.save({ ...(existing ?? {}), ...fields, type, ingredientLineId: line.id });
    } else if (existing) {
      await events.save({ ...existing, ...fields, type });
    } else {
      await events.save({ ...fields, type });
    }
    // "Set as the batch rating": updates the batch only. The tasting itself is the timeline record,
    // so no separate "Batch rating" entry is added or replaced.
    // Only one final gravity: a new one takes over from any other marked final.
    if (fields.final) for (const other of markedFinals(batchEntries)) if (other.id !== existing?.id) await events.save({ ...other, final: false });
    const rateBatch = type === 'tasting' && setAsBatch && rating != null && rating !== batch.rating;
    if (rateBatch) await batches.save({ ...batch, rating });
    // Racking moves the batch's vessel: a new entry always, an edited one if it's the latest racking.
    if (type === 'rack' && 'vessels' in fields) {
      const into = normalizeFills(rackFills);
      const moves = !existing || (isLatestRack(existing, batchEntries) && sameFills(rackedInto(existing) ?? [], fillsOf(batch)));
      if (moves && !sameFills(into, fillsOf(batch))) await batches.save(withVessels(batch, into));
    }
    if (pendingPhotos.length) await savePhotos(pendingPhotos, { batchId: batch.id, eventId: fields.id });
    const reratedBatch = rateBatch || (drivesBatchRating && rating !== batch.rating);
    toast(reratedBatch ? (existing ? 'Entry updated, and the batch rating too' : 'Saved, and the batch rating updated') : existing ? 'Entry updated' : 'Added to the timeline');
    onClose();
    onLogged?.({ ...(existing ?? {}), ...fields, type }, existing);
    // Sugar that ferments, added to a batch past fermentation: offer to move it back to Secondary.
    const fermentedBefore = existing?.type === 'feeding' || existing?.ferments === true;
    if (fermentingSugar && !fermentedBefore && isFermentationComplete(batch)) onRestart();
    // Stabilizing stops fermentation, so offer to finish it: the final reading and the move to Aging.
    if (type === 'stabilize' && !existing && (batch.status === 'primary' || batch.status === 'secondary')) onStabilized();
    // Racked into several vessels: offer sub-batches.
    if (type === 'rack' && !existing && rackFills.length > 1) onSeveral?.(normalizeFills(rackFills), fields.date);
  };

  const whenField = (
    <Field label="When">
      <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
    </Field>
  );

  return (
    <Sheet title={isOg ? 'Original gravity' : existing ? 'Edit entry' : 'Add to timeline'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {isReview ? (
          <p className="field-hint">
            {drivesBatchRating
              ? 'Logged when the batch rating was set. Changing it here changes the batch rating too. Removing this entry keeps the batch rating.'
              : "Logged when the batch rating was set. The batch's rating has changed since, so changing this entry only changes the timeline."}
          </p>
        ) : isStage ? (
          <Field label="Stage">
            <select value={stage} onChange={(e) => setStage(e.target.value as BatchStatus)}>
              {BATCH_STATUSES.filter((s) => s.id !== 'split').map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id === 'bottled' ? 'Bottled' : `Moved to ${statusLabel(s.id)}`}
                </option>
              ))}
            </select>
          </Field>
        ) : isOg ? null : (
          <fieldset className="entry-types">
            <legend className="field-label">What happened?</legend>
            <div className="entry-grid" role="radiogroup" aria-label="What happened?">
              {/* An older Fining, Nutrients or Yeast pitched entry keeps its own type. */}
              {[...ENTRY_CHOICES, ...(ENTRY_CHOICES.some((t) => t.id === gridChoice(type)) ? [] : [{ id: type, label: eventLabel(type) }])].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={gridChoice(type) === t.id}
                  aria-label={t.label}
                  className="entry-choice"
                  onClick={() => {
                    if (gridChoice(type) === t.id) return;
                    // Sugar added while fermenting is a step feed; later, it's backsweetening.
                    setType(t.id === 'feeding' && !['planned', 'primary', 'secondary'].includes(batch.status) ? 'backsweeten' : t.id);
                    setValue('');
                    setError('');
                  }}
                >
                  <Icon name={EVENT_ICONS[t.id]} size={22} />
                  <span>{SHORT_LABELS[t.id] ?? t.label}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {newStage && (
          <>
            <Field label="Move to" hint={
                !stageIsNewest
                  ? 'Earlier than the latest stage change, so this only records when it happened.'
                  : stage === batch.status
                    ? 'The batch is already in this stage; this records when it got there.'
                    : stageMovesBatch
                      ? 'The batch moves to this stage.'
                      : `The batch is already in ${statusLabel(batch.status)}, so this only records when it happened. Use the stage buttons at the top to move it back.`
              }>
              <select name="stage" value={stage} onChange={(e) => setStage(e.target.value as BatchStatus)}>
                {BATCH_STATUSES.filter((s) => s.id !== 'archived' && s.id !== 'split').map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            {whenField}
            {stageAsksFinal && (
              <>
                <h3 className="stage-divider">Final reading</h3>
                <FinalReadingFields value={{ ...final, date: final.date || date }} onChange={setFinal} abvSoFar={batchAbv(batch, batchEntries)} />
              </>
            )}
          </>
        )}
        {kind === 'sg' && (
          <Field
            label={isOg ? 'Original gravity' : 'Specific gravity'}
            hint={isOg ? "The batch's OG: changing it here changes the OG. If you took it after starting the batch, set When to that day." : 'Read it off your hydrometer, for example 1.045.'}
          >
            <input name="gravity" type="text" inputMode="decimal" value={value} placeholder="1.045" autoFocus={!existing} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        {type === 'gravity' && !isStage && !isOg && (
          <>
            <label className="check-field">
              <input name="final" type="checkbox" checked={isFinal} onChange={(e) => setIsFinal(e.target.checked)} />
              Final gravity reading
            </label>
            <p className={otherFinal ? 'field-hint final-hint' : 'field-hint'}>
              {otherFinal
                ? isFinal
                  ? `This reading will become your new final gravity, replacing ${fmtSG(otherFinal.value)} from ${fmtDateShort(otherFinal.date)}.`
                  : `This batch already has a final gravity reading: ${fmtSG(otherFinal.value)} on ${fmtDateShort(otherFinal.date)}.`
                : isFinal
                  ? 'Where fermentation ended. Moving to Aging or bottling won\'t ask for it again.'
                  : 'Tick this for the reading where fermentation ended.'}
            </p>
          </>
        )}
        {type === 'gravity' && !existing && (
          <button
            type="button"
            className="btn btn-quiet btn-small"
            // Start the estimate at the ABV so far, so it's easy to keep or adjust.
            onClick={() => {
              const soFar = batchAbv(batch, batchEntries);
              setType('estimate');
              setValue(soFar != null ? soFar.toFixed(1) : '');
              setError('');
            }}
          >
            No reading? Enter an estimated ABV
          </button>
        )}
        {kind === 'temp' && (
          <UnitField
            label="Temperature"
            value={value}
            placeholder={tempUnit === 'F' ? '68' : '20'}
            onChange={setValue}
            unit={tempUnit}
            units={TEMP_UNITS}
            onUnit={setTempUnit}
            hint={tempUnit !== settings.tempUnit && tempFromInput(value, tempUnit) != null ? `= ${fmtTemp(tempFromInput(value, tempUnit), settings.tempUnit)}` : undefined}
          />
        )}
        {kind === 'ph' && (
          <Field label="pH">
            <input type="text" inputMode="decimal" value={value} placeholder="3.6" onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        {kind === 'sg-after' && (
          <>
            <Field label="Gravity after adding (optional)" hint="Take a reading once it is mixed in, so the added sugar is counted.">
              <input type="text" inputMode="decimal" value={value} placeholder="1.030" onChange={(e) => setValue(e.target.value)} />
            </Field>
            {type === 'backsweeten' && sweetness && (
              <p className="sweetness" aria-live="polite">
                <strong>{sweetness.label}</strong> <span className="muted">({sweetness.range})</span>
              </p>
            )}
            <label className="check-field">
              <input name="fermenting-sugar"
                type="checkbox"
                checked={fermentingSugar}
                onChange={(e) => {
                  if (keepsBacksweeten) return setFerments(e.target.checked);
                  setType(e.target.checked ? 'feeding' : 'backsweeten');
                  setFerments(false);
                }}
              />
              This will ferment (step feed)
            </label>
            <p className="field-hint">
              {fermentingSugar
                ? `${type === 'feeding' ? 'A step feeding: the' : 'The'} added sugar raises the potential ABV.`
                : 'Backsweetening, to sweeten the finished batch. Tick this if you expect the sugar to ferment.'}
            </p>
          </>
        )}
        {kind === 'ingredient' && ingredient.fields}
        {kind === 'ingredient' && ingredient.stockWarning}
        {kind === 'ingredient' && whenField}
        {kind === 'ingredient' && linkedLine && (
          <label className="check-field">
            <input name="update-list" type="checkbox" checked={updateList} onChange={(e) => setUpdateList(e.target.checked)} />
            Also update batch ingredients
          </label>
        )}
        {kind === 'ingredient' && !linkedLine && (
          <label className="check-field">
            <input name="add-to-list" type="checkbox" checked={addToList} onChange={(e) => setAddToList(e.target.checked)} />
            Add to batch ingredients
          </label>
        )}
        {kind === 'ingredient' && !linkedLine && addToList && (
          <Field label="Stage" hint={pickedLineStage ? undefined : 'Secondary while the batch was in Secondary on this date, otherwise Primary.'}>
            <select value={lineStage} onChange={(e) => setLineStage(e.target.value as IngredientStage)}>
              {INGREDIENT_STAGES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'method' && (
          <Field label="Method">
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {STABILIZE_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'carb' && (
          <>
            <div className="field">
              <span className="field-label">Method</span>
              <Segmented label="Method" value={carbMethod} options={CARB_METHODS} onChange={(m) => { setError(''); setCarbMethod(m); }} />
              <span className="field-hint">{carbMethod === 'natural' ? 'Primed with sugar, in bottles or a keg.' : 'CO₂ from a tank, in a keg.'}</span>
            </div>
            <div className="field">
              <span className="field-label">How fizzy</span>
              <Segmented label="How fizzy" value={carbLevel} options={CARB_LEVELS} onChange={setCarbLevel} />
              <span className="field-hint">{carbLevel === 'petillant' ? 'Lightly sparkling.' : 'Fully sparkling, like Champagne.'}</span>
            </div>
            {carbMethod === 'natural' ? (
              <div className="form-pair">
                <Field label="Primed with">
                  <select value={primer} onChange={(e) => setPrimer(e.target.value)}>
                    {PRIMING_SUGARS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Amount (optional)">
                  <input type="text" value={primerAmount} placeholder="3/4 cup" onChange={(e) => setPrimerAmount(e.target.value)} />
                </Field>
              </div>
            ) : (
              <Field label="Pressure (PSI, optional)">
                <input type="text" inputMode="decimal" value={psi} placeholder="12" onChange={(e) => { setError(''); setPsi(e.target.value); }} />
              </Field>
            )}
          </>
        )}
        {pasteurizing && (
          <div className="form-pair">
            <UnitField
              label="Temperature (optional)"
              value={pasteurTemp}
              placeholder={tempUnit === 'F' ? '140' : '60'}
              onChange={setPasteurTemp}
              unit={tempUnit}
              units={TEMP_UNITS}
              onUnit={setTempUnit}
            />
            <Field label="Time (minutes)">
              <input type="text" inputMode="decimal" value={minutes} placeholder="22" onChange={(e) => setMinutes(e.target.value)} />
            </Field>
          </div>
        )}
        {kind === 'rating' && (
          <>
            <RatingInput value={rating} onChange={setRating} />
            {type === 'tasting' && (
              <>
                <label className="check-field">
                  <input name="set-as-batch" type="checkbox" checked={setAsBatch && rating != null} disabled={rating == null} onChange={(e) => setSetAsBatch(e.target.checked)} />
                  Set as the batch rating
                </label>
                {setAsBatch && rating != null && batch.rating != null && batch.rating !== rating && (
                  <p className="field-hint">Replaces the current batch rating of {fmtRating(batch.rating)}.</p>
                )}
                <Field label="Taster (optional)" hint="Leave empty if it was you.">
                  <input type="text" list="known-tasters" value={taster} placeholder="Sam" onChange={(e) => setTaster(e.target.value)} />
                </Field>
                <datalist id="known-tasters">
                  {knownTasters.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </>
            )}
          </>
        )}
        {kind === 'abv' && (
          <>
            <Field label="Estimated ABV (%)" hint="Shown with ≈. A gravity reading logged after it replaces it.">
              <input type="text" inputMode="decimal" value={value} placeholder="12" autoFocus={!existing} onChange={(e) => setValue(e.target.value)} />
            </Field>
            {!existing && (
              <button
                type="button"
                className="btn btn-quiet btn-small"
                onClick={() => {
                  setType('gravity');
                  setValue('');
                  setError('');
                }}
              >
                Enter a gravity reading instead
              </button>
            )}
          </>
        )}
        {pausesFinal && otherFinal && (
          <p className="warning" role="note">
            Fermentation isn't over while this sugar ferments, so the {fmtSG(otherFinal.value)} reading on {fmtDateShort(otherFinal.date)} won't count as the final gravity. Untick "This will ferment" and it counts again.
          </p>
        )}
        {kind === 'place' && (
          <Field label="Where to?" hint="Somewhere you keep batches, such as Basement or Closet shelf.">
            <input type="text" value={place} placeholder="Basement" autoFocus={!existing} onChange={(e) => setPlace(e.target.value)} />
          </Field>
        )}
        {type === 'rack' && (
          <VesselField
            label="Racked into"
            value={rackFills}
            onChange={setRackFills}
            changesVolume
            batch={batch}
            unit={volumeUnitOf(settings)}
            noneLabel={fillsOf(batch).length || (existing && rackedInto(existing)?.length) ? 'Somewhere not tracked' : 'Not tracked'}
            current={(existing ? rackedFrom(existing) : fillsOf(batch)).map((f) => f.vesselId)}
          />
        )}
        {kind !== 'ingredient' && !newStage && whenField}
        <Field label="Note (optional)">
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="entry-photos" role="group" aria-label="Photos">
          {entryPhotos.map((p) => (
            <button key={p.id} type="button" className="entry-photo" aria-label={`Delete this photo${p.caption ? `: ${p.caption}` : ''}`} onClick={() => setDeletingPhoto(p)}>
              <PhotoImg photo={p} alt="" />
              <span className="entry-photo-x">
                <Icon name="close" size={14} />
              </span>
            </button>
          ))}
          {pendingPhotos.map((p, n) => (
            <PendingThumb key={n} photo={p} onRemove={() => setPendingPhotos((all) => all.filter((_, i) => i !== n))} />
          ))}
          <AddPhotoButton
            className="btn btn-small"
            onReady={async (ready) => {
              // An entry already saved gets them now; a new one when it's saved.
              if (existing) await savePhotos(ready, { batchId: batch.id, eventId: existing.id });
              else setPendingPhotos((all) => [...all, ...ready]);
            }}
          >
            <Icon name="camera" size={18} />
            Add photo
          </AddPhotoButton>
        </div>
        {deletingPhoto && (
          <ConfirmSheet
            title="Delete this photo?"
            message="It is removed from this entry and the batch's photos. A backup you saved before still has it."
            confirmLabel="Delete"
            onClose={() => setDeletingPhoto(null)}
            onConfirm={async () => {
              const photo = deletingPhoto;
              setDeletingPhoto(null);
              await photoStore.remove(photo.id);
              toast('Photo deleted');
            }}
          />
        )}
        {isStage && existing?.auto && (
          <p className="field-hint">Saving changes here keeps this entry, even if you tap another stage later today.</p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {existing ? 'Save changes' : 'Save entry'}
        </button>
        {/* A reminder that follows from this entry, such as another reading in 3 days. */}
        {existing && !isReview && batch.status !== 'archived' && (
          <button type="button" className="btn btn-block" onClick={() => setReminding(true)}>
            <Icon name="bell" size={20} />
            Remind me…
          </button>
        )}
        {existing &&
          (confirmingDelete ? (
            <div className="confirm-inline" role="group" aria-label="Confirm removal">
              <p>
                {isOg
                  ? "Remove the OG? This also clears the batch's original gravity."
                  : removalGoesBackTo
                    ? `Remove this entry? It's the latest stage change, so the batch goes back to ${statusLabel(removalGoesBackTo)}.`
                    : 'Remove this entry from the timeline?'}
              </p>
              {bottlesOf.length > 0 && (
                <label className="check-field">
                  <input name="remove-bottles" type="checkbox" checked={removeBottles} onChange={(e) => setRemoveBottles(e.target.checked)} />
                  <span>
                    Also remove its {plural(bottlesOf.reduce((sum, c) => sum + c.count, 0), 'bottle')} from the cellar
                    <span className="field-hint"> Untick to keep them there, without this bottling on the timeline.</span>
                  </span>
                </label>
              )}
              <div className="button-row">
                <button type="button" className="btn" onClick={() => setConfirmingDelete(false)}>
                  Keep it
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={async () => {
                    await events.remove(existing.id);
                    // Its bottles, if asked: the bottles and closures they took come back with them.
                    if (removeBottles) for (const c of bottlesOf) await cellar.remove(c.id);
                    if (isOg) await batches.save({ ...batch, og: null });
                    if (removalGoesBackTo) {
                      // Back to Planned: its planned start date (and pitch time) come back.
                      const saved = await batches.save({ ...batch, ...backToPlannedPatch(batch, removalGoesBackTo), status: removalGoesBackTo, ...(batch.status === 'archived' ? { statusBeforeArchive: null } : {}) });
                      if (saved.startDate !== batch.startDate) await syncOgEntry(saved, batch.startDate);
                    }
                    // Removing the racking that moved it puts it back in the vessel it came from.
                    const back = fillsAfterRemovingRack(existing, batch, batchEntries);
                    if (!sameFills(back, fillsOf(batch))) await batches.save({ ...withVessels(batch, back), volumeL: existing.fromVolumeL ?? batch.volumeL });
                    toast(removeBottles && bottlesOf.length ? 'Bottling and its bottles removed' : isOg ? 'OG removed' : removalGoesBackTo ? `Entry removed; back to ${statusLabel(removalGoesBackTo)}` : 'Entry removed');
                    onClose();
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => setConfirmingDelete(true)}>
              <Icon name="trash" size={20} />
              Remove entry
            </button>
          ))}
      </form>
      {kind === 'ingredient' && ingredient.sheet}
      {reminding && existing && (
        <ReminderSheet
          batch={batch}
          start={(() => {
            const s = suggestion(existing, batch, []);
            return s ? { kind: s.kind, days: s.days, repeat: s.repeat, text: s.text } : { kind: kindOfEntry(existing) ?? 'other', days: 3 };
          })()}
          onClose={() => setReminding(false)}
        />
      )}
    </Sheet>
  );
}

/** A photo picked for a new entry, not saved yet: tap to take it off. */
function PendingThumb({ photo, onRemove }: { photo: ReadyPhoto; onRemove: () => void }) {
  const url = useBlobUrl(photo.thumb);
  return (
    <button type="button" className="entry-photo entry-photo-pending" aria-label="Remove this photo" onClick={onRemove}>
      {url && <img src={url} alt="" />}
      <span className="entry-photo-x">
        <Icon name="close" size={14} />
      </span>
    </button>
  );
}
