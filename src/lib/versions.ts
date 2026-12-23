// Recipe versions. A recipe's own fields are its working copy; each saved version keeps a snapshot of
// what changes how it brews (ingredients, steps, targets, batch size and age). Where the working copy
// differs from the current version, those are unsaved changes. Version numbers only go up and never
// change, so a batch's "Started from version 3" always means the same recipe.

import type { Batch, IngredientLine, Recipe, RecipeSnapshot, RecipeVersion } from '../db/types.ts';
import { fmtFed, fmtSG } from './format.ts';
import { fmtAgeFor } from './share.ts';
import { describeLines, linesByName, sameLines } from './groupLines.ts';
import { ingredientStageLabel, stageOf } from './stages.ts';

/** Version names are labels, not notes. */
export const VERSION_NAME_MAX = 30;

/** The parts of a recipe a version keeps. Lines are copied, so editing the recipe never changes a version. */
export function snapshotOf(recipe: Pick<Recipe, keyof RecipeSnapshot>): RecipeSnapshot {
  return {
    batchSizeL: recipe.batchSizeL,
    volumeUnit: recipe.volumeUnit,
    targetOG: recipe.targetOG,
    fedPoints: recipe.fedPoints ?? null,
    targetFG: recipe.targetFG,
    targetMode: recipe.targetMode ?? 'fg',
    targetAbv: recipe.targetAbv ?? null,
    ingredients: recipe.ingredients.map(({ cost: _cost, ...line }) => ({ ...line })),
    steps: [...recipe.steps],
    ageFor: recipe.ageFor ? { ...recipe.ageFor } : null,
  };
}

/** Its versions, oldest first. A recipe from before versions has one: itself, as version 1. */
export function versionsOf(recipe: Recipe): RecipeVersion[] {
  if (recipe.versions?.length) return recipe.versions;
  return [{ number: 1, name: '', savedAt: recipe.createdAt, snapshot: snapshotOf(recipe) }];
}

export const currentNumber = (recipe: Recipe): number => recipe.currentVersion ?? versionsOf(recipe).at(-1)!.number;

export function versionOf(recipe: Recipe, number: number): RecipeVersion | undefined {
  return versionsOf(recipe).find((v) => v.number === number);
}

export const currentOf = (recipe: Recipe): RecipeVersion => versionOf(recipe, currentNumber(recipe)) ?? versionsOf(recipe).at(-1)!;

/** The recipe with its versions written out: what a recipe from before versions is saved with. */
export function withVersions(recipe: Recipe): Recipe {
  if (recipe.versions?.length) return recipe;
  return { ...recipe, versions: versionsOf(recipe), currentVersion: 1 };
}

/** "v3 · Sweeter", or "v3": how a version is shown. */
export function versionLabel(version: Pick<RecipeVersion, 'number' | 'name'>): string {
  return version.name.trim() ? `v${version.number} · ${version.name.trim()}` : `v${version.number}`;
}

/** "Version 3 · Sweeter": what screen readers say for it. */
export function versionLabelLong(version: Pick<RecipeVersion, 'number' | 'name'>): string {
  return version.name.trim() ? `Version ${version.number} · ${version.name.trim()}` : `Version ${version.number}`;
}

const round = (n: number | null | undefined, places: number) => (n == null ? null : Number(n.toFixed(places)));
const lineKey = (line: IngredientLine) => line.name.trim().toLowerCase();
/** An ingredient's amount, or all of them when it's added more than once: "3.6 g, in 4 additions of 0.9 g". */
const linesText = (lines: IngredientLine[]) =>
  describeLines(lines, (amount, stage) => [amount, stage === 'primary' ? '' : `in ${ingredientStageLabel(stage).toLowerCase()}`].filter(Boolean).join(', '));

/** The snapshot as plain values, for comparing: ids, prices and spacing don't count. */
function normal(s: RecipeSnapshot) {
  return JSON.stringify({
    size: round(s.batchSizeL, 3),
    og: round(s.targetOG, 3),
    fed: s.fedPoints || null,
    fg: round(s.targetFG, 3),
    mode: s.targetMode === 'abv' ? 'abv' : 'fg',
    abv: s.targetMode === 'abv' ? round(s.targetAbv, 1) : null,
    age: s.ageFor ? `${s.ageFor.amount} ${s.ageFor.unit}` : '',
    lines: s.ingredients.map((l) => [lineKey(l), l.amount.trim(), stageOf(l), l.dose?.quantity ?? '']),
    steps: s.steps.map((x) => x.trim()).filter(Boolean),
  });
}

