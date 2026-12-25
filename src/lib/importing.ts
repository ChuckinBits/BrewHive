// Importing a batch from another brewing app: what a reader (such as meadcorner.ts) makes of a
// file, and the records it becomes once the person has chosen what to keep.

import type { Base, Batch, BatchEvent, BatchStatus, BeverageType, CarbLevel, CellarEntry, IngredientLine, IngredientStage, LibraryIngredient, Pour, PourType, Reminder, TempUnit, VolumeUnit } from '../db/types.ts';
import { batchAbv } from './batch.ts';
import { fmtBottle, volumeFromInput, volumeToInput } from './format.ts';
import type { ImportSplit, SplitPicks } from './importSplit.ts';

/** One timeline entry found in the file. */
export interface ImportEntry {
  /** Stable within the file, for ticking entries on and off. */
  key: string;
  /** Local yyyy-mm-ddThh:mm. */
  date: string;
  kind: 'gravity' | 'feeding' | 'ingredient' | 'tasting' | 'note' | 'temperature' | 'ph' | 'bottled';
  /** SG for gravity, and after the sugar for feeding; °C for temperature, pH for ph. */
  value: number | null;
  note: string;
  /** The batch's original gravity: the first reading in the file. */
  og?: boolean;
  /** The reading the other app marked final. */
  final?: boolean;
  /** For tastings: 0 to 10. */
  rating?: number | null;
  /** For tastings: who tasted it, if someone else did. */
  taster?: string;
  tempUnit?: TempUnit;
  ingredient?: { name: string; quantity: string; unit: string };
  /** For bottling: what was filled, one per size. Any of them can turn out to be a racking (see ImportChoices.racked). */
  bottles?: ImportBottles[];
  /** The other app had a photo here that isn't brought over. */
  photoMissing?: boolean;
}

export interface ImportBottles {
  /** Stable within the file, for choosing between bottles and a racking. */
  key: string;
  count: number;
  sizeMl: number;
  /** The size as the other app wrote it, such as "1 gal". */
  size: string;
  carbonation: CarbLevel | null;
  /** What was noted about them. */
  note: string;
}

/** Bigger than a magnum: a jug or a carboy, so what the other app calls bottling was a racking. */
const VESSEL_OVER_ML = 1500;
export const looksRacked = (b: ImportBottles): boolean => b.sizeMl > VESSEL_OVER_ML;

/** Every bottling's sizes, in time order, with the entry they belong to. */
export function bottlingsOf(entries: ImportEntry[]): { entry: ImportEntry; bottles: ImportBottles }[] {
  return entries.flatMap((entry) => (entry.bottles ?? []).map((bottles) => ({ entry, bottles })));
}

/** The first bottling that filled bottles, rather than being a racking. */
export function firstBottled(entries: ImportEntry[], racked: Set<string>): ImportEntry | undefined {
  return entries.find((e) => e.bottles?.some((b) => !racked.has(b.key)));
}

/** How many of these bottles are left. */
export const bottlesLeft = (b: ImportBottles, left?: Map<string, number>): number => Math.min(b.count, Math.max(0, left?.get(b.key) ?? b.count));

/** Where the bottles that are gone went, as far as anyone said. */
export interface BottlesWent {
  drank: number;
  gifted: number;
  competition: number;
}

/** Where the bottles that aren't left went, never adding up to more than are gone. The rest are unsaid. */
export function bottlesWent(b: ImportBottles, left?: Map<string, number>, went?: Map<string, BottlesWent>): BottlesWent & { gone: number; unsaid: number } {
  const gone = b.count - bottlesLeft(b, left);
  let unsaid = gone;
  const take = (n = 0) => {
    const taken = Math.min(unsaid, Math.max(0, n));
    unsaid -= taken;
    return taken;
  };
  const said = went?.get(b.key);
  const [drank, gifted, competition] = [take(said?.drank), take(said?.gifted), take(said?.competition)];
  return { gone, drank, gifted, competition, unsaid };
}

