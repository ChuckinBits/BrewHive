// Reading a whole MeadCorner account: the one JSON file its account export makes, with every batch, volumes
// included. Each batch becomes the same journal rows its CSV has, so both are read the same way (see
// meadcorner.ts). Times are UTC in this file, and shown in this device's zone.
//
// Left out: the profile, likes and comments, hydrometer readings not on any batch, bottle tags with no review,
// and photos, which are links to MeadCorner's own storage.

import type { TempUnit, VolumeUnit } from '../db/types.ts';
import { gallonsToLiters } from './calc.ts';
import { looseName, matchIngredient, type ImportLine, type ImportPlan } from './importing.ts';
import { planFromRows, unitFor, type JournalRow } from './meadcorner.ts';
import type { LibraryIngredient } from '../db/types.ts';

/** The export's schemaVersion this reads. MeadCorner raises it when a field changes its name or meaning. */
const SCHEMA_VERSION = 1;

/** One of the person's own ingredients in MeadCorner. */
export interface AccountIngredient {
  name: string;
  /** A BrewHive category id. */
  category: string;
  defaultUnit: string;
  notes: string;
}

export interface AccountPlan {
  fileName: string;
  /** Every batch, latest first. */
  batches: ImportPlan[];
  ingredients: AccountIngredient[];
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** Whether a file is JSON rather than a CSV, by how it starts. */
export const looksLikeJson = (file: string): boolean => /^\uFEFF?\s*[{[]/.test(file);

export function readMeadCornerAccount(file: string, fileName: string, tempUnit: TempUnit = 'C'): AccountPlan {
  let data: unknown;
  try {
    data = JSON.parse(file.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error("This file couldn't be read. It may not have finished downloading: export it from MeadCorner again.");
  }
  if (isObject(data) && data.app === 'brewhive') throw new Error('This is a BrewHive backup. Restore it under More.');
  if (!isObject(data) || typeof data.schemaVersion !== 'number' || !Array.isArray(data.batches)) throw new Error("This file isn't a MeadCorner account export. Export your account from MeadCorner and choose that file.");
  if (data.schemaVersion > SCHEMA_VERSION) throw new Error("MeadCorner has changed its account export, and BrewHive can't read this version yet. You can still import batches one at a time, from their CSV files.");
  const found = list(data.batches);
  if (found.length === 0) throw new Error('This account has no batches to import.');
  const reviews = list(data.tags).filter((t) => text(t.reviewText));
  const batches = found
    .map((b, i) => batchPlan(b, reviews.filter((t) => t.assignedBatchId === b.id), fileName, i, tempUnit))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  return { fileName, batches, ingredients: ownIngredients(list(data.customIngredients), found) };
}

function batchPlan(b: Json, reviews: Json[], fileName: string, index: number, tempUnit: TempUnit): ImportPlan {
  const rows: JournalRow[] = [];
  const add = (type: string, items: unknown, row: (x: Json) => JournalRow, when = 'date') => {
    for (const x of list(items)) rows.push({ type, utc_time: text(x[when]) || text(x.createdAt), ...row(x) });
  };
  // In the order MeadCorner's CSV puts entries of the same moment.
  add('gravity', b.gravityReadings, (x) => ({ gravity: text(x.specificGravity), final_reading: x.isFinal === true ? 'yes' : '', notes: text(x.notes) }));
  add('temperature', b.temperatureReadings, (x) => ({ temperature: text(x.temperature), temperature_unit: text(x.unit), notes: text(x.notes) }));
  add('ph', b.phReadings, (x) => ({ ph: text(x.ph), notes: text(x.notes) }));
  add('step_feed', b.stepFeeds, (x) => ({ gravity_before: text(x.gravityBefore), gravity_after: text(x.gravityAfter), volume_change: text(x.volumeChange), volume_change_unit: text(x.volumeChangeUnit), ingredient: text(x.ingredientsNote), notes: text(x.notes) }));
  add('addition', b.additions, (x) => ({ ingredient: text(x.ingredient), amount: text(x.amount), amount_unit: text(x.unit), notes: text(x.note) }));
  add('tasting', b.tastingNotes, (x) => ({ rating: text(x.rating), notes: text(x.notes) }));
  // What someone given a bottle wrote, by scanning its tag.
  add('tasting', reviews, (x) => ({ taster: text(x.recipientName), notes: text(x.reviewText) }), 'reviewCreatedAt');
  add('note', b.notes, (x) => ({ title: text(x.title), notes: text(x.content) }));
  add('bottling', b.bottlings, (x) => ({ bottle_count: text(x.bottleCount), bottle_size: text(x.bottleSize), bottle_size_unit: text(x.bottleSizeUnit), carbonation: text(x.carbonation), notes: text(x.notes) }));
  add('photo', b.photos, (x) => ({ notes: text(x.caption) }));
  rows.sort((x, y) => (Date.parse(x.utc_time) || 0) - (Date.parse(y.utc_time) || 0));
  for (const device of list(b.hydrometerAttachments)) {
    add('hydrometer', device.readings, (x) => ({ gravity: text(x.specificGravity), temperature: text(x.temperatureC), temperature_unit: 'C', device: text(device.hydrometerName) || 'the hydrometer' }), 'recordedAt');
  }

  const planned = list(b.ingredients).filter((x) => text(x.ingredient));
  const gallons = typeof b.gallons === 'number' && b.gallons > 0 ? b.gallons : null;
  const volumeUnit: VolumeUnit = /^(l|ml|liters?|litres?)$/i.test(text(b.preferredVolumeUnit)) ? 'L' : 'gal';
  const plan = planFromRows(
    rows,
    {
      fileName,
      name: text(b.name) || 'Imported batch',
      startedAt: text(b.startDate) || text(b.createdAt),
      done: b.fermentationCompleted === true,
      volumeL: gallons == null ? null : gallonsToLiters(gallons),
      volumeUnit,
      notes: [text(b.description), text(b.recipeInstructions), plannedNote(planned)].filter(Boolean).join('\n\n'),
      reminders: list(b.reminders)
        .filter((r) => r.isComplete !== true && text(r.message))
        .map((r) => ({ at: text(r.remindDate), text: text(r.message) })),
    },
    tempUnit,
  );
  return { ...plan, id: `batch-${index}`, lines: [...plan.lines, ...plannedLines(planned, plan.lines)] };
}

/** "Planned: ..." for the batch's notes: what the recipe called for, which can differ from what went in. */
function plannedNote(planned: Json[]): string {
  if (planned.length === 0) return '';
  const lines = planned.map((x) => [`${text(x.ingredient)}, ${[text(x.amount), unitFor(text(x.unit))].filter(Boolean).join(' ')}`, text(x.notes)].filter(Boolean).join('\n'));
  return ['Planned in MeadCorner:', ...lines].join('\n');
}

/** The recipe's ingredients that never went in: on the list, not ticked off. */
function plannedLines(planned: Json[], added: ImportLine[]): ImportLine[] {
  const have = new Set(added.map((l) => looseName(l.name)));
  return planned
    .filter((x) => !have.has(looseName(text(x.ingredient))))
    .map((x, i) => ({ key: `planned-${i + 1}`, name: text(x.ingredient), quantity: text(x.amount), unit: unitFor(text(x.unit)), stage: 'primary' as const, entryKeys: [], dates: [] }));
}

const CATEGORIES: Record<string, string> = { honey: 'honey', fruit: 'fruit', spice: 'spice', yeast: 'yeast', nutrient: 'nutrient' };

/** MeadCorner puts acids, stabilizers and tannin under Other. */
function categoryFor(category: string, name: string): string {
  const known = CATEGORIES[looseName(category)];
  if (known) return known;
  if (/tannin/i.test(name)) return 'oak';
  if (/\bacid\b|carbonate|sulfite|sorbate|enzyme|campden/i.test(name)) return 'additive';
  return 'other';
}

/** The person's own ingredients, each measured in the unit they used most. */
function ownIngredients(custom: Json[], batches: Json[]): AccountIngredient[] {
  const used = batches.flatMap((b) => list(b.additions));
  const seen = new Set<string>();
  return custom.flatMap((c) => {
    const name = text(c.name);
    if (!name || seen.has(looseName(name))) return [];
    seen.add(looseName(name));
    const units = used.filter((a) => a.ingredientId === c.id).map((a) => unitFor(text(a.unit)));
    const count = (u: string) => units.filter((x) => x === u).length;
    const defaultUnit = units.reduce((best, u) => (count(u) > count(best) ? u : best), units[0] ?? '');
    return [{ name, category: categoryFor(text(c.category), name), defaultUnit, notes: text(c.description) }];
  });
}

/** The ones not in your ingredients yet. */
export function newIngredients(own: AccountIngredient[], library: LibraryIngredient[]): AccountIngredient[] {
  return own.filter((i) => !matchIngredient(i.name, library));
}
