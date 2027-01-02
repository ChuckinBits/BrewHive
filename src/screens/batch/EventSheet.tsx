// Adding or editing a timeline entry: the Add entry grid and every kind of entry's fields.

import { useFruitEntry } from '../../components/FruitSum.tsx';
import { gravityFromBrix, sgToBrix } from '../../lib/calc.ts';
import { Fragment, useEffect, useRef, useState } from 'react';
import { batches, cellar, events, ingredients, photos as photoStore, pours, reminders, syncOgEntry, useFeature, useQuery } from '../../db/store.ts';
import { AddPhotoButton, savePhotos, type ReadyPhoto } from '../../components/PhotoSheet.tsx';
import { PhotoImg, useBlobUrl } from '../../components/PhotoImg.tsx';
import { BATCH_STATUSES, CARB_LEVELS, CARB_METHODS, EVENT_TYPES, PRIMING_SUGARS, type CarbLevel, type CarbMethod, eventLabel, INGREDIENT_STAGES, STABILIZE_METHODS, statusLabel, type Batch, type BatchEvent, type BeverageType, type BatchStatus, type EventType, type IngredientLine, type IngredientStage, type Photo, type Settings, type StabilizerPlan, type TempUnit, type VesselFill } from '../../db/types.ts';
import { useIngredientFields, type IngredientValue, type QuickGroup, type QuickItem } from '../../components/StagedIngredients.tsx';
import { AdditionField, additionError, logAdditions, type AdditionHandle, type AdditionStart } from './Additions.tsx';
import { currentCost } from '../../components/CostCard.tsx';
import { ConfirmSheet, Field, GRAVITY_UNITS, RatingInput, Segmented, Sheet, TEMP_UNITS, UnitField, toast } from '../../components/ui.tsx';
import { Icon } from '../../icons/Icon.tsx';
import { batchAbv, currentGravity, originalGravity, finalReading, markedFinals, pendingStabilizeStep, sweetnessOf, isFermentationComplete } from '../../lib/batch.ts';
import { malolacticOf } from '../../lib/wine.ts';
import { USUAL_UNIT, stabilizerOf, usualHint, usualQuantity, type Stabilizer } from '../../lib/stabilizers.ts';
import { fermentableOf, gravityAfterAddingAll, poundsOf } from '../../lib/sugar.ts';
import { parentOf, splitDateProblem, timelineOf } from '../../lib/split.ts';
import { knownPeople } from '../../lib/people.ts';
import { rackStages, type RackStage } from '../../lib/stages.ts';
import { unitsCompatible } from '../../lib/cost.ts';
import { addHours } from '../../lib/nutrients.ts';
import { useStock } from '../../lib/useStock.ts';
import { fmtAmount } from '../../lib/stock.ts';
import { ingredientStageAt, ingredientStageLabel, joinAmount, stageAfterRemoving } from '../../lib/stages.ts';
import { editLine, editParts, isSharedLine, lineTickedBy, partsOf, removePart, waitingLines, type AdditionLine } from '../../lib/additions.ts';
import { fmtDateShort, fmtRating, fmtSG, fmtTemp, fmtVolume, newId, nowLocal, parseNum, plural, tempFromInput, tempToInput, today } from '../../lib/format.ts';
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
  if (event.brix != null) return String(event.brix);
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
  /** A new Stage change to start on, and when: one the timeline is missing. */
  startStage?: { stage: BatchStatus; date: string } | null;
  onClose: () => void;
  /** Called after a backsweetening ticked to ferment is added to a batch that is past fermentation. */
  onRestart: () => void;
  /** Called with each entry saved, and what it was before an edit: BatchDetail offers stage moves from it. */
  onLogged?: (saved: Partial<BatchEvent>, before: BatchEvent | null) => void;
  /** Called after a Stabilized entry is added to a batch that is still fermenting. */
  onStabilized: () => void;
  /** Called after a new Stage change entry moves the batch to Secondary, to offer racking into a vessel. */
  onSecondary?: () => void;
  /**
   * Called after a new Racked entry that moves the batch on a stage (`stage`) or puts it in several
   * vessels (`several`, to offer sub-batches), or both.
   */
  onRacked?: (stage: RackStage | null, several: VesselFill[] | null, date: string) => void;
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
const ENTRY_ORDER: EventType[] = ['gravity', 'ingredient', 'tasting', 'note', 'status', 'rack', 'feeding', 'stabilize', 'carbonate', 'temperature', 'ph', 'moved', 'press', 'malolactic'];
/** Entries only some kinds of drink have. An entry of one keeps its button on any batch. */
const ONLY_FOR: Partial<Record<EventType, BeverageType[]>> = { press: ['wine'], malolactic: ['wine', 'cider'] };
const SHORT_LABELS: Partial<Record<EventType, string>> = { gravity: 'Gravity', status: 'Stage change' };
/**
 * The grid button an entry type is under: an Estimated ABV is a kind of gravity entry, and step feeding
 * and backsweetening are both Sugar added (whether it ferments decides which).
 */
const gridChoice = (type: EventType): EventType => (type === 'estimate' ? 'gravity' : type === 'backsweeten' ? 'feeding' : type);
const GRID_LABELS: Partial<Record<EventType, string>> = { status: 'Stage change', feeding: 'Sugar added' };
const ENTRY_CHOICES = ENTRY_ORDER.map((id) => ({ id, label: GRID_LABELS[id] ?? EVENT_TYPES.find((t) => t.id === id)?.label ?? id }));

/** A batch that was split has moved on: its stage and vessels are its sub-batches', so these aren't added to it. */
const NOT_ON_SPLIT: EventType[] = ['status', 'rack'];
/** The last minute of what a split batch shares, for a new entry's date to start at. */
const latestShared = (splitAt: string) => (splitAt.length === 10 ? `${splitAt}T00:00` : splitAt.slice(0, 16));

