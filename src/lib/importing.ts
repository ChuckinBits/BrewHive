// Importing a batch from another brewing app: what a reader (such as meadcorner.ts) makes of a
// file, and the records it becomes once the person has chosen what to keep.

import type { Base, Batch, BatchEvent, BatchStatus, BeverageType, CarbLevel, CellarEntry, IngredientLine, IngredientStage, LibraryIngredient, TempUnit, VolumeUnit } from '../db/types.ts';
import { batchAbv } from './batch.ts';
import { fmtBottle } from './format.ts';

/** One timeline entry found in the file. */
export interface ImportEntry {
  /** Stable within the file, for ticking entries on and off. */
  key: string;
  /** Local yyyy-mm-ddThh:mm. */
  date: string;
  kind: 'gravity' | 'ingredient' | 'tasting' | 'note' | 'temperature' | 'ph' | 'bottled';
  /** SG for gravity, °C for temperature, pH for ph. */
  value: number | null;
  note: string;
  /** The batch's original gravity: the first reading in the file. */
  og?: boolean;
  /** The reading the other app marked final. */
  final?: boolean;
  /** For tastings: 0 to 10. */
  rating?: number | null;
  tempUnit?: TempUnit;
  ingredient?: { name: string; quantity: string; unit: string };
  /** For bottling: the bottles filled, one per size. */
  bottles?: ImportBottles[];
  /** The other app had a photo here that isn't brought over. */
  photoMissing?: boolean;
}

export interface ImportBottles {
  count: number;
  sizeMl: number;
  carbonation: CarbLevel | null;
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
  entries: ImportEntry[];
  lines: ImportLine[];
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
}

export interface ImportRecords {
  batch: Batch;
  events: BatchEvent[];
  cellar: CellarEntry[];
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

/**
 * The batch, its timeline and its cellar bottles, as chosen. Ingredient entries aren't taken off
 * your stock (notFromStock): it's an old batch. Bottles get the ABV the readings give.
 */
export function buildImport(plan: ImportPlan, choices: ImportChoices, library: LibraryIngredient[], nowIso: string, newId: () => string): ImportRecords {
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
    og: og?.value ?? null,
    ingredients: lines,
    icon: choices.icon,
    extraIcons: choices.extraIcons,
    color: choices.color,
    rating: null,
    notes: '',
    ...(choices.status === 'archived' ? { statusBeforeArchive: kept.some((e) => e.kind === 'bottled') ? ('bottled' as const) : ('primary' as const) } : {}),
  };

  const events: BatchEvent[] = [];
  const bottlings: { event: BatchEvent; bottles: ImportBottles[] }[] = [];
  for (const e of kept) {
    const common = { ...stamp(), batchId, date: e.date, note: e.note, value: e.value };
    if (e.kind === 'gravity') events.push({ ...common, type: 'gravity', ...(e.og ? { og: true } : {}), ...(e.final ? { final: true } : {}) });
    else if (e.kind === 'temperature') events.push({ ...common, type: 'temperature', tempUnit: e.tempUnit });
    else if (e.kind === 'ph') events.push({ ...common, type: 'ph' });
    else if (e.kind === 'tasting') events.push({ ...common, type: 'tasting', rating: e.rating ?? null });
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
      const event: BatchEvent = { ...common, type: 'status', toStatus: 'bottled', fromStatus: 'primary', auto: false, note: bottlesNote(e.bottles ?? []) + (e.note ? `\n${e.note}` : '') };
      events.push(event);
      bottlings.push({ event, bottles: e.bottles ?? [] });
    }
  }

  const abv = batchAbv(batch, events);
  const cellar: CellarEntry[] = [];
  for (const { event, bottles } of bottlings) {
    const ids: string[] = [];
    for (const b of bottles) {
      const entry: CellarEntry = {
        ...stamp(),
        batchId,
        name: batch.name,
        style: batch.style,
        bottleSizeMl: Math.round(b.sizeMl),
        count: b.count,
        bottledDate: event.date.slice(0, 10),
        bestAfter: null,
        location: '',
        abv: abv != null ? Number(abv.toFixed(1)) : null,
        ...(b.carbonation ? { carbonation: b.carbonation } : {}),
        icon: batch.icon,
        extraIcons: batch.extraIcons ?? [],
        color: batch.color,
        rating: null,
        notes: '',
      };
      cellar.push(entry);
      ids.push(entry.id);
    }
    event.cellarEntryIds = ids;
  }
  return { batch, events, cellar };
}