export const sameSnapshot = (a: RecipeSnapshot, b: RecipeSnapshot): boolean => normal(a) === normal(b);

/** Whether the recipe has changes that matter since its current version. */
export const hasUnsavedChanges = (recipe: Recipe): boolean => !sameSnapshot(snapshotOf(recipe), currentOf(recipe).snapshot);

/** One difference between two versions. */
export interface VersionChange {
  kind: 'add' | 'remove' | 'change';
  /** Such as "Clover honey 3 → 3.5 lb", "Fermaid O, 3 g" or "Age 6 → 9 months". */
  label: string;
}

/** What changed from `from` to `to`: fields, then ingredients (matched by name), then steps. */
export function diffSnapshots(from: RecipeSnapshot, to: RecipeSnapshot, formatVolume: (liters: number | null) => string): VersionChange[] {
  const out: VersionChange[] = [];
  const change = (label: string) => out.push({ kind: 'change', label });
  if (round(from.batchSizeL, 3) !== round(to.batchSizeL, 3)) change(`Batch size ${formatVolume(from.batchSizeL)} → ${formatVolume(to.batchSizeL)}`);
  const fromMode = from.targetMode === 'abv' ? 'abv' : 'fg';
  const toMode = to.targetMode === 'abv' ? 'abv' : 'fg';
  if (round(from.targetOG, 3) !== round(to.targetOG, 3)) change(`Target OG ${fmtSG(from.targetOG)} → ${fmtSG(to.targetOG)}`);
  if ((from.fedPoints ?? 0) !== (to.fedPoints ?? 0)) change(`Step feeding ${fmtFed(from.fedPoints) || 'none'} → ${fmtFed(to.fedPoints) || 'none'}`);
  if (fromMode !== toMode) change(`Aims for ${fromMode.toUpperCase()} → ${toMode.toUpperCase()}`);
  if (toMode === 'fg' && round(from.targetFG, 3) !== round(to.targetFG, 3)) change(`Target FG ${fmtSG(from.targetFG)} → ${fmtSG(to.targetFG)}`);
  if (toMode === 'abv' && round(from.targetAbv, 1) !== round(to.targetAbv, 1)) change(`Target ABV ${from.targetAbv != null ? `${from.targetAbv}%` : 'none'} → ${to.targetAbv != null ? `${to.targetAbv}%` : 'none'}`);
  const ageA = fmtAgeFor(from.ageFor);
  const ageB = fmtAgeFor(to.ageFor);
  if (ageA !== ageB) {
    if (!ageA) out.push({ kind: 'add', label: `Age ${ageB}` });
    else if (!ageB) out.push({ kind: 'remove', label: `Age ${ageA}` });
    else {
      const sameUnit = from.ageFor!.unit === to.ageFor!.unit;
      change(`Age ${sameUnit ? ageA.split(' ')[0] : ageA} → ${ageB}`);
    }
  }

  const before = linesByName(from.ingredients);
  const after = linesByName(to.ingredients);
  const named = (lines: IngredientLine[]) => [lines[0].name.trim(), linesText(lines)].filter(Boolean).join(', ');
  for (const [k, lines] of after) {
    const old = before.get(k);
    if (!old) out.push({ kind: 'add', label: named(lines) });
    else if (!sameLines(old, lines)) change(`${lines[0].name.trim()} ${linesText(old) || 'no amount'} → ${linesText(lines) || 'no amount'}`);
  }
  for (const [k, lines] of before) if (!after.has(k)) out.push({ kind: 'remove', label: named(lines) });

  const a = from.steps.map((s) => s.trim()).filter(Boolean);
  const b = to.steps.map((s) => s.trim()).filter(Boolean);
  if (a.join('\n') !== b.join('\n')) {
    if (a.length === b.length && a.slice().sort().join('\n') === b.slice().sort().join('\n')) change('Steps reordered');
    else if (a.length === b.length) {
      b.forEach((step, i) => {
        if (step !== a[i]) change(`Step ${i + 1} reworded: ${step}`);
      });
    } else {
      const had = new Set(a);
      const has = new Set(b);
      b.forEach((step, i) => {
        if (!had.has(step)) out.push({ kind: 'add', label: `Step ${i + 1}: ${step}` });
      });
      a.forEach((step) => {
        if (!has.has(step)) out.push({ kind: 'remove', label: `Step: ${step}` });
      });
    }
  }
  return out;
}