/** The bottles filled in the entries kept, and how many of them are left. Rackings aren't bottles. */
export function bottleTotals(plan: ImportPlan, picks: Pick<ImportPicks, 'entryKeys' | 'racked' | 'left'>): { filled: number; left: number } {
  const bottles = bottlingsOf(plan.entries.filter((e) => picks.entryKeys.has(e.key))).filter(({ bottles: b }) => !picks.racked.has(b.key));
  return { filled: bottles.reduce((sum, { bottles: b }) => sum + b.count, 0), left: bottles.reduce((sum, { bottles: b }) => sum + bottlesLeft(b, picks.left), 0) };
}

/** The stage the entries say it's in, and why in a few words. */
export function stageFor(entries: ImportEntry[], racked: Set<string>, done = false): { status: BatchStatus; statusReason: string } {
  if (firstBottled(entries, racked)) return { status: 'bottled', statusReason: 'the file has bottling' };
  if (entries.some((e) => e.final)) return { status: 'aging', statusReason: 'the file has a final reading but no bottling' };
  if (done) return { status: 'aging', statusReason: 'fermentation is marked as finished' };
  return { status: 'primary', statusReason: 'the file has no final reading or bottling' };
}

/** A line for the batch's ingredient list: the additions of one ingredient, in one unit and stage, added up. */
export interface ImportLine {
  key: string;
  name: string;
  quantity: string;
  unit: string;
  stage: IngredientStage;
  /** The ingredient entries it adds up. */
  entryKeys: string[];
  /** When they went in, oldest first. */
  dates: string[];
}

/** What a reader made of a file. */
export interface ImportPlan {
  /** The app it came from, such as "MeadCorner". */
  source: string;
  fileName: string;
  name: string;
  beverageType: BeverageType;
  style: string;
  icon: string;
  color: string;
  /** The stage it looks to be in, from the entries. */
  status: BatchStatus;
  /** Why that stage, in a few words. */
  statusReason: string;
  /** yyyy-mm-dd: the day of the first row. */
  startDate: string;
  /** Local dates of the first and last rows. */
  firstDate: string;
  lastDate: string;
  /** Rows read, and rows that couldn't be used. */
  rows: number;
  skipped: number;
  /** Smart hydrometer readings left out, to keep the first and the last of each day. */
  thinned: number;
  entries: ImportEntry[];
  lines: ImportLine[];
  /** The bottlings (ImportBottles keys) that look like rackings: see looksRacked. */
  racked: string[];
  /** How it was split into several vessels, if it looks like it. */
  split: ImportSplit | null;
  /** Tells a file's batches apart. */
  id: string;
  /** The other app has its fermentation down as finished. */
  done: boolean;
  /** Null when the file doesn't say. */
  volumeL: number | null;
  volumeUnit: VolumeUnit | null;
  /** For the batch's notes. */
  notes: string;
  /** Reminders still to do. Local yyyy-mm-ddThh:mm. */
  reminders: { dueAt: string; text: string }[];
}

/** What the person chose in the preview. */
export interface ImportChoices {
  name: string;
  beverageType: BeverageType;
  style: string;
  icon: string;
  extraIcons: string[];
  color: string;
  status: BatchStatus;
  volumeL: number | null;
  volumeUnit: VolumeUnit;
  /** The entries to bring in. */
  entryKeys: Set<string>;
  /** The ingredient lines kept, with any stage changed. */
  lines: ImportLine[];
  /** The bottlings to log as Racked, off the Cellar. */
  racked: Set<string>;
  /** How many are left of a bottling's bottles, by its key. One that isn't here has them all. */
  left?: Map<string, number>;
  /** Where those that aren't left went, by the bottling's key. */
  went?: Map<string, BottlesWent>;
  /** False when the bottles are all gone: they go in the Cellar as empty, so they still count as filled. */
  toCellar?: boolean;
  /** Whether it's split, and how. */
  split?: SplitPicks;
}

/** The choices as they are in the preview's fields. */
export interface ImportPicks extends Pick<ImportChoices, 'name' | 'beverageType' | 'style' | 'icon' | 'extraIcons' | 'color' | 'volumeUnit' | 'entryKeys' | 'lines' | 'racked'> {
  left: Map<string, number>;
  went: Map<string, BottlesWent>;
  split: SplitPicks;
  /** The stage picked by hand. Null follows the bottlings. */
  status: BatchStatus | null;
  /** As typed. */
  volume: string;
}

