// Checks what a backup holds before it goes into the database. A backup is a file anyone can
// edit, so each record is checked for the fields the app reads: a record that can't be used is
// skipped, and loose ends (a missing note, a number saved as text) are tidied up, rather than
// letting one bad record break a page.

import { cleanLikes, joinLikes } from '../lib/likes.ts';
import { FEATURES } from '../lib/features.ts';
import { PUBLIC_ID } from '../lib/shortLink.ts';
import { BATCH_STATUSES, BEVERAGE_TYPES, CARB_LEVELS, CLOSURE_KINDS, CARB_METHODS, EVENT_TYPES, INGREDIENT_STAGES, GEAR_ICONS, POUR_TYPES, VESSEL_TYPES, MAX_FRAME_ZOOM, type Settings } from './types.ts';
import type { StoreName } from './idb.ts';
const FEATURE_IDS: string[] = FEATURES.map((f) => f.id);

type Rec = Record<string, unknown>;

const isObject = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Required text: present and a string. */
const hasText = (r: Rec, key: string) => isText(r[key]);
/** Optional text: a string, or '' when missing or not text. */
const text = (r: Rec, key: string) => {
  if (!isText(r[key])) r[key] = '';
};
/** Optional number: a finite number, or null. */
const numberOrNull = (r: Rec, key: string) => {
  if (key in r && !isNumber(r[key]) && r[key] !== null) r[key] = null;
};
const oneOf = (v: unknown, ids: readonly string[]) => isText(v) && ids.includes(v);

const STATUS_IDS = BATCH_STATUSES.map((s) => s.id);
const EVENT_IDS: string[] = [...EVENT_TYPES.map((t) => t.id), 'status'];
const BEVERAGE_IDS = BEVERAGE_TYPES.map((t) => t.id);
const STAGE_IDS = INGREDIENT_STAGES.map((s) => s.id);
const POUR_IDS = [...POUR_TYPES.map((t) => t.id), 'unsaid'];
const VESSEL_IDS = VESSEL_TYPES.map((t) => t.id);
const GEAR_ICON_IDS = GEAR_ICONS.map((t) => t.id);
const CARB_METHOD_IDS = CARB_METHODS.map((t) => t.id);
const CARB_LEVEL_IDS = CARB_LEVELS.map((t) => t.id);
/** Optional list of vessels with amounts: entries without a text id are dropped, amounts are numbers or null. */
const fills = (r: Rec, key: string) => {
  if (!(key in r)) return;
  if (!Array.isArray(r[key])) return void delete r[key];
  r[key] = (r[key] as unknown[]).flatMap((f) => {
    if (!f || typeof f !== 'object' || !isText((f as Rec).vesselId)) return [];
    const v = (f as Rec).volumeL;
    return [{ vesselId: (f as Rec).vesselId, volumeL: isNumber(v) && v > 0 ? v : null }];
  });
};
/** Optional id: text, or null. */
const idOrNull = (r: Rec, key: string) => {
  if (key in r && !isText(r[key])) r[key] = null;
};

/** A dose by concentration: a quantity in mg/L, or dropped. */
const dose = (r: Rec) => {
  if (!('dose' in r)) return;
  const d = r.dose;
  if (isObject(d) && isText(d.quantity) && d.quantity.trim() !== '' && d.unit === 'mg/L') r.dose = { quantity: d.quantity, unit: 'mg/L' };
  else delete r.dose;
};

/** A recipe's or batch's ingredient lines: those with an id and a name. */
function cleanLines(value: unknown): Rec[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).filter((line) => isText(line.id) && isText(line.name)).map((line) => {
    const out = { ...line };
    text(out, 'amount');
    if ('stage' in out && !oneOf(out.stage, STAGE_IDS)) delete out.stage;
    if ('ownPrice' in out && out.ownPrice !== true) delete out.ownPrice;
    if ('notFromStock' in out && out.notFromStock !== true) delete out.notFromStock;
    dose(out);
    return out;
  });
}

const ageFor = (r: Rec) => {
  if (!('ageFor' in r)) return;
  const a = r.ageFor as Rec | null;
  const fine = a != null && typeof a === 'object' && isNumber(a.amount) && (a.amount as number) > 0 && (a.unit === 'weeks' || a.unit === 'months');
  r.ageFor = fine ? { amount: a.amount, unit: a.unit } : null;
};

