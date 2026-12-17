// Reading a batch journal exported from MeadCorner as CSV: one batch per file, one row per entry.
// Columns: local_time, utc_time, type, gravity, final_reading, temperature, temperature_unit, ph,
// gravity_before, gravity_after, volume_change, volume_change_unit, ingredient, amount, amount_unit,
// rating, bottle_count, bottle_size, bottle_size_unit, carbonation, device, battery, title, notes, url.
// Photos (url) are links to MeadCorner's own storage: they're never fetched or kept.

import { MEAD_STYLES, type BeverageType, type BatchStatus, type CarbLevel, type IngredientStage } from '../db/types.ts';
import { FLAVORS } from '../icons/flavors.ts';
import { DEFAULT_FLAVOR, getFlavor } from '../icons/flavorColors.ts';
import { fToC } from './calc.ts';
import { csvRecords } from './csv.ts';
import { linesFor, looseName, type ImportBottles, type ImportEntry, type ImportPlan } from './importing.ts';
import { meadStyleFor } from './suggest.ts';
import { toLocalMinute } from './format.ts';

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
  const flavors = FLAVORS.filter((f) => f.id !== DEFAULT_FLAVOR);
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
  count: '', each: '', ea: '', pcs: '', piece: '', pieces: '',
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
const noteOf = (r: Record<string, string>) => [r.title?.trim(), r.notes?.trim()].filter(Boolean).join('\n');
const isGravity = (n: number | null): n is number => n != null && n >= 0.98 && n <= 1.2;

/**
 * What a MeadCorner journal becomes: entries in file order, and the ingredient lines they add up to.
 * The first gravity reading is the OG. Bottling rows at the same moment are one bottling. Hydrometer
 * readings (rows with a device) are kept to the last one each day. Rows that can't be used are counted.
 */
export function readMeadCorner(text: string, fileName: string): ImportPlan {
  const { header, records } = csvRecords(text);
  if (!isMeadCorner(header)) throw new Error("This file isn't a MeadCorner journal. Export the batch's journal from MeadCorner as CSV and choose that file.");
  const entries: ImportEntry[] = [];
  let skipped = 0;
  let ogFound = false;
  const deviceDays = new Map<string, number>();
  const bottlingAt = new Map<string, ImportEntry>();

  records.forEach((r, i) => {
    const date = localDate(r);
    const type = (r.type ?? '').trim().toLowerCase();
    if (!date) return skipped++;
    const key = `row-${i + 2}`;
    const note = noteOf(r);
    if (type === 'gravity' || (type === '' && r.gravity?.trim())) {
      const value = num(r.gravity);
      if (!isGravity(value)) return skipped++;
      const device = r.device?.trim();
      if (device) {
        // A hydrometer logs often: keep the day's last reading.
        const dayKey = `${device}|${date.slice(0, 10)}`;
        const at = deviceDays.get(dayKey);
        const entry: ImportEntry = { key, date, kind: 'gravity', value, note: note || `From ${device}` };
        if (at != null) entries[at] = entry;
        else {
          deviceDays.set(dayKey, entries.length);
          entries.push(entry);
        }
        return;
      }
      const og = !ogFound;
      ogFound = true;
      const final = /^(yes|true|1|y)$/i.test(r.final_reading?.trim() ?? '');
      entries.push({ key, date, kind: 'gravity', value, note, ...(og ? { og: true } : {}), ...(final && !og ? { final: true } : {}) });
    } else if (type === 'addition') {
      const name = r.ingredient?.trim();
      if (!name) return skipped++;
      entries.push({ key, date, kind: 'ingredient', value: null, note, ingredient: { name, quantity: (r.amount ?? '').trim(), unit: unitFor(r.amount_unit ?? '') } });
    } else if (type === 'tasting') {
      const rating = num(r.rating);
      entries.push({ key, date, kind: 'tasting', value: null, note, rating: rating == null ? null : Math.max(0, Math.min(10, Math.round(rating * 2))) });
    } else if (type === 'bottling') {
      const count = num(r.bottle_count);
      const ml = bottleMl(r.bottle_size ?? '', r.bottle_size_unit ?? '');
      if (count == null || count < 1 || ml == null) return skipped++;
      const bottles: ImportBottles = { count: Math.round(count), sizeMl: ml, carbonation: carbFor(r.carbonation ?? '') };
      // Rows saved together are one bottling, in several sizes.
      const moment = (r.utc_time?.trim() || date).slice(0, 19);
      const open = bottlingAt.get(moment);
      if (open) {
        const same = open.bottles!.find((b) => Math.round(b.sizeMl) === Math.round(ml) && b.carbonation === bottles.carbonation);
        if (same) same.count += bottles.count;
        else open.bottles!.push(bottles);
        if (note && !open.note.includes(note)) open.note = [open.note, note].filter(Boolean).join('\n');
      } else {
        const entry: ImportEntry = { key, date, kind: 'bottled', value: null, note, bottles: [bottles] };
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

  if (entries.length === 0) throw new Error('No entries could be read from this file.');
  // The file is in time order, but sort anyway, keeping the file's order within a minute.
  const order = new Map(entries.map((e, i) => [e.key, i]));
  entries.sort((a, b) => a.date.localeCompare(b.date) || order.get(a.key)! - order.get(b.key)!);

  const finalEntry = [...entries].reverse().find((e) => e.final);
  for (const e of entries) if (e.final && e !== finalEntry) delete e.final;
  const bottled = entries.find((e) => e.kind === 'bottled');
  const stageOf = (e: ImportEntry): IngredientStage => {
    if (bottled && e.date.slice(0, 10) === bottled.date.slice(0, 10)) return 'bottling';
    if (finalEntry && e.date > finalEntry.date) return 'aging';
    return 'primary';
  };

  const name = nameFromFile(fileName);
  const beverageType = typeFor(name);
  const ingredientNames = entries.flatMap((e) => (e.ingredient ? [e.ingredient.name] : []));
  const icon = flavorFor([name]) ?? flavorFor(ingredientNames) ?? DEFAULT_FLAVOR;
  const namedStyle = MEAD_STYLES.find((s) => new RegExp(`\\b${s.name}\\b`, 'i').test(name))?.name;
  const style = beverageType === 'mead' ? (namedStyle ?? meadStyleFor(icon)) : '';
  const status: BatchStatus = bottled ? 'bottled' : finalEntry ? 'aging' : 'primary';
  const statusReason = bottled ? 'the file has bottling' : finalEntry ? 'the file has a final reading but no bottling' : 'the file has no final reading or bottling';

  return {
    source: 'MeadCorner',
    fileName,
    name,
    beverageType,
    style,
    icon,
    color: getFlavor(icon).color,
    status,
    statusReason,
    startDate: entries[0].date.slice(0, 10),
    firstDate: entries[0].date,
    lastDate: entries[entries.length - 1].date,
    rows: records.length,
    skipped,
    entries,
    lines: linesFor(entries, stageOf),
  };
}