/** Everything in the file, as it's suggested. A split is on when the notes name its vessels, unless splitting is turned off. */
export function startPicks(plan: ImportPlan, volumeUnit: VolumeUnit, splitting = true): ImportPicks {
  const unit = plan.volumeUnit ?? volumeUnit;
  return {
    name: plan.name,
    beverageType: plan.beverageType,
    style: plan.style,
    icon: plan.icon,
    extraIcons: [],
    color: plan.color,
    status: null,
    volume: volumeToInput(plan.volumeL, unit),
    volumeUnit: unit,
    entryKeys: new Set(plan.entries.map((e) => e.key)),
    lines: plan.lines,
    racked: new Set(plan.racked),
    left: new Map(),
    went: new Map(),
    split: { on: splitting && !!plan.split?.named, names: new Map(), moved: new Map() },
  };
}

/** What's wrong with the picks, or null. */
export function picksError(picks: ImportPicks): string | null {
  if (!picks.name.trim()) return 'Give the batch a name.';
  const volumeL = volumeFromInput(picks.volume, picks.volumeUnit);
  if (picks.split.on && [...picks.split.names.values()].some((n) => !n.trim())) return 'Give each part a name.';
  if (picks.volume.trim() && (volumeL == null || volumeL <= 0)) return 'Volume should be a number, such as 1 or 5.';
  return null;
}

export function choicesFrom(plan: ImportPlan, picks: ImportPicks): ImportChoices {
  return { ...picks, status: picks.status ?? stageFor(plan.entries, picks.racked, plan.done).status, volumeL: volumeFromInput(picks.volume, picks.volumeUnit) };
}

/** Whether a batch is one you have: the same name, started within a day (another zone, or an entry just before the start). */
export function alreadyHave(existing: Batch[], name: string, startDate: string): boolean {
  return existing.some((b) => !b.deletedAt && b.name.trim().toLowerCase() === name.trim().toLowerCase() && Math.abs(Date.parse(b.startDate) - Date.parse(startDate)) <= 24 * 60 * 60 * 1000);
}

export interface ImportRecords {
  batch: Batch;
  events: BatchEvent[];
  cellar: CellarEntry[];
  /** The bottles that were gone already, with no date. */
  pours: Pour[];
  reminders: Reminder[];
  /** The timeline entries each file entry became: two for a bottling that was partly a racking. */
  byKey: Map<string, BatchEvent[]>;
}

/** A name compared loosely: lowercase, single spaces, and a plural last word made singular ("Blueberries" and "blueberry"). */
export function looseName(name: string): string {
  const words = name.trim().toLowerCase().replace(/\s+/g, ' ').split(' ');
  const last = words.pop() ?? '';
  const single = /ies$/.test(last) && last.length > 4 ? last.slice(0, -3) + 'y' : /(ches|shes|xes|sses|oes)$/.test(last) ? last.slice(0, -2) : /[^s]s$/.test(last) && last.length > 3 ? last.slice(0, -1) : last;
  return [...words, single].join(' ');
}

/** The ingredient in your list with this name: the same name first, then loosely (plurals, case). */
export function matchIngredient(name: string, library: LibraryIngredient[]): LibraryIngredient | undefined {
  const live = library.filter((i) => !i.deletedAt);
  const exact = name.trim().toLowerCase();
  const loose = looseName(name);
  return live.find((i) => i.name.trim().toLowerCase() === exact) ?? live.find((i) => looseName(i.name) === loose);
}

/** "6.75" from 3.75 + 1.5 + 1.5, without float noise. */
export function addQuantities(quantities: string[]): string {
  const total = quantities.reduce((sum, q) => sum + (Number(q) || 0), 0);
  return String(Math.round(total * 1000) / 1000);
}