/** A recipe's versions: those with a whole number and a snapshot. Missing or none: the recipe as it is is version 1. */
function versions(r: Rec) {
  if (!('versions' in r)) return;
  const list = Array.isArray(r.versions) ? r.versions.filter(isObject) : [];
  const seen = new Set<number>();
  const out = list
    .filter((v) => isNumber(v.number) && Number.isInteger(v.number) && (v.number as number) > 0 && isObject(v.snapshot) && !seen.has(v.number as number) && seen.add(v.number as number))
    .map((v) => {
      const snap = { ...(v.snapshot as Rec) };
      snap.ingredients = cleanLines(snap.ingredients);
      snap.steps = Array.isArray(snap.steps) ? snap.steps.filter(isText) : [];
      for (const key of ['batchSizeL', 'targetOG', 'fedPoints', 'targetFG', 'targetAbv']) numberOrNull(snap, key);
      ageFor(snap);
      const version: Rec = { number: v.number, name: isText(v.name) ? v.name.slice(0, 30) : '', savedAt: isText(v.savedAt) ? v.savedAt : new Date(0).toISOString(), snapshot: snap };
      if (isText(v.note) && v.note) version.note = v.note;
      if (v.shared === true) version.shared = true;
      return version;
    })
    .sort((a, b) => (a.number as number) - (b.number as number));
  if (!out.length) {
    delete r.versions;
    delete r.currentVersion;
    return;
  }
  r.versions = out;
  // The current version is the newest.
  r.currentVersion = out.at(-1)!.number;
}

/** Short links that can still be shown and deleted: the rest are no use. */
function shortLinks(r: Rec): void {
  if (!('shortLinks' in r)) return;
  const list = (Array.isArray(r.shortLinks) ? r.shortLinks : []).flatMap((l): Rec[] => {
    if (!isObject(l) || !isText(l.secret) || !(l.public === true ? PUBLIC_ID : /^[A-Za-z0-9_-]{22}$/).test(l.secret) || !isText(l.deleteCode) || !/^[A-Za-z0-9_-]{1,200}$/.test(l.deleteCode)) return [];
    const madeAt = isText(l.madeAt) && !Number.isNaN(Date.parse(l.madeAt)) ? l.madeAt : new Date(0).toISOString();
    return [{ secret: l.secret, deleteCode: l.deleteCode, madeAt, contents: isText(l.contents) ? l.contents : '', ...(l.public === true ? { public: true } : {}), ...(isNumber(l.version) ? { version: l.version } : {}) }];
  });
  if (list.length) r.shortLinks = list;
  else delete r.shortLinks;
}

