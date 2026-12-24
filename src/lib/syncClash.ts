// Something changed on two devices, in words, and using the other one after all.

import type { StoreName } from '../db/idb.ts';
import type { Settings } from '../db/types.ts';
import { fmtDateShort, fmtSG, fmtVolume, plural } from './format.ts';
import { canonical } from './restorePlan.ts';
import type { Clash, SyncRecord } from './syncMerge.ts';

const LABELS: Record<string, string> = {
  og: 'OG', fg: 'FG', targetOG: 'Target OG', targetFG: 'Target FG', batchSizeL: 'Batch size', volumeL: 'Volume', capacityL: 'Capacity', startDate: 'Start date', status: 'Stage', recipeId: 'Recipe',
  beverageType: 'Type', extraIcons: 'More icons', coverPhotoId: 'Cover photo', targetOg: 'Target OG', ageFor: 'Age', tempC: 'Temperature', bottleSizeMl: 'Bottle size', quantity: 'Amount', kind: 'Kind',
  units: 'Volume & weight', tempUnit: 'Temperature unit', ingredientCategories: 'Ingredient categories', vesselSort: 'Vessel order', shareName: 'Shared by', shareBy: 'Shared by',
};
const GRAVITIES = new Set(['og', 'fg', 'targetOG', 'targetFG']);
const KINDS: Partial<Record<StoreName, string>> = { events: 'A timeline entry', settings: 'Settings', stock: 'A stock entry', packaging: 'A packaging entry', pours: 'A pour', reminders: 'A reminder', photos: 'A photo' };

/** "bottleSizeMl" as "Bottle size ml", for a field with no label of its own. */
const words = (field: string) => field.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase());

function valueText(field: string, value: unknown, unit: unknown): string {
  if (value === undefined || value === null || value === '') return 'Nothing';
  if (typeof value === 'number') return GRAVITIES.has(field) ? fmtSG(value) : /^(batchSize|volume|capacity)L$/.test(field) ? fmtVolume(value, unit === 'L' ? 'L' : 'gal') : String(value);
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (Array.isArray(value)) return value.every((v) => typeof v === 'string') ? value.join(' · ') || 'Nothing' : plural(value.length, 'item');
  if (typeof value === 'object') return Object.values(value).filter((v) => ['string', 'number'].includes(typeof v)).join(' ') || 'Changed';
  const text = String(value);
  return /^\d{4}-\d\d-\d\d/.test(text) ? fmtDateShort(text) : text.length > 200 ? `${text.slice(0, 199).trimEnd()}…` : text;
}

/** What the clash is about, and its two sides. */
export function clashText(clash: Clash): { label: string; used: string; other: string } {
  if (clash.item !== undefined) {
    const item = (v: Record<string, unknown>) => [v.name ?? v.label, [v.quantity, v.unit].filter(Boolean).join(' ') || v.amount].filter(Boolean).join(', ') || 'Changed';
    return { label: clash.field === 'ingredients' ? 'Ingredient' : (LABELS[clash.field] ?? words(clash.field)), used: item(clash.used), other: item(clash.other) };
  }
  // Ones that go together are shown together, but not the units by themselves.
  const fields = Object.keys(clash.used);
  const main = fields.filter((f) => !/unit$/i.test(f));
  const shown = main.length ? main : fields;
  const side = (v: Record<string, unknown>) => shown.map((f) => valueText(f, v[f], v.volumeUnit ?? v.capacityUnit) + (f === 'quantity' && v.unit ? ` ${String(v.unit)}` : '')).join(', ');
  const [used, other] = [side(clash.used), side(clash.other)];
  return { label: LABELS[shown[0]] ?? words(shown[0]), used, other: used === other ? `${other} (different details)` : other };
}

/** What the record is called. */
export const clashName = (clash: Clash, record: Record<string, unknown> | undefined): string => KINDS[clash.store] ?? (typeof record?.name === 'string' && record.name.trim() ? record.name : 'Something');

/** The record with the other one used, or null when it's been changed again since. */
export function withOther<T extends object = SyncRecord | Settings>(clash: Clash, record: T): T | null {
  const now = record as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);
  if (clash.item !== undefined) {
    const list = Array.isArray(now[clash.field]) ? (now[clash.field] as Record<string, unknown>[]) : [];
    const at = list.findIndex((x) => same(x, clash.used));
    return at < 0 ? null : ({ ...now, [clash.field]: list.map((x, i) => (i === at ? clash.other : x)) } as unknown as T);
  }
  const fields = Object.keys(clash.used);
  if (!fields.every((f) => same(now[f], clash.used[f]))) return null;
  const next = { ...now, ...clash.other };
  // A recipe's current version keeps up, unless it was already different.
  const versions = now.versions as { number: number; snapshot: Record<string, unknown> }[] | undefined;
  if (clash.store === 'recipes' && versions) {
    next.versions = versions.map((v) => (v.number === now.currentVersion ? { ...v, snapshot: { ...v.snapshot, ...Object.fromEntries(fields.filter((f) => f in v.snapshot && same(v.snapshot[f], clash.used[f])).map((f) => [f, clash.other[f] ?? null])) } } : v));
  }
  return next as unknown as T;
}