/** The ingredient entries' lines: one per ingredient, unit and stage, in the order they first went in. */
export function linesFor(entries: ImportEntry[], stageOf: (entry: ImportEntry) => IngredientStage): ImportLine[] {
  const lines: ImportLine[] = [];
  for (const e of entries) {
    if (e.kind !== 'ingredient' || !e.ingredient) continue;
    const stage = stageOf(e);
    const same = lines.find((l) => looseName(l.name) === looseName(e.ingredient!.name) && l.unit === e.ingredient!.unit && l.stage === stage);
    if (same) {
      same.quantity = addQuantities([same.quantity, e.ingredient.quantity]);
      same.entryKeys.push(e.key);
      same.dates.push(e.date);
    } else lines.push({ key: `line-${lines.length + 1}`, name: e.ingredient.name, quantity: e.ingredient.quantity, unit: e.ingredient.unit, stage, entryKeys: [e.key], dates: [e.date] });
  }
  return lines;
}

const amountText = (quantity: string, unit: string) => [quantity, unit].filter(Boolean).join(' ');

/** "4 × 750 mL, 2 × 500 mL", as the Bottled entry's note. */
export function bottlesNote(bottles: ImportBottles[]): string {
  return bottles.map((b) => `${b.count} × ${fmtBottle(b.sizeMl)}`).join(', ');
}

/** The sizes on the first line, then what was noted about them. */
function filledNote(sizes: string, bottles: ImportBottles[]): string {
  return [sizes, ...new Set(bottles.map((b) => b.note).filter(Boolean))].join('\n');
}

/**
 * The batch, its timeline and its cellar bottles, as chosen. Ingredient entries aren't taken off
 * your stock (notFromStock): it's an old batch. Bottles get the ABV the readings give.
 * A part of a split batch takes `from`: the batch, its history, and its share of the ingredients.
 */
