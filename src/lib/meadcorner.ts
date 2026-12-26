// Reading a batch journal exported from MeadCorner as CSV: one batch per file, one row per entry. Row types are
// gravity, temperature, ph, step_feed, addition, tasting, note, bottling and photo, then hydrometer for the
// readings of a smart one.
// Columns: local_time, utc_time, type, gravity, final_reading, temperature, temperature_unit, ph,
// gravity_before, gravity_after, volume_change, volume_change_unit, ingredient, amount, amount_unit,
// rating, bottle_count, bottle_size, bottle_size_unit, carbonation, device, battery, title, notes, url.
// Photos (url) are links to MeadCorner's own storage: they're never fetched or kept.

import { MEAD_STYLES, type BeverageType, type CarbLevel, type IngredientStage, type TempUnit, type VolumeUnit } from '../db/types.ts';
import { FLAVORS } from '../icons/flavors.ts';
import { DEFAULT_FLAVOR, getFlavor } from '../icons/flavorColors.ts';
import { fToC } from './calc.ts';
import { csvRecords } from './csv.ts';
import { bottlingsOf, firstBottled, linesFor, looksRacked, looseName, stageFor, type ImportBottles, type ImportEntry, type ImportPlan } from './importing.ts';
import { findSplit } from './importSplit.ts';
import { meadStyleFor } from './suggest.ts';
import { fmtTemp, toLocalMinute } from './format.ts';

/** Whether a CSV's header is a MeadCorner journal's. */
export function isMeadCorner(header: string[]): boolean {
  return ['local_time', 'type', 'gravity', 'ingredient', 'bottle_count'].every((h) => header.includes(h));
}

/** The batch's name from the file's: "Blueberry melomel journal 2026-12-17.csv" gives "Blueberry melomel". */
export function nameFromFile(fileName: string): string {
  const name = fileName
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s*\d{4}-\d{2}-\d{2}\s*$/, '')
    .replace(/\s*journal\s*$/i, '')
    .trim();
  return name || 'Imported batch';
}

/** The flavor icon a name or an ingredient suggests: "Blueberry melomel" or "Blueberries" give Blueberry. */
export function flavorFor(texts: string[]): string | null {
  // One without a style of its own (sugar, bubbles) says nothing of the flavor, and brown sugar is in many a batch.
  const flavors = FLAVORS.filter((f) => f.id !== DEFAULT_FLAVOR && f.style);
  for (const text of texts) {
    const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean).map((w) => looseName(w));
    const found = flavors.find((f) => words.includes(looseName(f.label)));
    if (found) return found.id;
  }
  return null;
}

/** The beverage a name suggests: cider or wine when it says so, otherwise mead. */
function typeFor(name: string): BeverageType {
  if (/\bcider\b/i.test(name)) return 'cider';
  if (/\bwine\b/i.test(name)) return 'wine';
  return 'mead';
}

/** Units as BrewHive offers them: "lbs" is lb, "ml" is mL. Unknown units stay as written. */
const UNIT_IDS: Record<string, string> = {
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  g: 'g', gram: 'g', grams: 'g', gr: 'g',
  kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  gal: 'gal', gallon: 'gal', gallons: 'gal',
  l: 'L', liter: 'L', liters: 'L', litre: 'L', litres: 'L',
  ml: 'mL', milliliter: 'mL', milliliters: 'mL', millilitre: 'mL', millilitres: 'mL',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  cup: 'cup', cups: 'cup',
  'fl oz': 'fl oz', floz: 'fl oz', 'fl. oz': 'fl oz', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz',
  packet: 'packet', packets: 'packet', pkt: 'packet', sachet: 'packet', sachets: 'packet',
  count: '', each: '', ea: '', pc: '', pcs: '', piece: '', pieces: '', other: '',
};
export function unitFor(unit: string): string {
  const u = unit.trim();
  const id = UNIT_IDS[u.toLowerCase()];
  return id ?? u;
}

