// One batch: its numbers, gravity chart, rating and timeline.

import { PlanBottlingSheet } from './batch/PlanBottlingSheet.tsx';
import { usePackaging } from '../lib/usePackaging.ts';
import { ShoppingLink } from '../components/ShoppingBadges.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { volumeUnitOf } from '../lib/units.ts';
import { archiveBatch, changeStatus, rackInto, setBatchRating, unarchiveBatch, undoSplit } from '../db/actions.ts';
import { canUndoSplit, subBatchesOf, timelineOf } from '../lib/split.ts';
import { SplitSheet } from './batch/SplitSheet.tsx';
import { VesselField } from '../components/VesselField.tsx';
import { getAll } from '../db/idb.ts';
import { fillsOf, fmtHeadspace, headspace, listNames, rackedInto, vesselsOf, vesselTypeLabel } from '../lib/equipment.ts';
import { recipeAt, versionLabel, versionOf } from '../lib/versions.ts';
import { batches, categoriesOf, equipment, events, ingredients, photos as photoStore, recipes, releasePhotos, reminders, saveSettings, useFeatures, useQuery, useSettings } from '../db/store.ts';
import { PhotoStrip, photosNewestFirst } from '../components/PhotoStrip.tsx';
import { AddPhotoButton } from '../components/PhotoSheet.tsx';
import { PhotoImg } from '../components/PhotoImg.tsx';
import { PhotoViewer } from '../components/PhotoViewer.tsx';
import { BATCH_STATUSES, eventTitle, statusLabel, styleOrType, type Batch, type BatchEvent, type Equipment, type BatchStatus, type Photo, type IngredientLine, type IngredientStage, type Reminder, type EventType, type VesselFill, type VolumeUnit } from '../db/types.ts';
import { yeastLimit, yeastStopsAt } from '../lib/fruit.ts';
import { DueList } from '../components/DueList.tsx';
import { CollapsibleCard } from '../components/CollapsibleCard.tsx';
import { ReminderSheet } from './ReminderSheet.tsx';
import { dosesOf, doseWith, nextDose } from '../lib/nutrients.ts';
import { daysAhead, openReminders, reminderTitle, suggestAfter, type DueItem, type Suggestion } from '../lib/reminders.ts';
import { takePendingAction, type BatchAction } from '../lib/pendingAction.ts';
import { GravityChart } from '../components/GravityChart.tsx';
import { LoggableIngredients, anyToLog, type StockNote } from '../components/StagedIngredients.tsx';
import { useStock } from '../lib/useStock.ts';
import { fmtAmount, needFor } from '../lib/stock.ts';
import { CostFacts } from '../components/CostCard.tsx';
import { RecipeSheet } from '../components/RecipeSheet.tsx';
import { ConfirmSheet, RatingBadge, RatingCard, Sheet, Stat, TopBar, toast } from '../components/ui.tsx';
import { CloudLinksRow, linksStayText } from '../components/CloudLinks.tsx';
import { countLinks } from '../lib/shortLink.ts';
import { ShareSheet } from '../components/ShareSheet.tsx';
import { BatchCoverSheet } from '../components/BatchCoverSheet.tsx';
import { batchToShared } from '../lib/recipeShare.ts';
import { batchFacts } from '../lib/share.ts';
import { Icon } from '../icons/Icon.tsx';
import { CategoryIcon } from '../icons/CategoryIcon.tsx';
import { categoryIcon } from '../lib/library.ts';
import {
  abvEstimate,
  fmtPoints,
  batchAbv,
  finalReading,
  pointsNeeded,
  currentGravity,
  chartLine,
  gravityNow,
  sweetnessEntries,
  sweetnessOf,
  attenuation,
  daysToTarget,
  effectiveOG,
  heldToYeast,
  stopsShort,
  fermentationRate,
  isFermenting,
  isActive,
  isFermentationComplete,
  analyzeGravity,
  originalGravity,
  projectedAbv,
  targetReached,
} from '../lib/batch.ts';
import { addedLines, currentIngredientStage, splitAmount, timelineSections, type TimelineSection } from '../lib/stages.ts';
import { fmtDate, fmtDateShort, fmtDateTime, fmtPercent, fmtSG, fmtVolume, fmtVolumeBoth, nowLocal, parseNum, plural, today } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import { BatchArt, batchSubtitle } from './Batches.tsx';
import { EVENT_ICONS, entryCategory, eventValue, isBottledEntry, newestFirst } from './batch/entries.ts';
import { EventSheet } from './batch/EventSheet.tsx';
import type { RackStage } from '../lib/stages.ts';
import { FinishSheet } from './batch/FinishSheet.tsx';
import { BottleSheet } from './batch/BottleSheet.tsx';
import { carbonationOf, carbonationSummary } from '../lib/carbonation.ts';
import { LogIngredientSheet } from './batch/LogIngredientSheet.tsx';
import { ScheduleFoot } from './batch/ScheduleFoot.tsx';
import { StatsCard } from './batch/StatsCard.tsx';

/** The batch stage an ingredient stage's "Move to" button moves to. */
const STATUS_FOR_STAGE: Record<IngredientStage, BatchStatus> = { primary: 'primary', secondary: 'secondary', aging: 'aging', bottling: 'bottled' };