export function buildImport(plan: ImportPlan, choices: ImportChoices, library: LibraryIngredient[], nowIso: string, newId: () => string, from?: Pick<ImportRecords, 'batch' | 'events'> & { lines: IngredientLine[]; at: string }): ImportRecords {
  const base = Date.parse(nowIso);
  let tick = 0;
  // Each record a millisecond apart, so entries at the same minute keep the file's order.
  const stamp = (): Base => {
    const at = new Date(base + tick++).toISOString();
    return { id: newId(), createdAt: at, updatedAt: at, deletedAt: null };
  };
  const batchId = newId();
  const kept = plan.entries.filter((e) => choices.entryKeys.has(e.key));

  const lines: IngredientLine[] = choices.lines.map((l) => {
    const item = matchIngredient(l.name, library);
    return {
      id: newId(),
      name: l.name,
      amount: amountText(l.quantity, l.unit),
      quantity: l.quantity,
      unit: l.unit,
      stage: l.stage,
      ...(item ? { ingredientId: item.id } : {}),
      ...(item?.cost ? { cost: item.cost } : {}),
    };
  });
  const lineOf = new Map<string, string>();
  choices.lines.forEach((l, i) => l.entryKeys.forEach((k) => lineOf.set(k, lines[i].id)));

  const og = kept.find((e) => e.og);
  const createdAt = new Date(base).toISOString();
  const batch: Batch = {
    id: batchId,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    name: choices.name.trim() || plan.name,
    recipeId: null,
    beverageType: choices.beverageType,
    style: choices.style.trim(),
    status: choices.status,
    startDate: plan.startDate,
    volumeL: choices.volumeL,
    volumeUnit: choices.volumeUnit,
    og: og?.value ?? from?.batch.og ?? null,
    ingredients: [...(from?.lines ?? []), ...lines],
    icon: choices.icon,
    extraIcons: choices.extraIcons,
    color: choices.color,
    rating: null,
    notes: plan.notes,
    ...(from ? { parentId: from.batch.id, splitAt: from.at } : {}),
    ...(choices.status === 'archived' ? { statusBeforeArchive: firstBottled(kept, choices.racked) ? ('bottled' as const) : ('primary' as const) } : {}),
  };

  const events: BatchEvent[] = [];
  const bottlings: { event: BatchEvent; bottles: ImportBottles[] }[] = [];
  const byKey = new Map<string, BatchEvent[]>();
  for (const e of kept) {
    const start = events.length;
    const common = { ...stamp(), batchId, date: e.date, note: e.note, value: e.value };
    if (e.kind === 'gravity') events.push({ ...common, type: 'gravity', ...(e.og ? { og: true } : {}), ...(e.final ? { final: true } : {}) });
    else if (e.kind === 'feeding') events.push({ ...common, type: 'feeding' });
    else if (e.kind === 'temperature') events.push({ ...common, type: 'temperature', tempUnit: e.tempUnit });
    else if (e.kind === 'ph') events.push({ ...common, type: 'ph' });
    else if (e.kind === 'tasting') events.push({ ...common, type: 'tasting', rating: e.rating ?? null, ...(e.taster ? { taster: e.taster } : {}) });
    else if (e.kind === 'note') events.push({ ...common, type: 'note', ...(e.photoMissing ? { photoMissing: true } : {}) });
    else if (e.kind === 'ingredient' && e.ingredient) {
      const item = matchIngredient(e.ingredient.name, library);
      const lineId = lineOf.get(e.key);
      events.push({
        ...common,
        type: 'ingredient',
        ingredient: e.ingredient.name,
        amount: amountText(e.ingredient.quantity, e.ingredient.unit),
        quantity: e.ingredient.quantity,
        unit: e.ingredient.unit,
        notFromStock: true,
        ...(item ? { ingredientId: item.id } : {}),
        ...(lineId ? { ingredientLineId: lineId } : {}),
      });
    } else if (e.kind === 'bottled') {
      const vessels = (e.bottles ?? []).filter((b) => choices.racked.has(b.key));
      const bottles = (e.bottles ?? []).filter((b) => !choices.racked.has(b.key));
      if (vessels.length) events.push({ ...common, type: 'rack', note: filledNote(`Into ${vessels.map((b) => `${b.count} × ${b.size}`).join(', ')}`, vessels) });
      if (bottles.length) {
        const event: BatchEvent = { ...common, ...(vessels.length ? stamp() : {}), type: 'status', toStatus: 'bottled', fromStatus: bottlings.length ? 'bottled' : 'primary', auto: false, note: filledNote(bottlesNote(bottles), bottles) };
        events.push(event);
        bottlings.push({ event, bottles });
      }
    }
    byKey.set(e.key, events.slice(start));
  }

  const abv = batchAbv(batch, [...(from?.events ?? []), ...events]);
  const cellar: CellarEntry[] = [];
  const pours: Pour[] = [];
  for (const { event, bottles } of bottlings) {
    const ids: string[] = [];
    for (const b of bottles) {
      const left = choices.toCellar === false ? new Map([[b.key, 0]]) : choices.left;
      const entry: CellarEntry = {
        ...stamp(),
        batchId,
        name: batch.name,
        style: batch.style,
        bottleSizeMl: Math.round(b.sizeMl),
        count: bottlesLeft(b, left),
        bottledDate: event.date.slice(0, 10),
        bestAfter: null,
        location: '',
        abv: abv != null ? Number(abv.toFixed(1)) : null,
        ...(b.carbonation ? { carbonation: b.carbonation } : {}),
        icon: batch.icon,
        extraIcons: batch.extraIcons ?? [],
        color: batch.color,
        rating: null,
        notes: b.note,
      };
      cellar.push(entry);
      ids.push(entry.id);
      const went = bottlesWent(b, left, choices.went);
      const gone = (type: PourType, count: number) => {
        if (count) pours.push({ ...stamp(), cellarEntryId: entry.id, date: '', count, type, note: '', rating: null });
      };
      gone('drank', went.drank);
      // One each, as they may have gone to different people.
      for (let i = 0; i < went.gifted; i++) gone('gifted', 1);
      gone('competition', went.competition);
      gone('unsaid', went.unsaid);
    }
    event.cellarEntryIds = ids;
  }
  const reminders: Reminder[] = plan.reminders.map((r) => ({ ...stamp(), batchId, kind: 'other', text: r.text, dueAt: r.dueAt, repeat: 'none', note: '', doneAt: null }));
  return { batch, events, cellar, pours, reminders, byKey };
}