/** Milliliters in one of a bottle size unit, or null if it isn't a volume. */
const BOTTLE_ML: Record<string, number> = { ml: 1, cl: 10, l: 1000, oz: 29.5735, 'fl oz': 29.5735, floz: 29.5735, gal: 3785.41, qt: 946.353, quart: 946.353, pint: 473.176, pt: 473.176 };
export function bottleMl(size: string, unit: string): number | null {
  const n = Number(size);
  const per = BOTTLE_ML[(unit.trim() || 'ml').toLowerCase()];
  return Number.isFinite(n) && n > 0 && per ? n * per : null;
}

/** Still, petillant or sparkling, from MeadCorner's carbonation. Still is no carbonation. */
export function carbFor(text: string): CarbLevel | null {
  const t = text.trim().toLowerCase();
  if (/p[eé]tillant|light|semi/.test(t)) return 'petillant';
  if (/sparkl|carbonat|fizz/.test(t)) return 'sparkling';
  return null;
}

/** "2025-10-13 15:43:00" as "2025-10-13T15:43"; the UTC time in this device's zone when there's no local one. */
function localDate(r: Record<string, string>): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(r.local_time?.trim() ?? '');
  if (m) return `${m[1]}T${m[2]}:${m[3]}`;
  const utc = r.utc_time?.trim();
  return utc && !Number.isNaN(Date.parse(utc)) ? toLocalMinute(utc) : null;
}