/** What each store's records need, after the id and timestamps. False skips the record. */
const CHECKS: Record<string, (r: Rec) => boolean> = {
  recipes: (r) => {
    if (!hasText(r, 'name')) return false;
    if (!oneOf(r.beverageType, BEVERAGE_IDS)) r.beverageType = 'mead';
    text(r, 'style');
    r.ingredients = cleanLines(r.ingredients);
    r.steps = Array.isArray(r.steps) ? r.steps.filter(isText) : [];
    for (const key of ['batchSizeL', 'targetOG', 'fedPoints', 'targetFG', 'targetAbv']) numberOrNull(r, key);
    idOrNull(r, 'coverPhotoId');
    ageFor(r);
    versions(r);
    if ('basedOn' in r) {
      const b = r.basedOn;
      r.basedOn = isObject(b) && isText(b.recipeId) && isText(b.name) && isNumber(b.version) ? { recipeId: b.recipeId, name: b.name, version: b.version, versionName: isText(b.versionName) ? b.versionName : '', ...(isText(b.by) && b.by ? { by: b.by } : {}) } : null;
    }
    if ('shareId' in r && !(isText(r.shareId) && r.shareId)) delete r.shareId;
    shortLinks(r);
    if ('sharedFrom' in r) {
      const s = r.sharedFrom;
      r.sharedFrom = isObject(s) && isText(s.addedAt) ? { by: isText(s.by) ? s.by : '', addedAt: s.addedAt } : null;
    }
    return true;
  },
  batches: (r) => {
    if (!hasText(r, 'name') || !hasText(r, 'startDate') || !oneOf(r.status, STATUS_IDS)) return false;
    if (!oneOf(r.beverageType, BEVERAGE_IDS)) r.beverageType = 'mead';
    text(r, 'style');
    text(r, 'notes');
    r.ingredients = cleanLines(r.ingredients);
    if (!isText(r.recipeId)) r.recipeId = null;
    shortLinks(r);
    if ('recipeVersion' in r) numberOrNull(r, 'recipeVersion');
    idOrNull(r, 'coverPhotoId');
    for (const key of ['volumeL', 'og', 'targetFG', 'targetAbv', 'rating']) numberOrNull(r, key);
    if (!('rating' in r)) r.rating = null;
    if ('targetNoticeDismissed' in r) numberOrNull(r, 'targetNoticeDismissed');
    idOrNull(r, 'vesselId');
    fills(r, 'vessels');
    idOrNull(r, 'parentId');
    idOrNull(r, 'splitAt');
    if ('statusBeforeSplit' in r && !oneOf(r.statusBeforeSplit, STATUS_IDS)) r.statusBeforeSplit = null;
    if ('plannedStart' in r && r.plannedStart !== null) {
      const ps = r.plannedStart;
      if (!(isObject(ps) && isText(ps.startDate) && ps.startDate !== '')) r.plannedStart = null;
      else if (!(isText(ps.pitchedAt) && ps.pitchedAt)) ps.pitchedAt = null;
    }
    if ('nutrientPlan' in r && r.nutrientPlan !== null) {
      const n = r.nutrientPlan;
      const ok = isObject(n) && isText(n.pitchedAt) && n.pitchedAt !== '' && isNumber(n.og) && n.og > 1 && Array.isArray(n.lineIds) && n.lineIds.every(isText);
      if (!ok) r.nutrientPlan = null;
      else {
        if (!oneOf(n.need, ['low', 'medium', 'high'])) n.need = 'medium';
        if ('goFermLineId' in n && !(isText(n.goFermLineId) && n.goFermLineId)) n.goFermLineId = null;
        // Fermaid K and DAP: without a list of DAP lines it's just the Fermaid K.
        if ('mix' in n && n.mix !== 'kdap') delete n.mix;
        if ('dapLineIds' in n && !(Array.isArray(n.dapLineIds) && n.dapLineIds.every(isText))) delete n.dapLineIds;
        if ('juiceYan' in n && !(isNumber(n.juiceYan) && n.juiceYan >= 0)) n.juiceYan = null;
      }
    }
    return true;
  },
  events: (r) => {
    if (!hasText(r, 'batchId') || !hasText(r, 'date') || !oneOf(r.type, EVENT_IDS)) return false;
    if (!isNumber(r.value)) r.value = null;
    text(r, 'note');
    for (const key of ['toStatus', 'fromStatus']) if (key in r && !oneOf(r[key], STATUS_IDS)) delete r[key];
    idOrNull(r, 'vesselId');
    idOrNull(r, 'fromVesselId');
    fills(r, 'vessels');
    fills(r, 'fromVessels');
    numberOrNull(r, 'fromVolumeL');
    // Carbonated entries: an unknown method makes it natural; other unknown details are dropped.
    if (r.type === 'carbonate' && !oneOf(r.carbMethod, CARB_METHOD_IDS)) r.carbMethod = 'natural';
    if ('carbLevel' in r && !oneOf(r.carbLevel, CARB_LEVEL_IDS)) delete r.carbLevel;
    for (const key of ['primer', 'primerAmount']) if (key in r && !isText(r[key])) delete r[key];
    if ('psi' in r && !(isNumber(r.psi) && r.psi > 0)) delete r.psi;
    // A pH entry's acid and SO2; a malolactic entry that doesn't say is one that started.
    for (const key of ['ta', 'so2']) if (key in r && !(isNumber(r[key]) && (r[key] as number) >= 0)) delete r[key];
    if (r.type === 'malolactic' ? r.mlf !== 'finished' : 'mlf' in r) {
      if (r.type === 'malolactic') r.mlf = 'started';
      else delete r.mlf;
    }
    if ('cellarEntryIds' in r) {
      if (Array.isArray(r.cellarEntryIds)) r.cellarEntryIds = r.cellarEntryIds.filter((id): id is string => isText(id) && id !== '');
      else delete r.cellarEntryIds;
    }
    // Fruit counted in the ABV, and a gravity typed in Brix: dropped when they make no sense.
    if ('fruit' in r) {
      const f = r.fruit;
      if (r.type === 'ingredient' && isObject(f) && isNumber(f.sugar) && f.sugar >= 0 && f.sugar < 1 && isNumber(f.dilution) && f.dilution > 0 && f.dilution <= 1)
        r.fruit = { sugar: f.sugar, dilution: f.dilution, ferments: f.ferments === true };
      else delete r.fruit;
    }
    if ('brix' in r && !(r.type === 'gravity' && isNumber(r.brix))) delete r.brix;
    if ('refractometer' in r && !(r.refractometer === true && 'brix' in r)) delete r.refractometer;
    // Two-step stabilizing and additions logged with another entry: anything unusable is dropped.
    if ('stabilizeStep' in r && r.stabilizeStep !== 1 && r.stabilizeStep !== 2) delete r.stabilizeStep;
    for (const key of ['followUpId', 'firstStepId', 'partOf']) if (key in r && !(isText(r[key]) && r[key] !== '')) delete r[key];
    if ('laterHours' in r && !(isNumber(r.laterHours) && r.laterHours > 0)) delete r.laterHours;
    for (const key of ['notFromStock', 'photoMissing']) if (key in r && typeof r[key] !== 'boolean') delete r[key];
    dose(r);
    if ('later' in r) {
      if (Array.isArray(r.later)) {
        r.later = r.later
          .filter((l): l is Rec => isObject(l) && isText(l.name) && l.name.trim() !== '')
          .map((l) => ({ name: l.name, quantity: isText(l.quantity) ? l.quantity : '', unit: isText(l.unit) ? l.unit : '', ...(isText(l.ingredientId) && l.ingredientId ? { ingredientId: l.ingredientId } : {}) }));
      } else delete r.later;
    }
    return true;
  },
  cellar: (r) => {
    if (!hasText(r, 'name') || !hasText(r, 'bottledDate') || !isNumber(r.count) || !isNumber(r.bottleSizeMl)) return false;
    if (!isText(r.batchId)) r.batchId = null;
    if ('beverageType' in r && !oneOf(r.beverageType, BEVERAGE_IDS)) delete r.beverageType;
    text(r, 'style');
    text(r, 'location');
    numberOrNull(r, 'abv');
    if (!isText(r.bestAfter)) r.bestAfter = null;
    if ('carbonation' in r && !oneOf(r.carbonation, CARB_LEVEL_IDS)) delete r.carbonation;
    if ('packaging' in r) {
      const p = r.packaging;
      if (!isObject(p)) r.packaging = null;
      else
        r.packaging = {
          bottleId: isText(p.bottleId) && p.bottleId ? p.bottleId : null,
          closureIds: Array.isArray(p.closureIds) ? p.closureIds.filter((c): c is string => isText(c) && c !== '') : [],
          each: isNumber(p.each) && p.each >= 0 ? p.each : null,
          parts: Array.isArray(p.parts) ? p.parts.filter(isObject).filter((x) => isText(x.name)).map((x) => ({ name: x.name as string, each: isNumber(x.each) ? x.each : null })) : [],
        };
    }
    return true;
  },
  pours: (r) => {
    if (!hasText(r, 'cellarEntryId') || !isText(r.date) || !isNumber(r.count)) return false;
    if (!oneOf(r.type, POUR_IDS)) r.type = 'drank';
    for (const key of ['givenTo', 'competition', 'result']) if (key in r && !(isText(r[key]) && r[key])) delete r[key];
    text(r, 'note');
    numberOrNull(r, 'rating');
    if (!('rating' in r)) r.rating = null;
    return true;
  },
  ingredients: (r) => {
    if (!hasText(r, 'name')) return false;
    if (!isText(r.category)) r.category = 'other';
    text(r, 'defaultUnit');
    text(r, 'notes');
    if ('cost' in r && r.cost !== null) {
      const c = r.cost;
      if (!isObject(c) || !isNumber(c.price) || !isNumber(c.quantity) || !isText(c.unit)) r.cost = null;
    }
    if ('nitrogenNeed' in r && !oneOf(r.nitrogenNeed, ['low', 'medium', 'high'])) delete r.nitrogenNeed;
    if ('tolerance' in r && !(isNumber(r.tolerance) && r.tolerance > 0 && r.tolerance <= 25)) delete r.tolerance;
    if ('sugar' in r && !(isNumber(r.sugar) && r.sugar >= 0 && r.sugar <= 90)) delete r.sugar;
    if ('lowStock' in r && r.lowStock !== null) {
      const l = r.lowStock;
      if (!isObject(l) || !isNumber(l.quantity) || l.quantity < 0 || !isText(l.unit)) r.lowStock = null;
    }
    return true;
  },
  // A purchase or count needs its ingredient, a date and a sensible amount; a price is optional.
  stock: (r) => {
    if (!isText(r.ingredientId) || !r.ingredientId || !isText(r.date) || !r.date) return false;
    if (r.kind !== 'purchase' && r.kind !== 'count') return false;
    if (!isNumber(r.quantity) || r.quantity < 0 || (r.kind === 'purchase' && r.quantity === 0)) return false;
    text(r, 'unit');
    text(r, 'note');
    if (!(isNumber(r.price) && r.price >= 0)) r.price = null;
    return true;
  },
  shopping: (r) => {
    if (r.kind !== 'item' && r.kind !== 'hidden') return false;
    if (r.kind === 'item' ? !isText(r.name) || !r.name.trim() : !isText(r.ingredientId) || !r.ingredientId || !isText(r.key) || !r.key) return false;
    text(r, 'name');
    text(r, 'unit');
    text(r, 'note');
    if (!isText(r.ingredientId) || !r.ingredientId) r.ingredientId = null;
    if (!isText(r.equipmentId) || !r.equipmentId) r.equipmentId = null;
    if (r.type === 'gear') {
      if (r.gearKind !== 'vessel') r.gearKind = 'gear';
      if (r.gearKind === 'vessel') {
        if (!VESSEL_TYPES.some((t) => t.id === r.vesselType)) r.vesselType = 'carboy';
        if (!(isNumber(r.capacityL) && r.capacityL > 0)) r.capacityL = null;
        if (r.capacityUnit !== 'gal' && r.capacityUnit !== 'L') delete r.capacityUnit;
      }
    }
    if (r.kind === 'item' && r.type !== 'ingredient' && r.type !== 'gear' && r.type !== 'other') r.type = r.ingredientId ? 'ingredient' : 'other';
    if (!(isNumber(r.quantity) && r.quantity > 0)) r.quantity = null;
    r.done = r.done === true;
    return true;
  },
  equipment: (r) => {
    if (!hasText(r, 'name')) return false;
    if (r.kind !== 'vessel' && r.kind !== 'gear' && r.kind !== 'packaging') r.kind = 'gear';
    if (r.kind === 'packaging') {
      if (r.packaging !== 'bottle' && r.packaging !== 'closure') r.packaging = 'bottle';
      numberOrNull(r, 'bottleSizeMl');
      if (isNumber(r.bottleSizeMl) && r.bottleSizeMl <= 0) r.bottleSizeMl = null;
      if ('needsClosure' in r && typeof r.needsClosure !== 'boolean') delete r.needsClosure;
      if ('closureKind' in r && !CLOSURE_KINDS.some((k) => k.id === r.closureKind)) delete r.closureKind;
      numberOrNull(r, 'lowAt');
      if (isNumber(r.lowAt) && r.lowAt < 0) r.lowAt = null;
    }
    text(r, 'notes');
    // v0.3.2 renamed Jug to Jar.
    if (r.vesselType === 'jug') r.vesselType = 'jar';
    if (r.kind === 'vessel' && !oneOf(r.vesselType, VESSEL_IDS)) r.vesselType = 'other';
    numberOrNull(r, 'capacityL');
    if (isNumber(r.capacityL) && r.capacityL <= 0) r.capacityL = null;
    if ('capacityUnit' in r && r.capacityUnit !== 'gal' && r.capacityUnit !== 'L') delete r.capacityUnit;
    numberOrNull(r, 'price');
    if ('quantity' in r && !(isNumber(r.quantity) && Number.isInteger(r.quantity) && r.quantity >= 1)) delete r.quantity;
    if ('icon' in r && !oneOf(r.icon, GEAR_ICON_IDS)) delete r.icon;
    return true;
  },
  reminders: (r) => {
    if (!isText(r.dueAt) || !r.dueAt) return false;
    if (!['reading', 'rack', 'stabilize', 'bottle', 'taste', 'other'].includes(r.kind as string)) r.kind = 'other';
    if (r.repeat !== 'daily' && r.repeat !== 'weekly' && r.repeat !== 'monthly') r.repeat = 'none';
    text(r, 'text');
    text(r, 'note');
    if (!isText(r.batchId) || !r.batchId) r.batchId = null;
    if (!isText(r.doneAt) || !r.doneAt) r.doneAt = null;
    return true;
  },
  photos: (r) => {
    // A deleted photo keeps no bytes; any other needs its JPEG, given as `blob` (it's kept apart, as
    // a PhotoFile, so it's taken off the record here).
    const jpeg = typeof Blob !== 'undefined' && r.blob instanceof Blob ? r.blob : null;
    if (!r.deletedAt && !jpeg) return false;
    delete r.blob;
    delete r.thumb;
    delete r.file;
    for (const key of ['batchId', 'eventId', 'cellarId', 'recipeId']) if (!isText(r[key]) || !r[key]) r[key] = null;
    if (!oneOf(r.quality, ['standard', 'sharp', 'full'])) r.quality = 'standard';
    for (const key of ['width', 'height']) if (!isNumber(r[key]) || (r[key] as number) < 0) r[key] = 0;
    r.bytes = r.deletedAt || !jpeg ? 0 : jpeg.size;
    text(r, 'caption');
    if (!isText(r.takenAt) || !r.takenAt) r.takenAt = isText(r.createdAt) ? r.createdAt.slice(0, 16) : '';
    const f = r.frame as Record<string, unknown> | null | undefined;
    r.frame =
      f && typeof f === 'object' && isNumber(f.x) && isNumber(f.y) && isNumber(f.zoom)
        ? { x: Math.min(1, Math.max(0, f.x as number)), y: Math.min(1, Math.max(0, f.y as number)), zoom: Math.min(MAX_FRAME_ZOOM, Math.max(1, f.zoom as number)) }
        : null;
    return true;
  },
  packaging: (r) => {
    if (!isText(r.equipmentId) || !r.equipmentId || !isText(r.date) || !r.date) return false;
    if (!['bought', 'added', 'removed', 'counted', 'bottled', 'returned'].includes(r.kind as string)) return false;
    if (!isNumber(r.quantity) || r.quantity < 0 || (r.kind !== 'counted' && r.quantity === 0)) return false;
    text(r, 'note');
    if (r.kind === 'bought') {
      if (!(isNumber(r.price) && r.price >= 0)) r.price = null;
    } else delete r.price;
    if (r.kind === 'removed' && r.reason !== 'broken' && r.reason !== 'gave' && r.reason !== 'other') r.reason = 'other';
    if (!isText(r.cellarEntryId) || !r.cellarEntryId) r.cellarEntryId = null;
    if (!isText(r.pourId) || !r.pourId) r.pourId = null;
    return true;
  },
};