/** Adds a timeline entry, or edits one: its kind, date, reading and note. */
export function EventSheet({ batch, settings, existing, startType, startStage, onClose, onRestart, onLogged, onStabilized, onSecondary, onRacked }: EventSheetProps) {
  const isStage = existing?.type === 'status';
  // "Batch rating" entries come from the rating slider; they are edited, not added, here.
  const isReview = existing?.type === 'review';
  // The OG's entry: its value is the batch's OG, so it stays a gravity reading and is never the final one.
  const isOg = existing?.type === 'gravity' && existing.og === true;
  // A gravity reading can be typed in Brix: it's saved as the gravity it comes to, with the Brix beside it.
  const [readingUnit, setReadingUnit] = useState<'sg' | 'brix'>(existing?.brix != null ? 'brix' : 'sg');
  const [refractometer, setRefractometer] = useState(existing?.refractometer === true);
  const [type, setType] = useState<EventType>(existing?.type ?? startType ?? 'gravity');
  const [mlf, setMlf] = useState<'started' | 'finished'>(existing?.mlf ?? 'started');
  // A pH entry's other two: titratable acidity and free SO2.
  const [ta, setTa] = useState(existing?.ta != null ? String(existing.ta) : '');
  const [so2, setSo2] = useState(existing?.so2 != null ? String(existing.so2) : '');
  const [reminding, setReminding] = useState(false);
  // A new stage change starts on the stage after the timeline's latest (see below), unless one is picked.
  const [pickedStage, setStage] = useState<BatchStatus | null>(existing ? (existing.toStatus ?? stageFromNote(existing.note ?? '') ?? batch.status) : (startStage?.stage ?? null));
  const [date, setDate] = useState(existing ? existing.date.slice(0, 16) : batch.status === 'split' && batch.splitAt ? latestShared(batch.splitAt) : (startStage?.date ?? nowLocal()));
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
    existing?.type === 'ingredient' ? { name: existing.ingredient ?? '', amount: existing.amount ?? '', quantity: existing.quantity, unit: existing.unit, ingredientId: existing.ingredientId, dose: existing.dose } : null,
    settings.units === 'us' ? 'lb' : 'g',
    true,
    { volumeL: batch.volumeL ?? null, volumeLabel: batch.volumeL != null ? fmtVolume(batch.volumeL, batch.volumeUnit ?? volumeUnitOf(settings)) : undefined },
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
  // Racking with some loss: the batch keeps the volume it had before (by default), or takes the amounts.
  const rackBaseVolume = existing ? (existing.fromVolumeL ?? batch.volumeL ?? null) : (batch.volumeL ?? null);
  const [keepVolume, setKeepVolume] = useState(!existing || existing.fromVolumeL == null || batch.volumeL == null || Math.abs(batch.volumeL - existing.fromVolumeL) < 0.005);
  // A new Racked entry can move the batch on a stage: it stays where it is unless you pick one.
  const [rackStage, setRackStage] = useState<RackStage | 'stay'>('stay');
  const rackStageChoices = existing ? [] : rackStages(batch.status);

  const [taster, setTaster] = useState(existing?.taster ?? '');
  // New tastings set the batch rating by default. Editing an old tasting leaves the batch alone unless ticked.
  const [setAsBatch, setSetAsBatch] = useState(!existing);
  const allEntries = useQuery(() => events.list());
  // Removing an entry with ingredients logged as part of it (stabilizers, the honey of a backsweetening):
  // they can go with it (ticked to start), off the batch's ingredients too, so they're back in stock.
  const parts = existing ? (allEntries ?? []).filter((e) => e.partOf === existing.id && e.type === 'ingredient' && !e.deletedAt) : [];
  const [removeParts, setRemoveParts] = useState(true);
  // People who tasted before, and those gifted bottles: the same spelling keeps them one person in Statistics.
  const allPours = useQuery(() => pours.list());
  const knownTasters = knownPeople(allPours ?? [], allEntries ?? [], 'tasters');

  // How sweet the backsweetened gravity is, as it's typed.
  const typedSg = parseNum(value);
  const sweetness = typedSg != null && typedSg >= 0.98 && typedSg <= 1.2 ? sweetnessOf(typedSg) : null;
  // A new Stage change entry: records a stage and when, for a past brew or a change made earlier.
  const newStage = !existing && type === 'status';
  const batchEntries = (allEntries ?? []).filter((e) => e.batchId === batch.id && !e.deletedAt);
  const allBatches = useQuery(() => batches.list());
  // Readings come from the whole timeline: for a sub-batch, the batch it was split from up to the
  // split too, so its gravity now is the last reading before the split, not the OG it carried over.
  const timeline = allBatches && batch.parentId ? timelineOf(batch, allBatches, allEntries ?? []).events : batchEntries;
  const inBrix = type === 'gravity' && readingUnit === 'brix';
  const typedNumber = parseNum(value);
  const ogNow = originalGravity(batch, timeline);
  // The gravity typed, whichever unit it's in. Dry wines and meads read a little below 0 °Brix.
  const gravityTyped = typedNumber == null || (inBrix && (typedNumber < -6 || typedNumber > 45)) ? null : inBrix ? gravityFromBrix(typedNumber, refractometer, ogNow) : typedNumber;
  const stageEntries = batchEntries.filter((e) => e.type === 'status' && e.toStatus && e.id !== existing?.id);
  const mlfNow = malolacticOf(timeline);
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
  const lineStage = pickedLineStage ?? ingredientStageAt(date || nowLocal(), batch.status, batchEntries, today());
  // Ingredients on the list that aren't on the timeline yet: this addition may be one of them. A new entry
  // offers the same ingredient's; one that isn't on the list, any (an import may call it something else).
  const waiting =
    type === 'ingredient' && ingredient.name.trim() && allEntries && (!batch.parentId || allBatches)
      ? waitingLines(batch.ingredients, timeline, { ingredient: ingredient.name, amount: joinAmount(ingredient.quantity, ingredient.unit), quantity: ingredient.quantity, unit: ingredient.unit, ingredientId: ingredient.match?.id }, lineStage).filter((w) => w.same || !!existing)
      : [];
  // The list choice: a waiting line's id, or 'new' or 'off'. The same ingredient and amount is picked to start.
  const [pickedListing, setListing] = useState<string | null>(null);
  const asksListing = !linkedLine && waiting.length > 0;
  const listing =
    pickedListing && (pickedListing === 'new' || pickedListing === 'off' || waiting.some((w) => w.line.id === pickedListing))
      ? pickedListing
      : waiting[0]?.exact
        ? waiting[0].line.id
        : addToList
          ? 'new'
          : 'off';
  const tickedLine = asksListing ? waiting.find((w) => w.line.id === listing)?.line : undefined;
  const addsLine = asksListing ? listing === 'new' : addToList;
  const [final, setFinal] = useState<FinalReading>(NO_FINAL_READING);
  // Moving from fermenting to Aging or Bottled this way asks for the final reading, as the stage buttons do.
  const stageAsksFinal = newStage && stageMovesBatch && (stage === 'aging' || stage === 'bottled') && !isFermentationComplete(batch) && !finalReading(timeline);
  const kind = isStage ? undefined : isReview ? 'rating' : EVENT_TYPES.find((t) => t.id === type)?.value;
  const pasteurizing = kind === 'method' && method === 'Pasteurization';
  const library = useQuery(() => ingredients.list());
  // Fruit or juice added once it's under way: what it does to the ABV.
  const fruitEntry = useFruitEntry({ batch, timeline, library: library ?? [], line: ingredient, date: date || nowLocal(), existing: existing?.type === 'ingredient' ? existing : null });
  // The batch's current final gravity reading, other than this one.
  const otherFinal = finalReading((allEntries ?? []).filter((e) => e.batchId === batch.id && e.id !== existing?.id));
  // A step feeding, or a backsweetening ticked to ferment, logged after the final reading.
  const fermentingSugar = type === 'feeding' || (type === 'backsweeten' && ferments) || (kind === 'ingredient' && !!fruitEntry.fruit?.ferments);
  // Only shown: the final reading keeps its mark, and counts again if this sugar is unticked or removed.
  const pausesFinal = !!otherFinal && fermentingSugar && (date || nowLocal()) >= otherFinal.date.slice(0, 16);

  // Photos: a new entry's wait until it's saved (under the id it will have); an entry's own show here.
  const [entryId] = useState(() => newId());
  const [pendingPhotos, setPendingPhotos] = useState<ReadyPhoto[]>([]);
  const entryPhotos = (useQuery(() => photoStore.list()) ?? []).filter((p) => !!existing && p.eventId === existing.id && p.bytes > 0);
  const [deletingPhoto, setDeletingPhoto] = useState<Photo | null>(null);

  // What went in with a Stabilized (chemical) or Sugar added entry: picked ingredients, any amount.
  const stockView = useStock();
  const gallons = batch.volumeL != null && batch.volumeL > 0 ? batch.volumeL / 3.785411784 : null;
  const volumeLabel = batch.volumeL != null ? fmtVolume(batch.volumeL, batch.volumeUnit ?? volumeUnitOf(settings)) : '';
  const handles = useRef(new Map<string, AdditionHandle>());
  // Chemical stabilizing: all at once, or in two steps (sulfite now, sorbate later), or the second step
  // of one started earlier.
  const pendingFirst = !existing ? pendingStabilizeStep(batchEntries) : null;
  const [pickedSteps, setSteps] = useState<'once' | 'two' | 'second' | null>(null);
  const steps = pickedSteps ?? (pendingFirst ? 'second' : 'once');
  const [laterHours, setLaterHours] = useState('24');
  const [stabLines, setStabLines] = useState<{ key: string; start: AdditionStart | null; later: boolean }[] | null>(null);
  const chemical = !existing && kind === 'method' && method === 'Chemical';
  // Nagardo: its dose in mg/L (starting at 20; there's no standard dose yet), worked out for the batch's volume.
  const nagardo = !existing && kind === 'method' && method === 'Nagardo';
  const [nagardoKey] = useState(() => newId());
  const [nagardoOn, setNagardoOn] = useState(true);
  const nagardoItem = (library ?? []).find((i) => /nagardo/i.test(i.name));
  const nagardoStart: AdditionStart = {
    name: nagardoItem?.name ?? 'Nagardo',
    quantity: '',
    unit: 'g',
    dose: { quantity: '20', unit: 'mg/L' },
    ...(nagardoItem ? { ingredientId: nagardoItem.id } : { newCategory: 'additive' }),
  };
  // The unit a stabilizer starts in: K-meta by weight (a gallon's dose is a pinch in teaspoons), unless
  // its stock is kept in teaspoons; the others in yours, or the usual one.
  const stabilizerUnit = (k: Stabilizer, item: { id: string; defaultUnit: string } | undefined): string => {
    if (k !== 'kmeta') return item?.defaultUnit ?? USUAL_UNIT[k];
    const ledger = item ? stockView?.ledgers.get(item.id) : undefined;
    return ledger && !unitsCompatible('g', ledger.unit) ? ledger.unit : 'g';
  };
  // A stabilizer from your ingredients, or by its usual name, with the usual dose for this batch.
  const stabilizerStart = (which: Stabilizer): AdditionStart => {
    const lib = library ?? [];
    const sulfites: Stabilizer[] = gallons != null && gallons <= 3 ? ['campden', 'kmeta'] : ['kmeta', 'campden'];
    const found =
      which === 'sorbate'
        ? lib.find((i) => stabilizerOf(i.name) === 'sorbate')
        : // Sulfite: whichever you have on hand; else Campden tablets for a small batch (a tablet a
          // gallon is easier than a pinch of powder), K-meta for a bigger one.
          sulfites.map((k) => lib.find((i) => stabilizerOf(i.name) === k)).find((i) => i && (stockView?.ledgers.get(i.id)?.onHand ?? 0) > 0) ??
          sulfites.map((k) => lib.find((i) => stabilizerOf(i.name) === k)).find(Boolean);
    const name = found?.name ?? (which === 'sorbate' ? 'Potassium sorbate' : sulfites[0] === 'campden' ? 'Campden tablets' : 'Potassium metabisulfite');
    const unit = stabilizerUnit(stabilizerOf(name) ?? which, found);
    return { name, unit, quantity: usualQuantity(stabilizerOf(name) ?? which, gallons, unit), ingredientId: found?.id, ...(found ? {} : { newCategory: 'additive' }) };
  };
  const linesFor = (mode: 'once' | 'two' | 'second') =>
    mode === 'second'
      ? (pendingFirst?.later ?? []).map((l) => {
          // Planned before it was in your library: linked now if it is, saved to it when logged if not.
          const item = l.ingredientId ? undefined : (library ?? []).find((i) => i.name.trim().toLowerCase() === l.name.trim().toLowerCase());
          const start: AdditionStart = item ? { ...l, ingredientId: item.id } : !l.ingredientId && stabilizerOf(l.name) ? { ...l, newCategory: 'additive' } : { ...l };
          return { key: newId(), start, later: false };
        })
      : [
          { key: newId(), start: stabilizerStart('kmeta'), later: false },
          // After malolactic, sorbate can turn into a geranium smell, so it isn't suggested.
          ...(mlfNow ? [] : [{ key: newId(), start: stabilizerStart('sorbate'), later: mode === 'two' }]),
        ];
  // The lines start once your ingredients have loaded, so they can be picked from them.
  useEffect(() => {
    if (stabLines || !library || !allEntries || !chemical) return;
    setStabLines(linesFor(steps));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, allEntries, chemical]);
  const switchSteps = (next: 'once' | 'two' | 'second') => {
    setError('');
    if (next === 'second' || steps === 'second') setStabLines(linesFor(next));
    // Between all at once and two steps, the sorbate moves to the second step and back.
    else setStabLines((lines) => (lines ?? []).map((l) => ({ ...l, later: next === 'two' && stabilizerOf(handles.current.get(l.key)?.name ?? l.start?.name ?? '') === 'sorbate' })));
    setSteps(next);
  };
  // The short lists to pick from. With stock: how much is on hand. Without: what you used recently.
  const stockOn = useFeature('stock');
  const onHand = (id: string | undefined) => {
    const ledger = id ? stockView?.ledgers.get(id) : undefined;
    return ledger ? (ledger.onHand > 0 ? `${fmtAmount(ledger.onHand, ledger.unit)} on hand` : 'not in stock') : undefined;
  };
  const STABILIZER_NAMES: Record<Stabilizer, string> = { campden: 'Campden tablets', kmeta: 'Potassium metabisulfite', sorbate: 'Potassium sorbate' };
  /** Campden tablets, K-meta and sorbate, as you have them: the sorbate greyed in a first step, and first in a second. */
  const stabilizerQuick = (later: boolean): QuickGroup[] => {
    const lib = library ?? [];
    const sulfites: Stabilizer[] = gallons != null && gallons <= 3 ? ['campden', 'kmeta'] : ['kmeta', 'campden'];
    const order: Stabilizer[] = later ? ['sorbate', ...sulfites] : [...sulfites, 'sorbate'];
    const items = order.map((k): QuickItem => {
      const matches = lib.filter((i) => stabilizerOf(i.name) === k);
      const item = matches.find((i) => (stockView?.ledgers.get(i.id)?.onHand ?? 0) > 0) ?? matches[0];
      const unit = stabilizerUnit(k, item);
      const muted = steps === 'two' && !later && k === 'sorbate';
      return {
        name: item?.name ?? STABILIZER_NAMES[k],
        item,
        unit,
        quantity: usualQuantity(k, gallons, unit),
        category: 'additive',
        muted,
        detail: muted ? 'usually step 2' : stockOn ? (onHand(item?.id) ?? 'not in stock') : undefined,
      };
    });
    return [{ items }];
  };
  /** The honey or sugar this batch was made with; then yours in stock, or (without stock) used recently. */
  const sugarQuick: QuickGroup[] = (() => {
    const lib = library ?? [];
    const sweet = (i: { name: string; category: string }) => fermentableOf(i) != null;
    const seen = new Set<string>();
    const libFor = (l: IngredientLine) => lib.find((i) => i.id === l.ingredientId) ?? lib.find((i) => i.name.trim().toLowerCase() === l.name.trim().toLowerCase());
    const take = (name: string) => {
      const key = name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    };
    const inBatch: QuickItem[] = [];
    for (const l of batch.ingredients) {
      const item = libFor(l);
      if (!sweet(item ?? { name: l.name, category: '' }) || !take(item?.name ?? l.name)) continue;
      inBatch.push({ name: item?.name ?? l.name, item, detail: stockOn ? onHand(item?.id) : undefined });
    }
    const others: QuickItem[] = [];
    if (stockOn) {
      for (const i of lib) if (sweet(i) && (stockView?.ledgers.get(i.id)?.onHand ?? 0) > 0 && take(i.name)) others.push({ name: i.name, item: i, detail: onHand(i.id) });
    } else {
      const recent = (allBatches ?? []).filter((b) => b.id !== batch.id).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
      for (const b of recent) {
        for (const l of b.ingredients) {
          const item = libFor(l);
          if (others.length < 4 && sweet(item ?? { name: l.name, category: '' }) && take(item?.name ?? l.name)) others.push({ name: item?.name ?? l.name, item, detail: b.name });
        }
      }
    }
    return [
      { label: 'In this batch', items: inBatch },
      { label: stockOn ? 'In stock' : 'Used recently', items: others },
    ];
  })();
  const firstNames = pendingFirst ? batchEntries.filter((e) => e.partOf === pendingFirst.id && e.type === 'ingredient').map((e) => e.ingredient ?? '').filter(Boolean) : [];
  // Sugar added: the honey or sugars, optional, and the gravity they should come to. Editing one,
  // the ones logged with it, to change, add to or clear.
  // An Ingredient entry changed to Sugar added: the ingredient it logged becomes this entry's first
  // sweetener, still ticking off the same line on the list, so nothing is listed twice.
  const converting = existing?.type === 'ingredient';
  const [convertedId] = useState(() => newId());
  const [convertedAt] = useState(() => new Date().toISOString());
  const convertedPart: BatchEvent[] = converting ? [{ ...existing, id: convertedId, createdAt: convertedAt, partOf: existing.id }] : [];
  const sugarParts = existing ? [...convertedPart, ...partsOf(existing, allEntries ?? [])] : [];
  const partStart = (e: BatchEvent): AdditionStart => ({ name: e.ingredient ?? '', quantity: e.quantity ?? '', unit: e.unit ?? '', ingredientId: e.ingredientId, ...(e.dose ? { dose: e.dose } : {}) });
  const [sugarLines, setSugarLines] = useState<{ key: string; start: AdditionStart | null; partId?: string }[] | null>(existing ? null : [{ key: newId(), start: null }]);
  // Editing: the lines start once the entries have loaded, one for each logged, or one empty.
  useEffect(() => {
    // One changed from an ingredient starts when Sugar added is picked.
    if (sugarLines || !allEntries || converting) return;
    setSugarLines(sugarParts.length ? sugarParts.map((e) => ({ key: newId(), start: partStart(e), partId: e.id })) : [{ key: newId(), start: null }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allEntries]);
  const [sugarTyped, setSugarTyped] = useState<Record<string, { name: string; quantity: string; unit: string }>>({});
  const sugarsTyped = (sugarLines ?? []).map((l) => sugarTyped[l.key]).filter((t) => t && t.name.trim() !== '');
  // A sweetener that's on the batch's list and not on the timeline yet: it can be the one going in. As
  // with an ingredient entry, the same amount is picked to start; each waiting one is taken once.
  const [sugarListing, setSugarListing] = useState<Record<string, string>>({});
  const sugarWaiting = new Map<string, { choices: IngredientLine[]; pick: string }>();
  if (type === 'feeding' || type === 'backsweeten') {
    const taken = new Set<string>();
    for (const l of sugarLines ?? []) {
      const t = sugarTyped[l.key];
      if (l.partId || !t?.name.trim() || !allEntries || (batch.parentId && !allBatches)) continue;
      const found = waitingLines(batch.ingredients, timeline, { ingredient: t.name, amount: joinAmount(t.quantity, t.unit), quantity: t.quantity, unit: t.unit }, lineStage).filter((w) => w.same && !taken.has(w.line.id));
      if (!found.length) continue;
      const picked = sugarListing[l.key];
      const pick = picked === 'new' || found.some((w) => w.line.id === picked) ? picked : found[0].exact ? found[0].line.id : 'new';
      if (pick !== 'new') taken.add(pick);
      sugarWaiting.set(l.key, { choices: found.map((w) => w.line), pick });
    }
  }
  const sugarAdds = sugarsTyped.map((t) => {
    const item = (library ?? []).find((i) => i.name.trim().toLowerCase() === t.name.trim().toLowerCase());
    const sugar = item ? fermentableOf(item) : fermentableOf({ name: t.name, category: '' });
    const q = parseNum(t.quantity);
    return { sugar, pounds: sugar && q != null ? poundsOf(q, t.unit, sugar) : null };
  });
  // A sub-batch waits for its batches to load, so it never estimates from the OG it carried over.
  const sgNow = batch.parentId && !allBatches ? null : currentGravity(batch, timeline);
  // An estimate only when every sugar picked is one it knows, with an amount.
  const knownAdds = sugarAdds.every((a) => a.sugar && a.pounds) ? sugarAdds.map((a) => ({ sugar: a.sugar!, pounds: a.pounds! })) : [];
  const estimatedAfter = !existing && knownAdds.length && gallons && sgNow != null ? gravityAfterAddingAll(gallons, sgNow, knownAdds) : null;
  const estimatedFrom =
    sugarsTyped.length === 1 ? `${sugarsTyped[0].quantity} ${sugarsTyped[0].unit}` : sugarsTyped.map((t) => `${t.quantity} ${t.unit} ${t.name.trim()}`).join(' and ');

  const save = async () => {
    // Before a split is shared history; after it, each sub-batch's own.
    const misplaced = splitDateProblem(batch, allBatches ? parentOf(batch, allBatches) : undefined, date || nowLocal(), existing?.date);
    if (misplaced) return setError(misplaced);
    let parsed: number | null = null;
    if (kind === 'sg') {
      parsed = inBrix && gravityTyped != null ? Number(gravityTyped.toFixed(3)) : gravityTyped;
      if (parsed == null || parsed < 0.98 || parsed > 1.2) return setError(inBrix ? 'Enter the °Brix, such as 11.2.' : 'Enter a gravity between 0.980 and 1.200, such as 1.045.');
    } else if (kind === 'temp') {
      parsed = tempFromInput(value, tempUnit);
      if (parsed == null) return setError('Enter a temperature.');
    } else if (kind === 'ph') {
      if (![value, ta, so2].some((v) => v.trim())) return setError('Enter a pH, an acid reading or free SO₂.');
      if (value.trim()) {
        parsed = parseNum(value);
        if (parsed == null || parsed < 0 || parsed > 14) return setError('Enter a pH between 0 and 14.');
      }
      if (ta.trim() && !((parseNum(ta) ?? -1) >= 0 && (parseNum(ta) ?? 99) <= 30)) return setError('Enter the acid in grams a liter, between 0 and 30, such as 6.5.');
      if (so2.trim() && !((parseNum(so2) ?? -1) >= 0 && (parseNum(so2) ?? 999) <= 500)) return setError('Enter the free SO₂ in ppm, between 0 and 500, such as 30.');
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

    // Chemical stabilizing: a line with what and how much is logged; one left without an amount (or
    // a name) is left out, as with no batch volume there's no usual dose to start it at.
    const filled = (l: { key: string }) => {
      const h = handles.current.get(l.key);
      return !!h && h.name.trim() !== '' && (h.quantity.trim() !== '' || !!h.dose?.quantity.trim());
    };
    const stabNow = chemical ? (stabLines ?? []).filter((l) => (!l.later || steps !== 'two') && filled(l)) : [];
    const stabLater = chemical && steps === 'two' ? (stabLines ?? []).filter((l) => l.later && filled(l)) : [];
    if (nagardo && nagardoOn && filled({ key: nagardoKey })) stabNow.push({ key: nagardoKey, start: null, later: false });
    for (const l of [...stabNow, ...stabLater]) {
      const problem = additionError(handles.current.get(l.key)!);
      if (problem) return setError(problem);
    }
    const hours = parseNum(laterHours);
    if (chemical && steps === 'two') {
      if (stabLater.length === 0) return setError('Add what goes in at the second step, or pick All at once.');
      if (hours == null || hours <= 0 || hours > 24 * 30) return setError('Enter how many hours until the second step, such as 24.');
    }
    const nowValues: IngredientValue[] = [];
    for (const l of stabNow) nowValues.push(await handles.current.get(l.key)!.commit());
    const laterPlan: StabilizerPlan[] = [];
    for (const l of stabLater) {
      const v = await handles.current.get(l.key)!.commit();
      laterPlan.push({ name: v.name, quantity: v.quantity, unit: v.unit, ...(v.ingredientId ? { ingredientId: v.ingredientId } : {}) });
    }
    // Sugar added: the honey or sugar, if one is given, with an amount.
    const sugarHandles = kind === 'sg-after' && sugarLines ? sugarLines.map((l) => ({ line: l, handle: handles.current.get(l.key) })) : [];
    for (const { handle } of sugarHandles) {
      const problem = handle && handle.name.trim() ? additionError(handle) : null;
      if (problem) return setError(problem);
    }
    const sugarValues: AdditionLine[] = [];
    for (const { line, handle } of sugarHandles) {
      const value = handle && handle.name.trim() ? await handle.commit() : null;
      const pick = sugarWaiting.get(line.key)?.pick;
      sugarValues.push({ partId: line.partId, value: value && pick && pick !== 'new' ? { ...value, ticks: pick } : value });
    }
    const entryDate = date || nowLocal();
    // Two steps: the reminder for the second, set now so the first step's entry can point to it.
    const followUp =
      chemical && steps === 'two'
        ? await reminders.save({
            batchId: batch.id,
            kind: 'stabilize',
            text: `Add the ${laterPlan.map((p) => p.name.trim().toLowerCase()).join(' and ')}`,
            dueAt: addHours(entryDate, hours!),
            repeat: 'none',
            note: 'The second step of stabilizing.',
            doneAt: null,
          })
        : null;

    const picked = kind === 'ingredient' ? await ingredient.commit() : null;
    const fields = {
      id: existing?.id ?? entryId,
      batchId: batch.id,
      date: date || nowLocal(),
      note: note.trim(),
      value: parsed,
      mlf: kind === 'mlf' ? mlf : undefined,
      ta: kind === 'ph' && ta.trim() ? (parseNum(ta) ?? undefined) : undefined,
      so2: kind === 'ph' && so2.trim() ? (parseNum(so2) ?? undefined) : undefined,
      place: kind === 'place' ? place.trim() : undefined,
      ferments: type === 'backsweeten' && ferments ? true : undefined,
      ingredient: picked?.name,
      amount: picked?.amount,
      quantity: picked?.quantity,
      unit: picked?.unit,
      ingredientId: picked?.ingredientId,
      dose: picked?.dose,
      fruit: kind === 'ingredient' ? fruitEntry.fruit : undefined,
      brix: inBrix ? typedNumber! : undefined,
      refractometer: inBrix && refractometer ? true : undefined,
      method: kind === 'method' ? method : undefined,
      stabilizeStep: chemical && steps === 'two' ? (1 as const) : chemical && steps === 'second' ? (2 as const) : existing?.stabilizeStep,
      later: chemical && steps === 'two' ? laterPlan : existing?.later,
      laterHours: chemical && steps === 'two' ? hours! : existing?.laterHours,
      followUpId: followUp?.id ?? existing?.followUpId,
      firstStepId: chemical && steps === 'second' ? pendingFirst?.id : existing?.firstStepId,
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
      if (updateList) {
        // An import's line can hold several additions: only what this one changed changes there.
        const edited = editLine(linkedLine, existing, fields, isSharedLine(linkedLine.id, existing.id, batchEntries));
        if (edited.own) {
          edited.own.cost ??= currentCost(edited.own, await ingredients.list());
          await events.save({ ...existing, ...fields, type, ingredientLineId: edited.own.id });
        }
        await batches.save({ ...batch, ingredients: batch.ingredients.flatMap((l) => (l.id === linkedLine.id ? [edited.line, ...(edited.own ? [edited.own] : [])] : [l])) });
      }
    } else if (kind === 'ingredient' && tickedLine) {
      // It was on the list, waiting: ticked off, with what went in.
      const line = lineTickedBy(tickedLine, fields);
      const cost = line.cost ?? currentCost(line, await ingredients.list());
      await batches.save({ ...batch, ingredients: batch.ingredients.map((l) => (l.id === line.id ? { ...line, cost } : l)) });
      await events.save({ ...(existing ?? {}), ...fields, type, ingredientLineId: line.id });
    } else if (kind === 'ingredient' && addsLine) {
      const line: IngredientLine = { id: newId(), name: picked?.name ?? '', amount: picked?.amount ?? '', quantity: picked?.quantity, unit: picked?.unit, ingredientId: picked?.ingredientId, stage: lineStage, ...(picked?.dose ? { dose: picked.dose } : {}) };
      line.cost = currentCost(line, await ingredients.list());
      await batches.save({ ...batch, ingredients: [...batch.ingredients, line] });
      await events.save({ ...(existing ?? {}), ...fields, type, ingredientLineId: line.id });
    } else if (converting && kind === 'sg-after') {
      // The ingredient moves to an entry of its own, part of this one (saved below), with its line and stock setting.
      await events.save({ ...existing, ...fields, type, ingredientLineId: undefined, notFromStock: undefined });
    } else if (existing) {
      await events.save({ ...existing, ...fields, type });
    } else {
      await events.save({ ...fields, type });
    }
    // What went in with it: on the batch's ingredients and the timeline, from stock, with its cost.
    if (nowValues.length) {
      await logAdditions(batch, nowValues, { date: fields.date, stage: lineStage, partOf: fields.id, note: steps === 'second' ? 'Stabilizing, second step' : 'Stabilizing' });
    }
    if (kind === 'sg-after' && sugarLines) {
      const sugarNote = type === 'feeding' ? 'Step feeding' : 'Backsweetening';
      const change = editParts(sugarParts, sugarValues, batch.ingredients, { date: fields.date, note: sugarNote }, batchEntries);
      let saved = batch;
      if (change.update.length || change.remove.length) {
        const lib = await ingredients.list();
        for (const u of change.update) await events.save(u.entry);
        // Off the timeline and the batch's ingredients, so they're back in stock.
        for (const r of change.remove) await events.remove(r.entry.id);
        const lines = [...change.update.flatMap((u) => (u.line ? [u.line] : [])), ...change.remove.flatMap((r) => (r.line ? [r.line] : []))];
        const updated = new Map(lines.map((l) => [l.id, { ...l, cost: l.cost ?? currentCost(l, lib) }] as const));
        const own = change.update.flatMap((u) => (u.own ? [{ ...u.own, cost: u.own.cost ?? currentCost(u.own, lib) }] : []));
        const removed = new Set(change.remove.map((r) => r.lineId).filter(Boolean));
        saved = await batches.save({ ...batch, ingredients: batch.ingredients.filter((l) => !removed.has(l.id)).map((l) => updated.get(l.id) ?? l).concat(own) });
      }
      if (change.add.length) await logAdditions(saved, change.add, { date: fields.date, stage: lineStage, partOf: fields.id, note: sugarNote });
    }
    // The second step done: its reminder too, whenever it was due.
    if (chemical && steps === 'second' && pendingFirst?.followUpId) {
      const r = (await reminders.list()).find((x) => x.id === pendingFirst.followUpId);
      if (r && !r.doneAt) await reminders.save({ ...r, doneAt: nowLocal() });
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
      const total = into.length > 1 && into.every((f) => f.volumeL != null) ? into.reduce((sum, f) => sum + (f.volumeL ?? 0), 0) : null;
      const asked = total != null && rackBaseVolume != null && Math.abs(total - rackBaseVolume) >= 0.005;
      if (moves && !sameFills(into, fillsOf(batch))) await batches.save(asked ? withVessels(batch, into, keepVolume ? rackBaseVolume : total) : withVessels(batch, into));
    }
    if (pendingPhotos.length) await savePhotos(pendingPhotos, { batchId: batch.id, eventId: fields.id });
    const reratedBatch = rateBatch || (drivesBatchRating && rating !== batch.rating);
    toast(reratedBatch ? (existing ? 'Entry updated, and the batch rating too' : 'Saved, and the batch rating updated') : existing ? 'Entry updated' : 'Added to the timeline');
    onClose();
    onLogged?.({ ...(existing ?? {}), ...fields, type }, existing);
    // Sugar that ferments, added to a batch past fermentation: offer to move it back to Secondary.
    const fermentedBefore = existing?.type === 'feeding' || existing?.ferments === true || existing?.fruit?.ferments === true;
    if (fermentingSugar && !fermentedBefore && batch.status !== 'split' && isFermentationComplete(batch)) onRestart();
    // Stabilizing stops fermentation, so offer to finish it: the final reading and the move to Aging.
    // Stabilizing ends fermentation: asked once, at the first step (or all at once), not at the second.
    if (type === 'stabilize' && !existing && fields.stabilizeStep !== 2 && (batch.status === 'primary' || batch.status === 'secondary')) onStabilized();
    // Racked into several vessels: offer sub-batches.
    // Racked: a move on a stage, if picked, then (into several vessels) the offer of sub-batches.
    if (type === 'rack' && !existing) {
      const several = rackFills.length > 1 ? normalizeFills(rackFills) : null;
      const stage = rackStage === 'stay' || !rackStageChoices.includes(rackStage) ? null : rackStage;
      if (stage || several) onRacked?.(stage, several, fields.date);
    }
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
              {[...ENTRY_CHOICES.filter((t) => t.id === type || (ONLY_FOR[t.id]?.includes(batch.beverageType) ?? true)).filter((t) => batch.status !== 'split' || !NOT_ON_SPLIT.includes(t.id) || t.id === type), ...(ENTRY_CHOICES.some((t) => t.id === gridChoice(type)) ? [] : [{ id: type, label: eventLabel(type) }])].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={gridChoice(type) === t.id}
                  aria-label={t.label}
                  className="entry-choice"
                  onClick={() => {
                    if (gridChoice(type) === t.id) return;
                    // An ingredient already picked comes along to Sugar added, with its amount.
                    if (t.id === 'feeding' && type === 'ingredient' && (converting || ingredient.name.trim())) {
                      const { name, quantity, unit, dose, match } = ingredient;
                      handles.current.clear();
                      setSugarTyped({});
                      setSugarLines([{ key: newId(), start: name.trim() ? { name, quantity, unit, ingredientId: match?.id, ...(dose ? { dose } : {}) } : null, ...(converting ? { partId: convertedId } : {}) }]);
                    }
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
                <FinalReadingFields value={{ ...final, date: final.date || date }} onChange={setFinal} abvSoFar={batchAbv(batch, timeline)} />
              </>
            )}
          </>
        )}
        {kind === 'sg' && type === 'gravity' && (
          <>
            <UnitField
              name="gravity"
              label={isOg ? (inBrix ? 'Original gravity (°Brix)' : 'Original gravity') : inBrix ? 'Reading (°Brix)' : 'Specific gravity'}
              unitLabel={isOg ? 'SG or Brix' : undefined}
              value={value}
              onChange={setValue}
              unit={readingUnit}
              units={GRAVITY_UNITS}
              onUnit={(unit) => {
                // What was typed carries over, in the other unit.
                if (unit !== readingUnit && gravityTyped != null) setValue(unit === 'sg' ? fmtSG(gravityTyped) : sgToBrix(gravityTyped).toFixed(1));
                if (unit === 'brix' && gravityTyped != null) setRefractometer(false);
                setReadingUnit(unit);
              }}
              placeholder={inBrix ? '11.2' : '1.045'}
              autoFocus={!existing}
              hint={isOg ? "The batch's OG: changing it here changes the OG. If you took it after starting the batch, set When to that day." : inBrix ? undefined : 'Read it off your hydrometer, for example 1.045.'}
            />
            {inBrix && (
              <>
                {/* The OG has no alcohol in it yet, so there's nothing to correct. */}
                {!isOg && (
                  <label className="check-field">
                    <input name="refractometer" type="checkbox" checked={refractometer} onChange={(e) => setRefractometer(e.target.checked)} />I used a refractometer
                  </label>
                )}
                {gravityTyped != null && (
                  <p className="field-hint" aria-live="polite">
                    = <strong>{fmtSG(gravityTyped)}</strong>
                    {!refractometer
                      ? '. Saved as a gravity, with the Brix beside it.'
                      : ogNow == null
                        ? ". Alcohol makes a refractometer read high, and there's no OG to correct it from."
                        : typedNumber! < sgToBrix(ogNow) - 0.05
                          ? `, corrected for the alcohol using your OG of ${fmtSG(ogNow)}.`
                          : '. Nothing to correct: it reads no lower than your OG.'}
                  </p>
                )}
              </>
            )}
          </>
        )}
        {kind === 'sg' && type !== 'gravity' && (
          <Field
            label="Specific gravity"
            hint="Read it off your hydrometer, for example 1.045."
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
              const soFar = batchAbv(batch, timeline);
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
        {kind === 'mlf' && (
          <div className="field">
            <span className="field-label">Malolactic fermentation</span>
            <Segmented label="Malolactic fermentation" value={mlf} onChange={setMlf} options={[{ id: 'started', label: 'Started' }, { id: 'finished', label: 'Finished' }]} />
            <span className="field-hint">
              {mlf === 'started'
                ? 'Bacteria turn sharp malic acid into softer lactic acid, often over about a month. Hold the sulfite until it finishes.'
                : 'A test shows no malic acid left. Sulfite can go in now. Skip potassium sorbate: with these bacteria it can smell of geraniums.'}
            </span>
          </div>
        )}
        {kind === 'ph' && (
          <>
            <Field label="pH">
              <input type="text" inputMode="decimal" value={value} placeholder="3.6" onChange={(e) => setValue(e.target.value)} />
            </Field>
            <div className="form-pair">
              <Field label="Acid, TA (g/L)" hint="From an acid test kit.">
                <input name="ta" type="text" inputMode="decimal" placeholder="6.5" value={ta} onChange={(e) => setTa(e.target.value)} />
              </Field>
              <Field label="Free SO₂ (ppm)" hint="From a sulfite test.">
                <input name="so2" type="text" inputMode="decimal" placeholder="30" value={so2} onChange={(e) => setSo2(e.target.value)} />
              </Field>
            </div>
            <p className="field-hint">Fill in what you tested. Any one of them is enough.</p>
          </>
        )}
        {kind === 'sg-after' && (
          <>
            {(sugarLines ?? []).map((l, i) => (
              <Fragment key={l.key}>
              <AdditionField
                start={l.start}
                defaultUnit={settings.units === 'us' ? 'lb' : 'g'}
                label={i === 0 ? 'What you added (optional)' : 'And'}
                placeholder={i === 0 ? 'Wildflower honey' : 'Cane sugar'}
                quick={sugarQuick}
                volumeL={batch.volumeL ?? null}
                volumeLabel={volumeLabel}
                onChange={(h) => {
                  handles.current.set(l.key, h);
                  const t = sugarTyped[l.key];
                  if (!t || h.name !== t.name || h.quantity !== t.quantity || h.unit !== t.unit) setSugarTyped((all) => ({ ...all, [l.key]: { name: h.name, quantity: h.quantity, unit: h.unit } }));
                }}
                onRemove={
                  (sugarLines ?? []).length > 1
                    ? () => {
                        handles.current.delete(l.key);
                        setSugarLines((lines) => (lines ?? []).filter((x) => x.key !== l.key));
                      }
                    : undefined
                }
              />
              {sugarWaiting.has(l.key) && (
                <Field
                  label="On the batch ingredients"
                  hint={sugarWaiting.get(l.key)!.pick === 'new' ? 'Lists it as another addition. If it was one of the waiting ones, pick that instead.' : 'Ticks it off, instead of listing it twice.'}
                >
                  <select name="sugar-listing" value={sugarWaiting.get(l.key)!.pick} onChange={(e) => setSugarListing((all) => ({ ...all, [l.key]: e.target.value }))}>
                    {sugarWaiting.get(l.key)!.choices.map((line) => (
                      <option key={line.id} value={line.id}>
                        {[line.name, line.amount].filter(Boolean).join(', ')} ({ingredientStageLabel(line.stage ?? 'primary')})
                      </option>
                    ))}
                    <option value="new">Add as a new ingredient</option>
                  </select>
                </Field>
              )}
              </Fragment>
            ))}
            {sugarLines && (
              <div className="button-row additions-add">
                <button type="button" className="btn btn-small" onClick={() => setSugarLines((lines) => [...(lines ?? []), { key: newId(), start: null }])}>
                  <Icon name="plus" size={18} />
                  Add another sweetener
                </button>
              </div>
            )}
            <Field
              label="Gravity after adding (optional)"
              hint={
                estimatedAfter != null
                  ? `About ${fmtSG(estimatedAfter)} from ${estimatedFrom} in ${volumeLabel}. Measure to be sure: a reading counts the added sugar exactly.`
                  : 'Take a reading once it is mixed in, so the added sugar is counted.'
              }
            >
              <input name="gravity-after" type="text" inputMode="decimal" value={value} placeholder={estimatedAfter != null ? fmtSG(estimatedAfter) : '1.030'} onChange={(e) => setValue(e.target.value)} />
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
        {kind === 'ingredient' && fruitEntry.fields}
        {kind === 'ingredient' && ingredient.stockWarning}
        {kind === 'ingredient' && whenField}
        {kind === 'ingredient' && linkedLine && (
          <label className="check-field">
            <input name="update-list" type="checkbox" checked={updateList} onChange={(e) => setUpdateList(e.target.checked)} />
            Also update batch ingredients
          </label>
        )}
        {kind === 'ingredient' && asksListing && (
          <Field
            label="On the batch ingredients"
            hint={
              tickedLine
                ? `Ticks off ${tickedLine.name}, instead of listing it twice.`
                : listing === 'new'
                  ? 'Lists it as another addition. If it was one of the waiting ones, pick that instead.'
                  : 'Only on the timeline.'
            }
          >
            <select name="listing" value={listing} onChange={(e) => setListing(e.target.value)}>
              {waiting.map(({ line }) => (
                <option key={line.id} value={line.id}>
                  {[line.name, line.amount].filter(Boolean).join(', ')} ({ingredientStageLabel(line.stage ?? 'primary')})
                </option>
              ))}
              <option value="new">Add as a new ingredient</option>
              <option value="off">Leave it off the list</option>
            </select>
          </Field>
        )}
        {kind === 'ingredient' && !linkedLine && !asksListing && (
          <label className="check-field">
            <input name="add-to-list" type="checkbox" checked={addToList} onChange={(e) => setAddToList(e.target.checked)} />
            Add to batch ingredients
          </label>
        )}
        {kind === 'ingredient' && !linkedLine && addsLine && (
          <Field label="Stage" hint={pickedLineStage ? undefined : 'The stage the batch was in on this date.'}>
            <select value={lineStage} onChange={(e) => setLineStage(e.target.value as IngredientStage)}>
              {INGREDIENT_STAGES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'method' && method === 'Chemical' && !existing && mlfNow && (
          <p className="warning" role="note">
            {mlfNow === 'finished'
              ? `${batch.name} has been through malolactic. Leave sorbate out: with these bacteria it can smell of geraniums.`
              : `${batch.name} is still in malolactic. Sulfite would stop it, so wait until it finishes.`}
          </p>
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
        {nagardo && (
          <div className="additions">
            {nagardoOn ? (
              <AdditionField
                start={nagardoStart}
                defaultUnit="g"
                label="Ingredient"
                placeholder="Nagardo"
                volumeL={batch.volumeL ?? null}
                volumeLabel={volumeLabel}
                onChange={(h) => handles.current.set(nagardoKey, h)}
                onRemove={() => {
                  handles.current.delete(nagardoKey);
                  setNagardoOn(false);
                }}
              />
            ) : (
              <button type="button" className="btn btn-quiet btn-small additions-add" onClick={() => setNagardoOn(true)}>
                <Icon name="plus" size={18} />
                Add the Nagardo
              </button>
            )}
          </div>
        )}
        {chemical && (
          <>
            <Segmented<'once' | 'two' | 'second'>
              label="Steps"
              value={steps}
              options={[...(pendingFirst ? [{ id: 'second' as const, label: 'Second step' }] : []), { id: 'once', label: 'All at once' }, { id: 'two', label: 'Two steps' }]}
              onChange={switchSteps}
            />
            <p className="field-hint">
              {steps === 'second' && pendingFirst
                ? `The second step, after the ${firstNames.length ? firstNames.join(' and ').toLowerCase() : 'first step'} on ${fmtDateShort(pendingFirst.date)}. It counts as stabilized once this is in.`
                : steps === 'two'
                  ? 'Sulfite now, sorbate later: a reminder is set for the second step, and it counts as stabilized once that is in.'
                  : 'Everything goes in now. Each comes from your stock and counts in the batch’s costs; one left without an amount is left out.'}
            </p>
            <div className="additions">
              {(stabLines ?? []).flatMap((l, i, all) => {
                const out = [];
                // In two steps, the wait sits between what goes in now and what goes in later.
                if (steps === 'two' && i === 0) out.push(<p key="first-head" className="additions-head">First, now</p>);
                if (steps === 'two' && l.later && !all.slice(0, i).some((x) => x.later))
                  out.push(
                    <div key="then" className="additions-then">
                      <Icon name="bell" size={18} />
                      <span>Then, after</span>
                      <input name="later-hours" type="text" inputMode="numeric" aria-label="Hours until the second step" value={laterHours} onChange={(e) => (setError(''), setLaterHours(e.target.value))} />
                      <span>hours</span>
                    </div>,
                  );
                out.push(
                  <AdditionField
                    key={l.key}
                    start={l.start}
                    defaultUnit="tsp"
                    label={steps === 'two' ? (l.later ? 'Second step' : 'First step') : 'Stabilizer'}
                    placeholder="Potassium sorbate"
                    quick={stabilizerQuick(l.later || steps === 'second')}
                    volumeL={batch.volumeL ?? null}
                    volumeLabel={volumeLabel}
                    hint={(name, unit) => {
                      const which = stabilizerOf(name);
                      return which ? usualHint(which, gallons, volumeLabel, unit) : null;
                    }}
                    onChange={(h) => handles.current.set(l.key, h)}
                    onRemove={() => {
                      handles.current.delete(l.key);
                      setStabLines((lines) => (lines ?? []).filter((x) => x.key !== l.key));
                    }}
                  />,
                );
                return out;
              })}
              {steps === 'two' && !(stabLines ?? []).some((l) => l.later) && (
                <div key="then" className="additions-then">
                  <Icon name="bell" size={18} />
                  <span>Then, after</span>
                  <input name="later-hours" type="text" inputMode="numeric" aria-label="Hours until the second step" value={laterHours} onChange={(e) => (setError(''), setLaterHours(e.target.value))} />
                  <span>hours</span>
                </div>
              )}
            </div>
            <div className="button-row additions-add">
              <button type="button" className="btn btn-small" onClick={() => setStabLines((lines) => [...(lines ?? []), { key: newId(), start: null, later: false }])}>
                <Icon name="plus" size={18} />
                {steps === 'two' ? 'Add to the first step' : 'Add a stabilizer'}
              </button>
              {steps === 'two' && (
                <button type="button" className="btn btn-small" onClick={() => setStabLines((lines) => [...(lines ?? []), { key: newId(), start: null, later: true }])}>
                  <Icon name="plus" size={18} />
                  Add to the second step
                </button>
              )}
            </div>
          </>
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
            Fermentation isn't over while this sugar ferments, so the {fmtSG(otherFinal.value)} reading on {fmtDateShort(otherFinal.date)} won't count as the final gravity. Untick "{kind === 'ingredient' ? 'Its sugar will ferment' : 'This will ferment'}" and it counts again.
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
            keepVolume={keepVolume}
            onKeepVolume={setKeepVolume}
            batch={{ id: batch.id, volumeL: rackBaseVolume }}
            unit={volumeUnitOf(settings)}
            noneLabel={fillsOf(batch).length || (existing && rackedInto(existing)?.length) ? 'Somewhere not tracked' : 'Not tracked'}
            current={(existing ? rackedFrom(existing) : fillsOf(batch)).map((f) => f.vesselId)}
          />
        )}
        {type === 'rack' && rackStageChoices.length > 0 && (
          <div className="field rack-stage">
            <span className="field-label">Stage</span>
            <Segmented<RackStage | 'stay'>
              label="Stage"
              value={rackStage}
              options={[{ id: 'stay', label: `Stay in ${statusLabel(batch.status)}` }, ...rackStageChoices.map((id) => ({ id, label: statusLabel(id) }))]}
              onChange={setRackStage}
            />
            <span className="field-hint">
              {rackStage === 'stay'
                ? `Racking doesn't change the stage unless you pick one.`
                : rackStage === 'aging' && !isFermentationComplete(batch) && !finalReading(batchEntries)
                  ? 'Moves the batch to Aging when you save, after asking for the final gravity.'
                  : `Moves the batch to ${statusLabel(rackStage)} when you save.`}
            </span>
          </div>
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
              {parts.length > 0 && (
                <label className="check-field">
                  <input name="remove-parts" type="checkbox" checked={removeParts} onChange={(e) => setRemoveParts(e.target.checked)} />
                  <span>
                    Also remove {parts.length === 1 ? `its ${parts[0].ingredient ?? 'ingredient'}` : `its ${parts.length} ingredients (${parts.map((e) => e.ingredient).join(', ')})`}
                    <span className="field-hint"> From the timeline and the batch's ingredients, so they're back in stock.</span>
                  </span>
                </label>
              )}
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
                    // Its ingredients, if asked, and a first step's reminder for the second.
                    if (removeParts && parts.length) {
                      for (const part of parts) await events.remove(part.id);
                      // A line other additions share stays, less this one.
                      let left = batch.ingredients;
                      for (const part of parts) {
                        const { lineId, line } = removePart(part, left.find((l) => l.id === part.ingredientLineId) ?? null, batchEntries);
                        left = left.filter((l) => l.id !== lineId).map((l) => (l.id === line?.id ? line : l));
                      }
                      await batches.save({ ...batch, ingredients: left });
                    }
                    if (existing.followUpId) {
                      const r = (await reminders.list()).find((x) => x.id === existing.followUpId);
                      if (r && !r.doneAt) await reminders.remove(r.id);
                    }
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
                    toast(removeParts && parts.length ? 'Entry and its ingredients removed' : removeBottles && bottlesOf.length ? 'Bottling and its bottles removed' : isOg ? 'OG removed' : removalGoesBackTo ? `Entry removed; back to ${statusLabel(removalGoesBackTo)}` : 'Entry removed');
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