const num = (text: string | undefined): number | null => {
  const t = (text ?? '').trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const isGravity = (n: number | null): n is number => n != null && n >= 0.98 && n <= 1.2;

/** A row of the journal: the CSV's columns by name. */
export type JournalRow = Record<string, string>;
/** MeadCorner writes a ' before text that a spreadsheet would run as a formula. */
const plain = (text: string | undefined): string => (text ?? '').replace(/^'(?=[=+\-@\t\r])/, '').trim();

/** Ends the key of the reading before a step feeding. */
const BEFORE = '-before';

/** What's known besides the journal's rows. */
interface About {
  fileName: string;
  name: string;
  /** When it was started, in UTC. Missing: the day of the first row. With it, a batch can have no rows. */
  startedAt?: string;
  /** MeadCorner has its fermentation down as finished. */
  done?: boolean;
  volumeL?: number | null;
  volumeUnit?: VolumeUnit;
  notes?: string;
  /** Reminders still to do, in UTC. */
  reminders?: { at: string; text: string }[];
}

/**
 * What a MeadCorner journal becomes: entries in time order, and the ingredient lines they add up to.
 * The first gravity reading is the OG. Bottling rows at the same moment are one bottling, and those too
 * big for bottles start as rackings. Rows that can't be used are counted.
 */
export function readMeadCorner(text: string, fileName: string, tempUnit: TempUnit = 'C'): ImportPlan {
  const { header, records } = csvRecords(text);
  if (!isMeadCorner(header)) throw new Error("This file isn't a MeadCorner journal. Export the batch's journal from MeadCorner as CSV and choose that file.");
  return planFromRows(records, { fileName, name: nameFromFile(fileName) }, tempUnit);
}

export function planFromRows(records: JournalRow[], about: About, tempUnit: TempUnit): ImportPlan {
  const entries: ImportEntry[] = [];
  const device: DeviceReading[] = [];
  let skipped = 0;
  const bottlingAt = new Map<string, ImportEntry>();

  records.forEach((r, i) => {
    const date = localDate(r);
    const type = (r.type ?? '').trim().toLowerCase();
    if (!date) return skipped++;
    const key = `row-${i + 2}`;
    const note = [plain(r.title), plain(r.notes)].filter(Boolean).join('\n');
    if (type === 'hydrometer' || (type === 'gravity' && r.device?.trim())) {
      const value = num(r.gravity);
      if (!isGravity(value)) return skipped++;
      const t = num(r.temperature);
      const celsius = t == null ? null : /^f/i.test(r.temperature_unit?.trim() ?? '') ? fToC(t) : t;
      device.push({ key, date, value, celsius, name: plain(r.device) || 'the hydrometer' });
    } else if (type === 'gravity' || (type === '' && r.gravity?.trim())) {
      const value = num(r.gravity);
      if (!isGravity(value)) return skipped++;
      const final = /^(yes|true|1|y)$/i.test(r.final_reading?.trim() ?? '');
      entries.push({ key, date, kind: 'gravity', value, note, ...(final ? { final: true } : {}) });
    } else if (type === 'step_feed') {
      // The reading before the sugar, then the feeding with the one after, so the ABV counts both.
      const before = num(r.gravity_before);
      const after = num(r.gravity_after);
      const change = [r.volume_change?.trim(), unitFor(r.volume_change_unit ?? '')].filter(Boolean).join(' ');
      const what = [plain(r.ingredient), r.volume_change?.trim() ? `Volume up ${change}` : '', note].filter(Boolean).join('\n');
      if (!isGravity(before) && !isGravity(after) && !what) return skipped++;
      if (isGravity(before)) entries.push({ key: key + BEFORE, date, kind: 'gravity', value: before, note: 'Before step feeding' });
      entries.push({ key, date, kind: 'feeding', value: isGravity(after) ? after : null, note: what });
    } else if (type === 'addition') {
      const name = plain(r.ingredient);
      if (!name) return skipped++;
      entries.push({ key, date, kind: 'ingredient', value: null, note, ingredient: { name, quantity: (r.amount ?? '').trim(), unit: unitFor(r.amount_unit ?? '') } });
    } else if (type === 'tasting') {
      const rating = num(r.rating);
      entries.push({ key, date, kind: 'tasting', value: null, note, rating: rating == null ? null : Math.max(0, Math.min(10, Math.round(rating * 2))), ...(r.taster ? { taster: r.taster } : {}) });
    } else if (type === 'bottling') {
      const count = num(r.bottle_count);
      const ml = bottleMl(r.bottle_size ?? '', r.bottle_size_unit ?? '');
      if (count == null || count < 1 || ml == null) return skipped++;
      const size = `${r.bottle_size.trim()} ${unitFor(r.bottle_size_unit?.trim() || 'mL')}`;
      const bottles: ImportBottles = { key, count: Math.round(count), sizeMl: ml, size, carbonation: carbFor(r.carbonation ?? ''), note };
      // Rows saved together are one bottling, in several sizes.
      const moment = (r.utc_time?.trim() || date).slice(0, 19);
      const open = bottlingAt.get(moment);
      if (open) {
        const same = open.bottles!.find((b) => Math.round(b.sizeMl) === Math.round(ml) && b.carbonation === bottles.carbonation && b.note === note);
        if (same) same.count += bottles.count;
        else open.bottles!.push(bottles);
      } else {
        const entry: ImportEntry = { key, date, kind: 'bottled', value: null, note: '', bottles: [bottles] };
        bottlingAt.set(moment, entry);
        entries.push(entry);
      }
    } else if (type === 'temperature') {
      const t = num(r.temperature);
      if (t == null) return skipped++;
      const unit = /^f/i.test(r.temperature_unit?.trim() ?? '') ? 'F' : 'C';
      entries.push({ key, date, kind: 'temperature', value: unit === 'F' ? fToC(t) : t, tempUnit: unit, note });
    } else if (type === 'ph') {
      const ph = num(r.ph);
      if (ph == null) return skipped++;
      entries.push({ key, date, kind: 'ph', value: ph, note });
    } else if (type === 'photo') {
      entries.push({ key, date, kind: 'note', value: null, note: note || 'Photo', photoMissing: true });
    } else if (type === 'volume' || r.volume_change?.trim()) {
      const change = [r.volume_change?.trim(), r.volume_change_unit?.trim()].filter(Boolean).join(' ');
      entries.push({ key, date, kind: 'note', value: null, note: [change && `Volume change: ${change}`, note].filter(Boolean).join('\n') });
    } else if (note) {
      entries.push({ key, date, kind: 'note', value: null, note });
    } else skipped++;
  });

  const fromDevice = thinned(device, tempUnit);
  entries.push(...fromDevice);
  const started = localDate({ utc_time: about.startedAt ?? '' });
  if (entries.length === 0 && !started) throw new Error('No entries could be read from this file.');
  // Hydrometer rows come after the journal's, so put them all in time order, keeping the file's order within a minute.
  const order = new Map(entries.map((e, i) => [e.key, i]));
  entries.sort((a, b) => a.date.localeCompare(b.date) || order.get(a.key)! - order.get(b.key)!);

  const og = ogOf(entries, new Set(fromDevice.map((e) => e.key)));
  if (og) {
    og.og = true;
    delete og.final;
  }
  const finalEntry = [...entries].reverse().find((e) => e.final);
  for (const e of entries) if (e.final && e !== finalEntry) delete e.final;
  const racked = bottlingsOf(entries).flatMap(({ bottles }) => (looksRacked(bottles) ? [bottles.key] : []));
  const bottled = firstBottled(entries, new Set(racked));
  const stageOf = (e: ImportEntry): IngredientStage => {
    if (bottled && e.date.slice(0, 10) === bottled.date.slice(0, 10)) return 'bottling';
    if (finalEntry && e.date > finalEntry.date) return 'aging';
    return 'primary';
  };

  const { name } = about;
  const beverageType = typeFor(name);
  const ingredientNames = entries.flatMap((e) => (e.ingredient ? [e.ingredient.name] : []));
  const icon = flavorFor([name]) ?? flavorFor(ingredientNames) ?? DEFAULT_FLAVOR;
  const namedStyle = MEAD_STYLES.find((s) => new RegExp(`\\b${s.name}\\b`, 'i').test(name))?.name;
  const style = beverageType === 'mead' ? (namedStyle ?? meadStyleFor(icon)) : '';
  const firstDate = entries[0]?.date ?? started!;

  return {
    source: 'MeadCorner',
    fileName: about.fileName,
    name,
    beverageType,
    style,
    icon,
    color: getFlavor(icon).color,
    ...stageFor(entries, new Set(racked), about.done),
    startDate: (started ?? firstDate).slice(0, 10),
    firstDate,
    lastDate: entries[entries.length - 1]?.date ?? firstDate,
    rows: records.length,
    skipped,
    thinned: device.length - fromDevice.length,
    entries,
    lines: linesFor(entries, stageOf),
    racked,
    split: findSplit(entries, new Set(racked)),
    id: 'batch',
    done: about.done ?? false,
    volumeL: about.volumeL ?? null,
    volumeUnit: about.volumeUnit ?? null,
    notes: about.notes ?? '',
    reminders: (about.reminders ?? []).flatMap((r) => {
      const dueAt = localDate({ utc_time: r.at });
      return dueAt ? [{ dueAt, text: r.text }] : [];
    }),
  };
}

/** A reading a smart hydrometer sent. */
interface DeviceReading {
  key: string;
  date: string;
  value: number;
  celsius: number | null;
  name: string;
}

/** Hydrometers send a reading every few minutes: keep each one's first, then its last of each day. */
function thinned(readings: DeviceReading[], tempUnit: TempUnit): ImportEntry[] {
  const kept = new Map<string, DeviceReading>();
  const lastOf = new Map<string, DeviceReading>();
  for (const r of [...readings].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!kept.has(r.name)) kept.set(r.name, r);
    lastOf.set(`${r.name}|${r.date.slice(0, 10)}`, r);
  }
  return [...new Set([...kept.values(), ...lastOf.values()])].map((r) => ({
    key: r.key,
    date: r.date,
    kind: 'gravity' as const,
    value: r.value,
    note: [r.celsius == null ? '' : fmtTemp(r.celsius, tempUnit), `From ${r.name}`].filter(Boolean).join(' · '),
  }));
}

/**
 * The OG: the first gravity reading, unless a step feeding came before it. One typed in within a day of a
 * hydrometer's first reading wins, as hydrometers take a while to settle.
 */
function ogOf(entries: ImportEntry[], fromDevice: Set<string>): ImportEntry | undefined {
  const start = entries.findIndex((e) => e.kind === 'feeding');
  const readings = entries.slice(0, start < 0 ? undefined : start).filter((e) => e.kind === 'gravity' && !e.key.endsWith(BEFORE));
  const first = readings[0];
  if (!first || !fromDevice.has(first.key)) return first;
  const dayLater = Date.parse(first.date) + 24 * 60 * 60 * 1000;
  return readings.find((e) => !fromDevice.has(e.key) && Date.parse(e.date) <= dayLater) ?? first;
}