/** A one-line summary of changes, such as "Clover honey 3 → 3.5 lb · Fermaid O added · 2 more". */
export function changeSummary(changes: VersionChange[], max = 3): string {
  const words = changes.map((c) => {
    if (c.kind === 'add') return `${c.label.split(', ')[0]} added`;
    if (c.kind === 'remove') return `${c.label.split(', ')[0]} removed`;
    return c.label.length > 48 ? `${c.label.slice(0, 46).trimEnd()}…` : c.label;
  });
  const shown = words.slice(0, max);
  if (words.length > max) shown.push(`${words.length - max} more`);
  return shown.join(' · ');
}

/** The recipe's fields as a version has them: for brewing, sharing or copying that version. */
export function recipeAt(recipe: Recipe, number: number): Recipe {
  const version = versionOf(recipe, number);
  if (!version) return recipe;
  return applySnapshot(recipe, version.snapshot);
}

export function applySnapshot(recipe: Recipe, snapshot: RecipeSnapshot): Recipe {
  const s = snapshotOf(snapshot as Recipe);
  return { ...recipe, ...s, ingredients: s.ingredients.map((l) => ({ ...l })), steps: [...s.steps] };
}

/** The batches started from a version. Batches from before versions count as version 1's. */
export function batchesOfVersion(recipe: Recipe, number: number, batches: Batch[]): Batch[] {
  return batches.filter((b) => !b.deletedAt && b.recipeId === recipe.id && (b.recipeVersion ?? 1) === number);
}

/**
 * Why the current version can't take changes any more, or null when it can: a batch was started from
 * it, or it was shared. The batch a recipe was saved from doesn't count: it was there before the recipe,
 * so it wasn't brewed from it, and fixing up the recipe it gave (its steps, say) can stay in version 1.
 */
export function lockedBecause(recipe: Recipe, batches: Batch[]): { batches: Batch[]; shared: boolean } | null {
  const current = currentOf(recipe);
  const brewed = batchesOfVersion(recipe, current.number, batches).filter((b) => !(b.createdAt && recipe.createdAt && b.createdAt < recipe.createdAt));
  if (!brewed.length && !current.shared) return null;
  return { batches: brewed, shared: !!current.shared };
}

const now = () => new Date().toISOString();

/** Saves the changes into the current version. Only for a version not brewed or shared. */
export function saveIntoCurrent(recipe: Recipe): Recipe {
  const r = withVersions(recipe);
  const number = currentNumber(r);
  return { ...r, versions: r.versions!.map((v) => (v.number === number ? { ...v, snapshot: snapshotOf(r), savedAt: now() } : v)) };
}

/**
 * Saves the recipe as it is as a new version, which becomes the current one. The first version, when
 * it has no name, becomes "Original" once there's another.
 */
export function saveAsNewVersion(recipe: Recipe, name = '', note?: string): Recipe {
  const r = withVersions(recipe);
  const versions = r.versions!.map((v, i) => (i === 0 && v.number === 1 && !v.name.trim() ? { ...v, name: 'Original' } : v));
  const number = Math.max(...versions.map((v) => v.number)) + 1;
  const version: RecipeVersion = { number, name: name.trim().slice(0, VERSION_NAME_MAX), savedAt: now(), snapshot: snapshotOf(r), ...(note ? { note } : {}) };
  return { ...r, versions: [...versions, version], currentVersion: number };
}

/** Puts the recipe back to its current version, dropping the unsaved changes. */
export function discardChanges(recipe: Recipe): Recipe {
  return applySnapshot(recipe, currentOf(recipe).snapshot);
}

/** Restoring moves forward: a new version, a copy of the old one. Nothing is lost. */
export function restoreVersion(recipe: Recipe, number: number): Recipe {
  const old = versionOf(recipe, number);
  if (!old) return recipe;
  return saveAsNewVersion(applySnapshot(recipe, old.snapshot), '', `Restored from v${number}`);
}

export function renameVersion(recipe: Recipe, number: number, name: string): Recipe {
  const r = withVersions(recipe);
  return { ...r, versions: r.versions!.map((v) => (v.number === number ? { ...v, name: name.trim().slice(0, VERSION_NAME_MAX) } : v)) };
}