/**
 * A backup record ready to save, or null when it can't be used: not an object, no id, or missing
 * something its store needs (a batch's name, an entry's batch and date, and so on).
 */
export function cleanRecord(store: StoreName, value: unknown): Rec | null {
  if (!isObject(value) || !isText(value.id) || value.id === '' || value.id.length > 200) return null;
  const r: Rec = { ...value };
  if (!isText(r.updatedAt)) r.updatedAt = '';
  if (!isText(r.createdAt)) r.createdAt = r.updatedAt;
  if ('deletedAt' in r && !isText(r.deletedAt) && r.deletedAt !== null) r.deletedAt = null;
  const check = CHECKS[store];
  return !check || check(r) ? r : null;
}

/**
 * A backup's settings laid over the ones on this device, keeping only fields that make sense:
 * anything missing or malformed stays as it is here.
 */
export function cleanSettings(incoming: unknown, current: Settings): Settings {
  const out: Settings = { ...current };
  if (!isObject(incoming)) return out;
  if (incoming.units === 'us' || incoming.units === 'metric') out.units = incoming.units;
  if (incoming.tempUnit === 'F' || incoming.tempUnit === 'C') out.tempUnit = incoming.tempUnit;
  if (incoming.theme === 'system' || incoming.theme === 'light' || incoming.theme === 'dark') out.theme = incoming.theme;
  const textMap = (v: unknown) => isObject(v) && Object.values(v).every(isText);
  if (textMap(incoming.views)) out.views = incoming.views as Settings['views'];
  if (textMap(incoming.sorts)) out.sorts = incoming.sorts as Settings['sorts'];
  if (Array.isArray(incoming.ingredientCategories)) {
    const categories = incoming.ingredientCategories.filter(isObject).filter((c) => isText(c.id) && isText(c.label));
    if (categories.length > 0) {
      out.ingredientCategories = categories.map((c) => ({ id: c.id as string, label: c.label as string, ...(isText(c.icon) ? { icon: c.icon } : {}) }));
    }
  }
  if (isText(incoming.currency) && /^[A-Z]{3}$/.test(incoming.currency)) out.currency = incoming.currency;
  if (typeof incoming.hideIngredientAdd === 'boolean') out.hideIngredientAdd = incoming.hideIngredientAdd;
  if (typeof incoming.suggestReminders === 'boolean') out.suggestReminders = incoming.suggestReminders;
  if (oneOf(incoming.brews, BEVERAGE_IDS)) out.brews = incoming.brews as Settings['brews'];
  if (oneOf(incoming.mode, ['simple', 'advanced'])) out.mode = incoming.mode as Settings['mode'];
  if (incoming.features && typeof incoming.features === 'object') {
    const features: NonNullable<Settings['features']> = {};
    for (const [id, on] of Object.entries(incoming.features as Record<string, unknown>)) {
      if (typeof on === 'boolean' && FEATURE_IDS.includes(id)) features[id as keyof typeof features] = on;
    }
    out.features = features;
  }
  if (oneOf(incoming.photoQuality, ['standard', 'sharp', 'full'])) out.photoQuality = incoming.photoQuality as Settings['photoQuality'];
  if (isText(incoming.shareTo) && /^[a-z]{1,20}$/.test(incoming.shareTo)) out.shareTo = incoming.shareTo;
  if (Array.isArray(incoming.shareLately)) out.shareLately = incoming.shareLately.filter((x): x is string => isText(x) && /^[a-z]{1,20}$/.test(x)).slice(0, 3);
  if (oneOf(incoming.shareTab, ['link', 'post'])) out.shareTab = incoming.shareTab as Settings['shareTab'];
  if (isText(incoming.shareName)) out.shareName = incoming.shareName.slice(0, 40);
  if (typeof incoming.shareBy === 'boolean') out.shareBy = incoming.shareBy;
  const likes = joinLikes(current.likes, cleanLikes(incoming.likes));
  if (likes.length) out.likes = likes;
  if (oneOf(incoming.vesselSort, ['type', 'size', 'name', 'free'])) out.vesselSort = incoming.vesselSort as Settings['vesselSort'];
  return out;
}

/**
 * Whether a backup's copy of a record should replace this device's. The one edited most recently
 * wins, except that a starter ingredient nobody has touched here (created and never edited, as a
 * fresh install or Erase everything leaves them) always gives way: it was made just now, so it
 * would otherwise look newer than the backup and undo the prices, units and deletions it carries.
 */
export function backupWins(incoming: StampedRecord, mine: StampedRecord | undefined): boolean {
  if (!mine) return true;
  const untouchedStarter = mine.id.startsWith('starter-') && mine.createdAt !== undefined && mine.createdAt === mine.updatedAt;
  return untouchedStarter || (incoming.updatedAt ?? '') >= (mine.updatedAt ?? '');
}

/** What backupWins needs of a record. */
interface StampedRecord {
  id: string;
  createdAt?: string;
  updatedAt?: string;
}