const BEFORE_OPEN_KEY = 'brewhive.before-split-open';
function readBeforeOpen(): boolean {
  try {
    return localStorage.getItem(BEFORE_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** `openEntry` is a timeline entry to go to and open, as when a split's shared history is tapped. */
export function BatchDetailScreen({ id, openEntry }: { id: string; openEntry?: string | null }) {
  const settings = useSettings();
  const features = useFeatures();
  const versionsOn = features.versions;
  const data = useQuery(async () => {
    const batch = await batches.get(id);
    if (!batch) return { batch: null, events: [], inherited: new Set<string>(), recipe: null, equipment: [], allBatches: [] as Batch[] };
    const all = await events.list();
    const allBatches = await batches.list();
    // A sub-batch's timeline starts with the history of the batch it was split from.
    const timeline = timelineOf(batch, allBatches, all);
    return {
      batch,
      events: timeline.events.sort(newestFirst),
      inherited: timeline.inherited,
      recipe: batch.recipeId ? ((await recipes.get(batch.recipeId)) ?? null) : null,
      equipment: await equipment.list(),
      allBatches,
      allEvents: all,
    };
  }, [id]);

  const library = useQuery(() => ingredients.list()) ?? [];
  /**
   * Yeast pitched today or earlier on a Planned batch means it's fermenting: offer to move it to Primary.
   * A pitch dated in the future is still a plan. An edit asks only if it wasn't a pitch by then already.
   */
  const pitchDate = (e: Partial<BatchEvent> | null) =>
    e && !e.deletedAt && e.date && e.date.slice(0, 10) <= today() && (e.type === 'pitch' || entryCategory(e as BatchEvent, library) === 'yeast') ? e.date : null;
  const offerPrimary = (saved: Partial<BatchEvent>, before: BatchEvent | null) => {
    const date = pitchDate(saved);
    if (date && !pitchDate(before) && data?.batch?.status === 'planned') setPitched(date);
  };
  const categories = categoriesOf(settings);
  // An ingredient entry shows its category's icon; other entries, their type's.
  const iconFor = (event: BatchEvent) => {
    const category = entryCategory(event, library);
    const found = category ? categories.find((c) => c.id === category) : undefined;
    const id = found ? categoryIcon(found) : null;
    return id ? <CategoryIcon id={id} size={20} strokeWidth={1.75} /> : <Icon name={EVENT_ICONS[event.type]} size={20} />;
  };
  // Every vessel, deleted ones too, so an old Racked entry still says where it went.
  const vesselNames = useQuery(async () => new Map((await getAll<Equipment>('equipment')).map((e) => [e.id, e.name]))) ?? new Map<string, string>();
  const titleOf = (event: BatchEvent) => {
    const into = event.type === 'rack' ? rackedInto(event) : undefined;
    if (into) {
      const names = into.map((f) => vesselNames.get(f.vesselId)).filter((n): n is string => !!n);
      return names.length ? `Racked into ${listNames(names)}` : 'Racked';
    }
    return eventTitle(event, entryCategory(event, library));
  };

  // null: closed. 'new': adding an entry. An event: editing that entry.
  const [entry, setEntry] = useState<BatchEvent | 'new' | null>(null);
  // A new entry of a type, from a reminder's Done.
  const [entryType, setEntryType] = useState<EventType>('gravity');
  // From Stats: the stage change the timeline is missing.
  const [entryStage, setEntryStage] = useState<{ stage: BatchStatus; date: string } | null>(null);
  // Reminders: adding (true) or editing one.
  const [reminding, setReminding] = useState<Reminder | true | null>(null);
  // Change on a suggestion: the reminder sheet starts from it.
  const [suggestedStart, setSuggestedStart] = useState<Suggestion | null>(null);
  const allReminders = useQuery(() => reminders.list()) ?? [];
  // This batch's photos: of the batch, its timeline entries and its bottles' labels.
  const allPhotos = useQuery(() => photoStore.list());
  const batchPhotos = photosNewestFirst((allPhotos ?? []).filter((p) => p.batchId === id && p.bytes > 0));
  const photosOf = (eventId: string) => batchPhotos.filter((p) => p.eventId === eventId).reverse();
  // Entries imported from another app whose photo didn't come over, and hasn't been added since.
  const missingPhotos = (data?.events ?? []).filter((e) => e.photoMissing && !data?.inherited.has(e.id) && photosOf(e.id).length === 0);
  // A timeline entry's photo, open full screen among the batch's photos.
  const [photoOpen, setPhotoOpen] = useState<number | null>(null);
  const cover = batchPhotos.find((p) => p.id === data?.batch?.coverPhotoId) ?? null;
  const [coverOpen, setCoverOpen] = useState(false);
  const describePhoto = (p: Photo) => {
    const entry = p.eventId ? data?.events.find((e) => e.id === p.eventId) : undefined;
    return entry ? `${titleOf(entry)} · ${fmtDateShort(entry.date.slice(0, 10))}` : null;
  };
  // A reminder suggested after something's logged here: the entry, and what to suggest.
  const [openedAt] = useState(() => new Date().toISOString());
  const prompted = useRef(new Set<string>());
  const [suggested, setSuggested] = useState<{ entry: BatchEvent; s: Suggestion } | null>(null);
  // Done on a reminder in Due came here to open its entry: done once the batch is shown.
  const [pendingAct, setPendingAct] = useState(() => takePendingAction(id));
  const actRef = useRef<(action: BatchAction) => void>(() => {});
  // Something new on the timeline since the page opened, from any sheet or button: suggest once.
  useEffect(() => {
    // A batch that was split has nothing coming up: its sub-batches do.
    if (!data?.batch || data.batch.status === 'split' || !features.suggestReminders) return;
    const fresh = data.events.filter((e) => e.createdAt >= openedAt && !prompted.current.has(e.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (fresh.length === 0) return;
    for (const e of fresh) prompted.current.add(e.id);
    // Ingredients logged with an entry (a Stabilized entry's stabilizers) aren't what was done: the entry is.
    const lead = fresh.find((e) => !e.partOf);
    if (!lead) return;
    const s = suggestAfter(lead, data.batch, data.events, allReminders);
    if (s) setSuggested({ entry: lead, s });
  }, [data?.events, data?.batch?.status]);
  useEffect(() => {
    if (!pendingAct || !data?.batch) return;
    actRef.current(pendingAct);
    setPendingAct(null);
  }, [pendingAct, !!data?.batch]);
  // Bottling: false when closed; otherwise the Bottled timeline entry it was opened from, if any.
  const [bottling, setBottling] = useState<{ entry: BatchEvent | null } | false>(false);
  // The Bottled entry opens bottling, to add bottles; its own date and removal are a tap further.
  const openForEditing = (event: BatchEvent) => (isBottledEntry(event) ? setBottling({ entry: event }) : setEntry(event));
  useEffect(() => {
    if (!openEntry || !data?.batch) return;
    const event = data.events.find((e) => e.id === openEntry && e.batchId === id);
    if (event) {
      const row = document.getElementById(`entry-${event.id}`);
      row?.scrollIntoView({ block: 'center' });
      // Closing the entry comes back to its row.
      row?.querySelector('button')?.focus({ preventScroll: true });
      openForEditing(event);
    }
    // Opened once: Back, or a reload, doesn't open it again.
    navigate(`/batches/${id}`, { replace: true });
  }, [openEntry, !!data?.batch]);
  // Done on "Backsweeten or bottle": which of the two it was.
  const [choosingFinish, setChoosingFinish] = useState(false);
  const [planning, setPlanning] = useState(false);
  const packs = usePackaging();
  const [savingRecipe, setSavingRecipe] = useState(false);
  const [archiving, setArchiving] = useState(false);
  // Moving from fermenting to Aging asks for the final reading.
  // 'stabilized': offered after a Stabilized entry, rather than asked for by the Aging button.
  const [finishing, setFinishing] = useState<false | true | 'stabilized'>(false);
  // An ingredient being logged from the Ingredients card.
  const [logging, setLogging] = useState<IngredientLine | null>(null);
  // A nutrient dose: logged as of now, not the start date. Fermaid K and its DAP go in together.
  const [loggingDose, setLoggingDose] = useState<IngredientLine[] | null>(null);
  // Backsweetening ticked to ferment after fermentation ended: offer to go back to Secondary.
  const [restarting, setRestarting] = useState(false);
  // Yeast pitched while Planned: when, to offer the move to Primary as of then.
  const [pitched, setPitched] = useState<string | null>(null);
  // Offered after moving to Secondary, when you track vessels: which one it was racked into.
  const [racking, setRacking] = useState(false);
  // After racking into several vessels: offered sub-batches.
  const [splitting, setSplitting] = useState<{ fills: VesselFill[]; date: string } | null>(null);
  // Racked into several vessels and on to Aging, which asks for the final gravity first: the offer of sub-batches waits until that's done.
  const [splitAfterFinish, setSplitAfterFinish] = useState<{ fills: VesselFill[]; date: string } | null>(null);
  // Closed to start, so a sub-batch shows what happened since the split; remembered for all of them.
  const [beforeOpen, setBeforeOpen] = useState(readBeforeOpen);
  const toggleBefore = () => {
    setBeforeOpen(!beforeOpen);
    try {
      localStorage.setItem(BEFORE_OPEN_KEY, beforeOpen ? '0' : '1');
    } catch {
      // Not remembered, but still opened.
    }
  };
  const [undoingSplit, setUndoingSplit] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const stockView = useStock();
  const [sharing, setSharing] = useState(false);
  // What a share shows: the batch's real results, with its recipe's steps if it came from one.
  const shareFacts = useMemo(() => {
    const b = data?.batch;
    if (!b || !data) return null;
    const bottled = data.events
      .filter((e) => e.type === 'status' && e.toStatus === 'bottled' && !e.deletedAt)
      .map((e) => e.date)
      .sort()[0];
    const fin = isFermentationComplete(b) || finalReading(data.events) != null;
    return batchFacts({
      batch: b,
      volume: b.volumeL != null ? fmtVolume(b.volumeL, b.volumeUnit ?? volumeUnitOf(settings)) : '',
      og: originalGravity(b, data.events),
      sg: currentGravity(b, data.events),
      abv: batchAbv(b, data.events),
      final: fin,
      estimated: abvEstimate(b, data.events) != null,
      bottled: bottled ?? null,
      recipeName: data.recipe?.name ?? null,
      added: addedLines(data.events),
      // The steps of the version it was brewed from, when that's known.
      steps: data.recipe ? (b.recipeVersion != null && versionOf(data.recipe, b.recipeVersion) ? recipeAt(data.recipe, b.recipeVersion).steps : data.recipe.steps) : [],
    });
  }, [data, settings]);

  // With the photos too, or the vessel would show its icon before its cover.
  if (!data || !allPhotos) return <TopBar title="Batch" back="/" />;
  const { batch } = data;
  if (!batch) {
    return (
      <>
        <TopBar title="Batch" back="/" />
        <p className="notice">This batch no longer exists.</p>
      </>
    );
  }

  const og = originalGravity(batch, data.events);
  const sg = currentGravity(batch, data.events);
  const abv = batchAbv(batch, data.events);
  const complete = isFermentationComplete(batch);
  const estimated = abvEstimate(batch, data.events) != null;
  const { addedSugar } = analyzeGravity(batch, data.events);
  // Sugar added later by step feeding or backsweetening raises the potential.
  // Targets switched off: worked out as if none were set (what was set stays, for when they're back).
  const aimed = features.targets ? batch : { ...batch, targetFG: null, targetMode: undefined, targetAbv: null };
  const fullOg = effectiveOG(batch, data.events);
  // The yeast's limit: past it, sugar stays as sweetness.
  const yeast = features.targets ? yeastLimit([...batch.ingredients, ...data.events.filter((e) => e.type === 'ingredient' && !e.deletedAt && e.ingredient).map((e) => ({ name: e.ingredient!, ingredientId: e.ingredientId }))], library) : null;
  const yeastStop = yeast && fullOg != null ? yeastStopsAt(fullOg, yeast) : null;
  const unlimited = projectedAbv(fullOg, aimed);
  const projected = heldToYeast(unlimited, fullOg, yeast?.tolerance ?? null, abv);
  // How sweet it is: under Gravity while fermenting (where it would stop), and in its own tile after,
  // where backsweetening can take it above the FG.
  const now = gravityNow(batch, data.events);
  const final = finalReading(data.events);
  const sweetShown = sweetnessEntries(data.events);
  const reached = targetReached(aimed, data.events);
  // Progress, in Stats: how far it has fermented, how fast (while fermenting), and how long to go.
  const attenuationNow = attenuation(batch, data.events);
  const rate = isFermenting(batch.status) ? fermentationRate(batch, data.events) : null;
  const toTarget = daysToTarget(aimed, data.events, yeastStop);

  const currentStage = currentIngredientStage(batch.status);
  // A planned batch can log its Primary ingredients already, as they go in before the yeast.
  const logUpTo = batch.status === 'planned' ? 'primary' : currentStage;
  const added = addedLines(data.events);
  // Hide Add and the "Tap an ingredient" hint only show while something is left to log.
  const toLog = anyToLog(batch.ingredients, logUpTo, added);
  // For tracked ingredients not logged yet: whether there's enough on hand. Archived batches don't need any.
  // How many ingredients still to add there isn't enough of, for a link to the shopping list.
  const shortOf = (line: IngredientLine) => {
    const kind = added.has(line.id) ? null : stockFor(line)?.kind;
    return kind === 'short' || kind === 'out';
  };
  const stockFor = (line: IngredientLine): StockNote | null => {
    if (batch.status === 'archived' || batch.status === 'split' || !stockView || line.notFromStock) return null;
    const ledger = stockView.ledgerForLine(line);
    if (!ledger) return null;
    if (ledger.onHand <= 0) return { kind: 'out', text: 'Out' };
    const { quantity, unit } = splitAmount(line);
    const amount = parseNum(quantity);
    if (amount == null) return null;
    const need = needFor(ledger, amount, unit);
    if (need.kind === 'enough') return { kind: 'enough', text: 'Have' };
    if (need.kind === 'short') return { kind: 'short', text: `Short ${fmtAmount(need.short, ledger.unit)}` };
    if (need.kind === 'out') return { kind: 'out', text: 'Out' };
    return null;
  };
  const shortCount = batch.ingredients.filter(shortOf).length;

  const hasVessels = features.equipment && data.equipment.some((e) => e.kind === 'vessel');
  const parentBatch = batch.parentId ? data.allBatches.find((b) => b.id === batch.parentId) : undefined;
  const subBatches = batch.status === 'split' ? subBatchesOf(batch, data.allBatches) : [];
  const undoable = batch.status === 'split' && canUndoSplit(batch, subBatches, data.allEvents ?? []);
  const inVessels = vesselsOf(batch, data.equipment);
  // Its latest Carbonated entry, if any: the batch is carbonated from then on.
  const carbonated = carbonationOf(data.events);
  const vesselUnit = batch.volumeUnit ?? volumeUnitOf(settings);
  // Its nutrient schedule: every dose is in Ingredients, and the next one in Coming up.
  const doses = features.nutrients ? dosesOf(batch, data.events, nowLocal()) : [];
  const next = nextDose(batch, doses);
  const dosesDueNow = next ? doses.filter((d) => d.state === 'due').length : 0;
  // Coming up: this batch's open reminders, due or not, and its next dose, soonest first.
  const mine: DueItem[] = [...openReminders(allReminders, batch), ...(next ? [{ kind: 'dose' as const, dose: next, batch, dueAt: next.dueAt }] : [])].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  /** What a reminder's Done opens: the entry it's for, the bottling sheet (or a choice of that or backsweetening), stage moves, or a dose's log. */
  const act = (action: BatchAction) => {
    if (action.kind === 'dose') {
      const open = doseWith(doses, action.lineId)?.parts.flatMap((p) => (p.logged ? [] : [p.line]));
      if (open?.length) setLoggingDose(open);
      return;
    }
    if (action.kind === 'bottle') return setBottling({ entry: null });
    if (action.kind === 'finish') return setChoosingFinish(true);
    if (action.kind === 'rack' && batch.status === 'primary') return void setStatus('secondary');
    setEntryType(({ reading: 'gravity', rack: 'rack', stabilize: 'stabilize', taste: 'tasting' } as const)[action.kind]);
    setEntry('new');
  };
  actRef.current = act;
  /**
   * After a new Racked entry: the stage it was moved on to, then the offer of sub-batches when it went
   * into several vessels (so they start in the new stage). Aging asks for the final gravity first, as
   * the stage buttons do, when fermentation isn't done.
   */
  const afterRack = async (stage: RackStage | null, several: VesselFill[] | null, date: string) => {
    const split = several ? { fills: several, date } : null;
    if (stage === 'aging' && !complete && !finalReading(data.events)) {
      setSplitAfterFinish(split);
      return setFinishing(true);
    }
    if (stage) {
      // Read fresh: the racking just saved the batch's vessels (and maybe its volume).
      const fresh = await batches.get(batch.id);
      if (fresh) await changeStatus(fresh, stage, {}, date);
      toast(`Racked and moved to ${statusLabel(stage)}`);
    }
    if (split) setSplitting(split);
  };
  const setStatus = async (status: BatchStatus) => {
    // Bottling asks how many bottles first, then fills the cellar. Tapping Bottled again adds more.
    if (status === 'bottled') return setBottling({ entry: null });
    if (status === batch.status) return;
    if (status === 'aging' && !complete && !finalReading(data.events)) return setFinishing(true);
    await changeStatus(batch, status);
    if (status === 'secondary' && batch.status === 'primary' && hasVessels) setRacking(true);
  };

  // A sub-batch's timeline in two parts: its own entries, and what it shares with the batch it was split
  // from. Stages are worked out over the whole of it, so each part keeps the right ones.
  const allSections = timelineSections(data.events, batch.status);
  const only = (keep: (e: BatchEvent) => boolean) => allSections.map((s) => ({ ...s, events: s.events.filter(keep) })).filter((s) => s.events.length > 0);
  const sections = only((e) => !data.inherited.has(e.id));
  const before = only((e) => data.inherited.has(e.id));
  const timelineRow = (event: BatchEvent) => {
    // Old stage entries keep their wording in the note, which is already the title.
    const showNote = event.note && !(event.type === 'status' && !event.toStatus);
    return (
      <li key={event.id} id={`entry-${event.id}`} className="timeline-row">
        <button
          type="button"
          className="timeline-entry"
          // An entry from before a split belongs to the batch it was split from: it opens there.
          onClick={() => (data.inherited.has(event.id) ? navigate(`/batches/${event.batchId}?entry=${encodeURIComponent(event.id)}`) : openForEditing(event))}
          aria-label={data.inherited.has(event.id) ? `${titleOf(event)}, ${fmtDate(event.date)}, from ${data.allBatches.find((b) => b.id === event.batchId)?.name ?? 'the batch it was split from'}` : isBottledEntry(event) ? `Bottling, ${fmtDate(event.date)}` : `Edit ${titleOf(event)}, ${fmtDate(event.date)}`}
        >
          <span className="timeline-icon">
            {iconFor(event)}
          </span>
          <span className="timeline-body">
            <span className="timeline-head">
              <strong className="timeline-title">
                <span>
                  {titleOf(event)}
                  {eventValue(event, settings) && <span className="timeline-value"> {eventValue(event, settings)}</span>}
                  {sweetShown.has(event.id) && event.value != null && <span className="timeline-sweet"> · {sweetnessOf(event.value).label}</span>}
                  {event.type === 'gravity' && event.id === final?.id && (
                    <>
                      {' '}
                      <span className="final-chip">Final</span>
                    </>
                  )}
                  {event.type === 'gravity' && event.og && (
                    <>
                      {' '}
                      <span className="og-chip">OG</span>
                    </>
                  )}
                </span>
                {(event.type === 'tasting' || event.type === 'review') && <RatingBadge rating={event.rating} small />}
              </strong>
              <time dateTime={event.date}>{fmtDateShort(event.date)}</time>
            </span>
            {/* Backsweetening usually isn't meant to ferment, so only the exception is marked. */}
            {event.type === 'backsweeten' && event.ferments === true && <span className="timeline-note">Expected to ferment</span>}
            {showNote && <span className="timeline-note">{event.note}</span>}
          </span>
          <span className="timeline-edit">
            <Icon name={data.inherited.has(event.id) ? 'chevron' : 'edit'} size={18} />
          </span>
        </button>
        {event.photoMissing && photosOf(event.id).length === 0 && !data.inherited.has(event.id) && (
          <AddPhotoButton target={{ batchId: batch.id, eventId: event.id }} className="btn btn-small timeline-add-photo">
            <Icon name="camera" size={16} />
            Add photo
          </AddPhotoButton>
        )}
        {photosOf(event.id).length > 0 && (
          <div className="timeline-photos">
            {photosOf(event.id).map((p) => (
              <button key={p.id} type="button" className="timeline-photo" aria-label={`Open the photo${p.caption ? `: ${p.caption}` : ''} from ${titleOf(event)}`} onClick={() => setPhotoOpen(batchPhotos.indexOf(p))}>
                <PhotoImg photo={p} alt="" />
              </button>
            ))}
          </div>
        )}
      </li>
    );
  };
  const sectionOf = (section: TimelineSection, index: number) => (
    <section key={`${section.stage}-${index}`} aria-label={`${statusLabel(section.stage)} stage`}>
      <h3 className="stage-divider">{statusLabel(section.stage)}</h3>
      <ol className="timeline">{section.events.map(timelineRow)}</ol>
    </section>
  );

  return (
    <>
      <TopBar title={batch.name} back="/">
        {batchPhotos.length === 0 && (
          <AddPhotoButton target={{ batchId: batch.id }} className="icon-btn" label="Add photos">
            <Icon name="camera" />
          </AddPhotoButton>
        )}
        <button type="button" className="icon-btn" aria-label="Share batch" onClick={() => setSharing(true)}>
          <Icon name="share" />
        </button>
        <Link to={`/batches/${batch.id}/edit`} className="icon-btn" aria-label="Edit batch">
          <Icon name="edit" />
        </Link>
      </TopBar>

      <section className="hero">
        <RatingBadge rating={batch.rating} reserve />
        <button type="button" className="hero-art-btn" aria-label={cover ? 'Change cover photo' : 'Add a cover photo'} onClick={() => setCoverOpen(true)}>
          <BatchArt batch={batch} size={168} equipment={data.equipment} timeline={data.events} photo={cover} />
        </button>
        <p className="hero-sub">
          {styleOrType(batch)} · {batchSubtitle(batch)}
        </p>
      </section>

      {settings.cloudSharing && <CloudLinksRow owner={{ kind: 'batch', id: batch.id, links: batch.shortLinks ?? [] }} name={batch.name} />}

      {batchPhotos.length > 0 && (
        <PhotoStrip
          photos={batchPhotos}
          target={{ batchId: batch.id }}
          label="Photos"
          describe={describePhoto}
        />
      )}
      {photoOpen !== null && photoOpen >= 0 && <PhotoViewer photos={batchPhotos} start={photoOpen} onClose={() => setPhotoOpen(null)} describe={describePhoto} />}

      {parentBatch && (
        <p className="split-from muted">
          Split from <Link to={`/batches/${parentBatch.id}`}>{parentBatch.name}</Link> on {fmtDate(batch.splitAt)}. Its history up to then is shared by every split.
        </p>
      )}

      {batch.status === 'split' ? (
        <div className="archived-note split-note">
          <span>
            <strong>Split on {fmtDate(batch.splitAt)}</strong>
            <span className="muted">
              Into{' '}
              {subBatches.map((b, i) => (
                <span key={b.id}>
                  {i > 0 && (i === subBatches.length - 1 ? ' and ' : ', ')}
                  <Link to={`/batches/${b.id}`}>{b.name}</Link>
                </span>
              ))}
              . They carry on from here, and what you change here shows in each.
            </span>
          </span>
          {undoable && (
            <button type="button" className="btn btn-small" onClick={() => setUndoingSplit(true)}>
              Undo split
            </button>
          )}
        </div>
      ) : batch.status === 'archived' ? (
        <div className="archived-note">
          <span>
            <strong>Archived</strong>
            <span className="muted">Hidden from Active and Bottled. Everything else still works.</span>
          </span>
          <button type="button" className="btn btn-small" onClick={() => void unarchiveBatch(batch).then(() => toast('Batch unarchived'))}>
            Unarchive
          </button>
        </div>
      ) : (
        <div className="steps" role="group" aria-label="Status">
          {BATCH_STATUSES.filter((s) => s.id !== 'archived' && s.id !== 'split').map((status) => (
            <button
              key={status.id}
              type="button"
              className={status.id === batch.status ? 'step step-on' : 'step'}
              aria-pressed={status.id === batch.status}
              onClick={() => setStatus(status.id)}
            >
              {status.label}
            </button>
          ))}
        </div>
      )}

      {/* ABV is the number that matters, so it gets the accent. Potential only says where the batch
          is heading, so while fermenting it's the fourth tile; from Aging on that tile is the gravity now. */}
      <div className="stats">
        <Stat label="OG" value={fmtSG(og)} extra={addedSugar > 0.0005 ? `+${Math.round(addedSugar * 1000)} pts fed` : undefined} />
        <Stat label={complete || final ? 'FG' : 'Gravity'} value={fmtSG(sg)} extra={!complete && sg != null ? sweetnessOf(sg).label : undefined} />
        <Stat label={complete || final ? 'ABV' : 'ABV so far'} value={estimated ? `≈ ${fmtPercent(abv)}` : fmtPercent(abv)} highlight extra={estimated ? 'Estimated' : undefined} />
        {complete ? (
          <Stat label="Now" value={now == null ? '—' : fmtSG(now)} extra={now == null ? 'Take a reading' : sweetnessOf(now).label} />
        ) : (
          <Stat
            label="Potential"
            value={fmtPercent(projected?.potential)}
            extra={
              projected == null ? undefined : projected.mode === 'abv' && projected.target != null ? (
                // Two lines, so it fits a phone. Drier than 0.990 can't be counted on: show the range of sugar it needs (to 0.990 and to 1.000).
                <>
                  Target {fmtPercent(projected.target)}
                  <br />
                  {projected.reachable ? (
                    `FG ${fmtSG(projected.targetFG)}`
                  ) : (
                    // Its own line, so the range fits a phone-width tile.
                    <>
                      needs
                      <br />
                      {fmtPoints(pointsNeeded(projected.targetFG))} pts
                    </>
                  )}
                </>
              ) : projected.showTarget && projected.target != null ? (
                `Target ${fmtPercent(projected.target)}`
              ) : projected.potential < unlimited!.potential ? (
                "The yeast's limit"
              ) : projected.potentialFG < 0.9995 ? (
                // Worked out to a target FG below 1.000.
                `at ${fmtSG(projected.potentialFG)}`
              ) : undefined
            }
          />
        )}
      </div>

      {reached && projected?.target != null && batch.targetNoticeDismissed !== Number(projected.target.toFixed(2)) && (
        <div className="notice-inline target-reached" role="status">
          <p>
            <strong>Target reached.</strong> {fmtPercent(abv)} of the {fmtPercent(projected.target)} you aimed for.
          </p>
          {/* Dismissed for this target: it comes back if the target changes. */}
          <button type="button" className="icon-btn notice-dismiss" aria-label="Dismiss" onClick={() => void batches.save({ ...batch, targetNoticeDismissed: Number(projected.target!.toFixed(2)) })}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}

      {mine.length > 0 && (
        <section className="card reminders-card" aria-labelledby="batch-reminders">
          <div className="card-head">
            <h2 id="batch-reminders">Coming up</h2>
            {/* One dose is shown at a time, so more than one due is said here. */}
            {dosesDueNow > 1 && <span className="due-badge">{dosesDueNow} doses due</span>}
            <button type="button" className="btn btn-small" onClick={() => setReminding(true)}>
              <Icon name="plus" size={18} />
              Reminder
            </button>
          </div>
          <DueList items={mine} showBatch={false} label="Coming up for this batch" onAct={(_, action) => act(action)} onEdit={(r) => setReminding(r)} />
        </section>
      )}

      <GravityChart line={chartLine(batch, data.events)} />

      <CollapsibleCard
        id="details"
        title="Details"
        summary={[batch.volumeL != null ? fmtVolumeBoth(batch.volumeL, batch.volumeUnit, volumeUnitOf(settings)) : null, features.equipment ? inVessels.map(({ vessel }) => vessel.name).join(', ') || null : null, `${batch.status === 'planned' ? 'Planned start' : 'Started'} ${fmtDate(batch.startDate)}`].filter(Boolean).join(' · ')}
      >
        <dl className="facts">
          {batch.volumeL != null && (
            <>
              <dt>Volume</dt>
              <dd>{fmtVolumeBoth(batch.volumeL, batch.volumeUnit, volumeUnitOf(settings))}</dd>
            </>
          )}
          {features.equipment && inVessels.length > 0 && (
            <>
              <dt>{inVessels.length > 1 ? 'Vessels' : 'Vessel'}</dt>
              <dd>
                {inVessels.map(({ vessel, volumeL }) => {
                  const room = headspace(vessel.capacityL, volumeL);
                  return (
                    <span key={vessel.id} className="vessel-line">
                      <Link to="/equipment">{vessel.name}</Link>
                      {vessel.name.toLowerCase().includes(vesselTypeLabel(vessel).toLowerCase()) ? '' : ` (${vesselTypeLabel(vessel).toLowerCase()})`}
                      {inVessels.length > 1 && volumeL != null && ` · ${fmtVolume(volumeL, vesselUnit)}`}
                      {room && <span className={room.liters < -0.005 ? 'vessel-room vessel-over' : 'vessel-room'}>{fmtHeadspace(room, vesselUnit)}</span>}
                    </span>
                  );
                })}
              </dd>
            </>
          )}
          {carbonated && (
            <>
              <dt>Carbonation</dt>
              <dd>{carbonationSummary(carbonated)}</dd>
            </>
          )}
          {/* A planned batch hasn't started: its date is when it's meant to. */}
          <dt>{batch.status === 'planned' ? 'Planned start' : 'Started'}</dt>
          <dd>{fmtDate(batch.startDate)}</dd>
          {data.recipe && (
            <>
              <dt>Recipe</dt>
              <dd>
                <Link to={`/recipes/${data.recipe.id}`}>{data.recipe.name}</Link>
                {versionsOn && batch.recipeVersion != null && (
                  <>
                    {' · '}
                    {versionOf(data.recipe, batch.recipeVersion) ? (
                      <Link to={`/recipes/${data.recipe.id}/versions`}>{versionLabel(versionOf(data.recipe, batch.recipeVersion)!)}</Link>
                    ) : (
                      <span className="muted">v{batch.recipeVersion}, since deleted</span>
                    )}
                  </>
                )}
              </dd>
            </>
          )}
          {yeast && (
            <>
              <dt>Yeast</dt>
              <dd>
                {yeast.name}
                <span className="vessel-room">Up to about {fmtPercent(yeast.tolerance, Number.isInteger(yeast.tolerance) ? 0 : 1)}</span>
              </dd>
              {yeastStop != null && !complete && !final && (
                <>
                  <dt>Likely finish</dt>
                  <dd>
                    {stopsShort(yeastStop) ? `${sweetnessOf(yeastStop).label}, near ${fmtSG(yeastStop)}` : 'Can finish dry'}
                    <span className="vessel-room">{stopsShort(yeastStop) ? 'The yeast stops before the sugar runs out' : 'The sugar runs out first'}</span>
                  </dd>
                </>
              )}
            </>
          )}
          <CostFacts lines={batch.ingredients} volumeL={batch.volumeL} batchId={batch.id} />
        </dl>
      </CollapsibleCard>

      <StatsCard
        batch={batch}
        events={data.events}
        splitFrom={parentBatch?.name}
        attenuation={attenuationNow}
        rate={rate}
        toTarget={toTarget}
        // A split batch's stages are its sub-batches' now, so none are added to it.
        onAddStage={
          batch.status === 'split'
            ? undefined
            : (start) => {
                setEntryType('status');
                setEntryStage(start);
                setEntry('new');
              }
        }
      />

      {batch.ingredients.length > 0 && (
        <CollapsibleCard
          id="ingredients"
          title="Ingredients"
          summary={[plural(batch.ingredients.length, 'ingredient'), shortCount > 0 ? `${shortCount} short` : null].filter(Boolean).join(' · ')}
          actions={
            <div className="card-head-actions">
              <Link to={`/batches/${batch.id}/edit?section=ingredients`} className="btn btn-quiet btn-small" aria-label="Edit ingredients">
                Edit
              </Link>
              {/* For people who keep the list but don't log it: hides + Add on every batch. */}
              {toLog && (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  aria-pressed={!!settings.hideIngredientAdd}
                  onClick={() => void saveSettings({ hideIngredientAdd: !settings.hideIngredientAdd })}
                >
                  {settings.hideIngredientAdd ? 'Show Add' : 'Hide Add'}
                </button>
              )}
            </div>
          }
        >
          {toLog && !settings.hideIngredientAdd && (
            <p className="field-hint">Tap an ingredient when it goes in, to log it on the timeline.</p>
          )}
          <LoggableIngredients
            lines={batch.ingredients}
            current={currentStage}
            logUpTo={logUpTo}
            added={added}
            // A dose starts at now, not at the batch's start date.
            onLog={(line) => (doseWith(doses, line.id) ? setLoggingDose([line]) : setLogging(line))}
            canAdd={!settings.hideIngredientAdd}
            stockFor={stockFor}
            schedule={doses.length > 0 ? { doses, going: batch.status !== 'bottled' && batch.status !== 'archived', tosna: batch.nutrientPlan?.mix !== 'kdap', foot: <ScheduleFoot batch={batch} doses={doses} /> } : null}
            onMoveTo={batch.status === 'archived' ? undefined : (stage) => void setStatus(STATUS_FOR_STAGE[stage])}
          />
          {shortCount > 0 && <ShoppingLink label={`${plural(shortCount, 'ingredient')} short`} />}
        </CollapsibleCard>
      )}

      {batch.notes && (
        <CollapsibleCard id="notes" title="Notes" summary={batch.notes.split('\n')[0]}>
          <p className="prose">{batch.notes}</p>
        </CollapsibleCard>
      )}

      <RatingCard value={batch.rating} name={batch.name} onChange={(rating) => setBatchRating(batch, rating)} />

      <section className="card">
        <div className="card-head">
          <h2>Timeline</h2>
          <button type="button" className="btn btn-primary btn-small" onClick={() => setEntry('new')}>
            <Icon name="plus" size={18} />
            Add entry
          </button>
        </div>
        {missingPhotos.length > 0 && (
          <div className="warning missing-photos" role="note">
            <p>
              <strong>{missingPhotos.length === 1 ? "1 photo wasn't imported." : `${missingPhotos.length} photos weren't imported.`}</strong> Add {missingPhotos.length === 1 ? 'it' : 'them'} to the
              entries marked below, if you have {missingPhotos.length === 1 ? 'it' : 'them'}.
            </p>
            <button type="button" className="link-button" onClick={() => void Promise.all(missingPhotos.map((e) => events.save({ ...e, photoMissing: false })))}>
              Don't ask again
            </button>
          </div>
        )}
        {data.events.length === 0 ? (
          <p className="muted">Nothing logged yet. Add a gravity reading or a note to start the timeline.</p>
        ) : (
          <div className="timeline-sections">
            {sections.length === 0 && <p className="muted timeline-none">Nothing logged since the split.</p>}
            {sections.map(sectionOf)}
            {before.length > 0 && (
              <section className="before-split" aria-label="Before the split">
                <h3>
                  <button type="button" className="fold-toggle before-split-toggle" aria-expanded={beforeOpen} onClick={toggleBefore}>
                    <span className={`fold-chevron${beforeOpen ? ' open' : ''}`} aria-hidden="true">
                      <Icon name="chevron" size={16} />
                    </span>
                    Before the split
                    <span className="before-split-count">
                      {plural(data.inherited.size, 'entry', 'entries')} · {fmtDateShort(batch.splitAt!)}
                    </span>
                  </button>
                </h3>
                {beforeOpen && (
                  <>
                    <p className="field-hint">
                      Shared by every split. Tap an entry to edit it on {parentBatch ? <Link to={`/batches/${parentBatch.id}`}>{parentBatch.name}</Link> : 'the original batch'}.
                    </p>
                    {before.map(sectionOf)}
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </section>

      <div className="button-row">
        {isActive(batch.status) && batch.status !== 'planned' && (
          <button type="button" className="btn" onClick={() => setBottling({ entry: null })}>
            <Icon name="cellar" size={20} />
            Bottle this batch
          </button>
        )}
        {batch.status === 'archived' && !data.events.some((e) => e.type === 'status' && e.toStatus === 'bottled' && !e.deletedAt) && (
          <button type="button" className="btn" onClick={() => setBottling({ entry: null })}>
            <Icon name="cellar" size={20} />
            Log bottling
          </button>
        )}
        {features.equipment && isActive(batch.status) && (packs?.items.length ?? 0) > 0 && (
          <button type="button" className="btn" onClick={() => setPlanning(true)}>
            <Icon name="list" size={20} />
            Plan bottling
          </button>
        )}
        <button type="button" className="btn" onClick={() => setReminding(true)}>
          <Icon name="flag" size={20} />
          Add reminder
        </button>
        <Link to={`/calculators?batch=${batch.id}`} className="btn">
          <Icon name="calculator" size={20} />
          Calculators
        </Link>
        <button type="button" className="btn" onClick={() => setSavingRecipe(true)}>
          <Icon name="recipes" size={20} />
          {data.recipe && !data.recipe.sharedFrom ? 'Update recipe' : 'Save as recipe'}
        </button>
        {batch.status !== 'archived' && (
          <button type="button" className="btn" onClick={() => setArchiving(true)}>
            <Icon name="archive" size={20} />
            Archive
          </button>
        )}
        <button type="button" className="btn btn-danger-quiet" onClick={() => setDeleting(true)}>
          <Icon name="trash" size={20} />
          Delete
        </button>
      </div>

      {archiving && (
        <ConfirmSheet
          title="Archive this batch?"
          message={`"${batch.name}" moves to the Archived filter and shows as a book on the shelf. You can unarchive it at any time.`}
          confirmLabel="Archive"
          tone="normal"
          onClose={() => setArchiving(false)}
          onConfirm={async () => {
            await archiveBatch(batch);
            setArchiving(false);
            toast('Batch archived');
          }}
        />
      )}

      {savingRecipe && <RecipeSheet batch={batch} events={data.events} recipe={data.recipe} settings={settings} onClose={() => setSavingRecipe(false)} />}
      {reminding && <ReminderSheet batch={batch} existing={reminding === true ? null : reminding} start={suggestedStart ?? undefined} onClose={() => { setReminding(null); setSuggestedStart(null); }} />}
      {suggested && !reminding && (
        <div className="suggest-bar" role="status">
          <Icon name="bell" size={18} />
          <span className="suggest-text">{suggested.s.prompt}</span>
          <button
            type="button"
            className="btn btn-small btn-primary"
            onClick={async () => {
              const s = suggested.s;
              const saved = await reminders.save({ batchId: batch.id, kind: s.kind, text: s.text ?? '', dueAt: daysAhead(nowLocal(), s.days), repeat: s.repeat ?? 'none', note: '', doneAt: null });
              setSuggested(null);
              toast(`${reminderTitle(saved)}: ${fmtDateTime(saved.dueAt)}`);
            }}
          >
            Add
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setSuggestedStart(suggested.s);
              setSuggested(null);
              setReminding(true);
            }}
          >
            Change
          </button>
          <button type="button" className="icon-btn suggest-skip" aria-label="Skip" onClick={() => setSuggested(null)}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      {entry && (
        <EventSheet batch={batch} settings={settings} existing={entry === 'new' ? null : entry} startType={entryType} startStage={entryStage} onClose={() => {
          setEntry(null);
          // Add entry starts on Gravity again after a missing stage change.
          if (entryStage) setEntryType('gravity');
          setEntryStage(null);
        }} onLogged={offerPrimary} onRestart={() => setRestarting(true)} onStabilized={() => setFinishing('stabilized')} onSecondary={() => hasVessels && setRacking(true)} onRacked={(stage, several, date) => void afterRack(stage, several, date)} />
      )}
      {logging && (
        <LogIngredientSheet
          batch={batch}
          line={logging}
          onClose={() => setLogging(null)}
          onLogged={(saved, before) => {
            offerPrimary(saved, before);
            // Fruit that ferments, in a batch past fermentation: offer to move it back, as for a feeding.
            if (saved.fruit?.ferments && batch.status !== 'split' && isFermentationComplete(batch)) setRestarting(true);
          }}
        />
      )}
      {loggingDose && <LogIngredientSheet batch={batch} line={loggingDose[0]} also={loggingDose.slice(1)} when={nowLocal()} onClose={() => setLoggingDose(null)} onLogged={offerPrimary} />}
      {racking && <RackSheet batch={batch} unit={batch.volumeUnit ?? volumeUnitOf(settings)} onClose={() => setRacking(false)} onSeveral={(fills, date) => setSplitting({ fills, date })} />}
      {splitting && <SplitSheet batch={batch} fills={splitting.fills} date={splitting.date} unit={batch.volumeUnit ?? volumeUnitOf(settings)} onClose={() => setSplitting(null)} />}
      {undoingSplit && (
        <ConfirmSheet
          title="Undo the split?"
          message={`${listNames(subBatches.map((b) => b.name))} go, and ${batch.name} carries on in their vessels. Nothing was logged on them yet, so nothing is lost.`}
          confirmLabel="Undo split"
          onClose={() => setUndoingSplit(false)}
          onConfirm={async () => {
            await undoSplit(batch.id);
            setUndoingSplit(false);
            toast('Split undone');
          }}
        />
      )}
      {finishing && <FinishSheet batch={batch} timeline={data.events} stabilized={finishing === 'stabilized'} onClose={() => {
            setFinishing(false);
            if (splitAfterFinish) setSplitting(splitAfterFinish);
            setSplitAfterFinish(null);
          }} onSecondary={() => hasVessels && setRacking(true)} />}
      {pitched && (
        <ConfirmSheet
          title="Yeast pitched"
          message={`${batch.name} is fermenting now. Move it to Primary?`}
          confirmLabel="Move to Primary"
          cancelLabel="Keep it planned"
          tone="normal"
          onClose={() => setPitched(null)}
          onConfirm={async () => {
            const date = pitched;
            setPitched(null);
            const latest = await batches.get(batch.id);
            // It started when the yeast went in, whatever date was planned.
            if (latest?.status === 'planned') await changeStatus(latest, 'primary', { startDate: date.slice(0, 10) }, date);
            toast('Moved to Primary');
          }}
        />
      )}
      {restarting && (
        <ConfirmSheet
          title="Fermenting again?"
          message={`You expect this sugar to ferment, so ${batch.name} is fermenting again. Move it back to Secondary?`}
          confirmLabel="Move to Secondary"
          cancelLabel="Keep it here"
          tone="normal"
          onClose={() => setRestarting(false)}
          onConfirm={async () => {
            setRestarting(false);
            const latest = await batches.get(batch.id);
            if (latest) await changeStatus(latest, 'secondary', latest.status === 'archived' ? { statusBeforeArchive: null } : {});
            toast('Moved back to Secondary');
          }}
        />
      )}
      {planning && <PlanBottlingSheet batch={batch} onClose={() => setPlanning(false)} />}
      {choosingFinish && (
        <Sheet title="Backsweeten or bottle" onClose={() => setChoosingFinish(false)}>
          <div className="form">
            <p>Which are you doing?</p>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                setChoosingFinish(false);
                setEntryType('backsweeten');
                setEntry('new');
              }}
            >
              Backsweeten
            </button>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => {
                setChoosingFinish(false);
                setBottling({ entry: null });
              }}
            >
              Bottle
            </button>
          </div>
        </Sheet>
      )}
      {bottling && (
        <BottleSheet
          batch={batch}
          timeline={data.events}
          entry={bottling.entry}
          onEditEntry={(e) => {
            setBottling(false);
            setEntry(e);
          }}
          onClose={() => setBottling(false)}
        />
      )}
      {coverOpen && <BatchCoverSheet batch={batch} choices={batchPhotos} onClose={() => setCoverOpen(false)} />}
      {sharing && shareFacts && (
        <ShareSheet
          facts={shareFacts}
          art={<BatchArt batch={batch} size={132} equipment={data.equipment} timeline={data.events} />}
          photos={cover ? [cover, ...batchPhotos.filter((p) => p !== cover)] : batchPhotos}
          color={batch.color}
          recipe={(choices) => batchToShared(batch, shareFacts, { og, fedPoints: Math.round(addedSugar * 1000) || null, fg: complete || finalReading(data.events) != null ? sg : null }, choices)}
          owner={{ kind: 'batch', id: batch.id, links: batch.shortLinks ?? [] }}
          onClose={() => setSharing(false)}
        />
      )}
      {deleting && (
        <ConfirmSheet
          title="Delete this batch?"
          message={`"${batch.name}" and its timeline${batchPhotos.length ? ' and photos' : ''} will be deleted. Bottles already in the cellar stay.${linksStayText(countLinks([batch]), 'Its')}`}
          confirmLabel="Delete batch"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await batches.remove(batch.id);
            await releasePhotos({ batchId: batch.id });
            toast('Batch deleted');
            navigate('/', { replace: true });
          }}
        />
      )}
    </>
  );
}


/** After moving to Secondary: which vessel it was racked into, logged as a Racked entry. */
function RackSheet({ batch, unit, onClose, onSeveral }: { batch: Batch; unit: VolumeUnit; onClose: () => void; onSeveral: (fills: VesselFill[], date: string) => void }) {
  const [fills, setFills] = useState<VesselFill[]>([]);
  const [keepVolume, setKeepVolume] = useState(true);
  const [error, setError] = useState('');
  return (
    <Sheet title="Racked into a new vessel?" onClose={onClose}>
      <div className="form">
        <p>
          Moving to Secondary usually means racking off the lees. Pick the vessel it went into, or several with how much went in each, and a Racked entry goes on the timeline
          {fillsOf(batch).length ? `. ${fillsOf(batch).length > 1 ? 'The old vessels are' : 'The old vessel is'} free again.` : '.'}
        </p>
        <VesselField
          label="Racked into"
          value={fills}
          onChange={(v) => {
            setFills(v);
            setError('');
          }}
          changesVolume
          keepVolume={keepVolume}
          onKeepVolume={setKeepVolume}
          batch={batch}
          unit={unit}
          noneLabel="Choose a vessel"
          current={fillsOf(batch).map((f) => f.vesselId)}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={async () => {
            if (!fills.length) return setError('Choose the vessel it went into, or tap Not now.');
            const date = nowLocal();
            await rackInto(batch.id, fills, date, '', keepVolume);
            toast('Racked');
            onClose();
            // Into several vessels: offer sub-batches.
            if (fills.length > 1) onSeveral(fills, date);
          }}
        >
          Log racking
        </button>
        <button type="button" className="btn btn-block" onClick={onClose}>
          Not now
        </button>
      </div>
    </Sheet>
  );
}