/** Deletes a version; the current one can't be. Numbers don't change: the list shows the gap. */
export function deleteVersion(recipe: Recipe, number: number): Recipe {
  if (number === currentNumber(recipe)) return recipe;
  const r = withVersions(recipe);
  return { ...r, versions: r.versions!.filter((v) => v.number !== number) };
}

export function markShared(recipe: Recipe, number: number): Recipe {
  const r = withVersions(recipe);
  if (versionOf(r, number)?.shared) return r;
  return { ...r, versions: r.versions!.map((v) => (v.number === number ? { ...v, shared: true } : v)) };
}

/**
 * The version a batch or a share points to, saving one first if the recipe has changed: into the
 * current version while nothing points to it, otherwise as a new one. This is what happens quietly
 * when versions are off, and makes sure a batch always points to a real version.
 */
export function pinVersion(recipe: Recipe, batches: Batch[], note?: string): { recipe: Recipe; number: number; changed: boolean } {
  if (!hasUnsavedChanges(recipe)) return { recipe, number: currentNumber(recipe), changed: false };
  const next = lockedBecause(recipe, batches) ? saveAsNewVersion(recipe, '', note) : saveIntoCurrent(recipe);
  return { recipe: next, number: currentNumber(next), changed: true };
}

/** A copy of one version as a new recipe of its own, credited to the original. */
export function copyOfVersion(recipe: Recipe, number: number): Omit<Recipe, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'> {
  const version = versionOf(recipe, number) ?? currentOf(recipe);
  const at = applySnapshot(recipe, version.snapshot);
  const { id: _id, createdAt: _c, updatedAt: _u, deletedAt: _d, versions: _v, currentVersion: _cv, updatedFromBatchId: _b, updatedFromAt: _a, shareId: _s, shortLinks: _l, sharedFrom, ...rest } = at;
  return {
    ...rest,
    ingredients: at.ingredients.map((l) => ({ ...l })),
    name: `${recipe.name.trim()} (${version.name.trim() || `v${version.number}`})`,
    rating: null,
    isPublished: false,
    coverPhotoId: null,
    basedOn: { recipeId: recipe.id, name: recipe.name.trim(), version: version.number, versionName: version.name.trim(), ...(sharedFrom?.by ? { by: sharedFrom.by } : {}) },
  };
}

/** Average rating of the rated batches, or null. */
export function averageRating(batches: Batch[]): number | null {
  const rated = batches.map((b) => b.rating).filter((r): r is number => r != null);
  return rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null;
}

/** One row of Compare: a field, an ingredient or a step, as each version has it. */
export interface CompareRow {
  label: string;
  a: string;
  b: string;
  same: boolean;
}

/** Two versions side by side, field by field, then ingredients (matched by name), then steps. */
export function compareRows(a: RecipeSnapshot, b: RecipeSnapshot, formatVolume: (liters: number | null) => string): CompareRow[] {
  const rows: CompareRow[] = [];
  const row = (label: string, x: string, y: string) => rows.push({ label, a: x || '–', b: y || '–', same: x === y });
  row('Batch size', a.batchSizeL != null ? formatVolume(a.batchSizeL) : '', b.batchSizeL != null ? formatVolume(b.batchSizeL) : '');
  row('Target OG', a.targetOG != null ? fmtSG(a.targetOG) : '', b.targetOG != null ? fmtSG(b.targetOG) : '');
  if (a.fedPoints || b.fedPoints) row('Step feeding', fmtFed(a.fedPoints), fmtFed(b.fedPoints));
  const finish = (s: RecipeSnapshot) => (s.targetMode === 'abv' ? (s.targetAbv != null ? `${s.targetAbv}% ABV` : '') : s.targetFG != null ? `FG ${fmtSG(s.targetFG)}` : '');
  row('Aims for', finish(a), finish(b));
  row('Age for', fmtAgeFor(a.ageFor), fmtAgeFor(b.ageFor));
  const inA = linesByName(a.ingredients);
  const inB = linesByName(b.ingredients);
  for (const k of new Set([...inB.keys(), ...inA.keys()])) {
    const x = inA.get(k);
    const y = inB.get(k);
    row((y ?? x)![0].name.trim(), x ? linesText(x) || 'yes' : '', y ? linesText(y) || 'yes' : '');
  }
  const sa = a.steps.map((s) => s.trim()).filter(Boolean);
  const sb = b.steps.map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < Math.max(sa.length, sb.length); i++) row(`Step ${i + 1}`, sa[i] ?? '', sb[i] ?? '');
  return rows;
}
