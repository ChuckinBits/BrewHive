// A recipe that travels: the small, published format a shared recipe has (docs/recipe-format.md),
// packed into a link or saved as a .brewhive file, and what adding one does to your recipes. The
// recipe is in the part of the link after the #, which browsers never send to a server.
//
// Anyone can make a link or a file, so everything read here is checked and tidied before it's used.

import {
  BEVERAGE_TYPES,
  DEFAULT_CATEGORIES,
  INGREDIENT_STAGES,
  INGREDIENT_UNITS,
  type AgeFor,
  type Batch,
  type Base,
  type BeverageType,
  type Dose,
  type IngredientLine,
  type IngredientStage,
  type LibraryIngredient,
  type Recipe,
  type RecipeSnapshot,
  type VolumeUnit,
} from '../db/types.ts';
import { additionsText, commonNote, groupRepeats } from './groupLines.ts';
import { matchIngredient } from './importing.ts';
import type { ShareFacts } from './share.ts';
import { pngText, withPngText } from './pngText.ts';
import { joinAmount } from './stages.ts';
import { VERSION_NAME_MAX, copyOfVersion, currentNumber, currentOf, sameSnapshot, snapshotOf, versionOf } from './versions.ts';

export const FORMAT = 1;
/** Where links open. Any BrewHive can read one pasted into Import, so a copy hosted elsewhere works too. */
export const LINK_START = 'https://brewhive.app/app/#/r/';
export const NAME_MAX = 40;
/** The most ingredients, and the most steps, a shared recipe has. */
export const LIST_MAX = 200;
const STEP_MAX = 2000;
const NOTES_MAX = 10_000;
/** Past this many characters, a link may be cut short by the app it's sent through. */
export const LONG_LINK = 1800;

export interface SharedIngredient {
  name: string;
  /** "3 lb" as typed. Only when quantity, unit and note don't already say it. */
  amount?: string;
  quantity?: string;
  unit?: string;
  /** What followed the amount, such as "frozen". */
  note?: string;
  /** Missing means Primary. */
  stage?: IngredientStage;
  dose?: Dose;
  /** One of BrewHive's own categories, so a new ingredient lands in the right place. */
  category?: string;
}

export interface SharedRecipe {
  brewhive: 'recipe';
  format: number;
  /** The same for every share of a recipe, so a newer version finds the one you have. */
  id: string;
  version: number;
  versionName?: string;
  /** Who shared it, if they said. */
  by?: string;
  name: string;
  type: BeverageType;
  style?: string;
  batchSizeL?: number;
  volumeUnit?: VolumeUnit;
  targetOG?: number;
  /** Points of gravity step feeding adds after the OG. */
  fedPoints?: number;
  targetFG?: number;
  targetAbv?: number;
  ageFor?: AgeFor;
  icon?: string;
  extraIcons?: string[];
  color?: string;
  ingredients: SharedIngredient[];
  steps: string[];
  notes?: string;
  /** The recipe it was made from, when it's someone's own copy of another. */
  basedOn?: { name: string; version: number; by?: string };
  /** What didn't fit, so whoever opens it is told. */
  leftOut?: LeftOut;
}

/** How many ingredients and steps were past the limit, and whether long text was cut short. */
export interface LeftOut {
  ingredients?: number;
  steps?: number;
  text?: boolean;
}

export interface ShareChoices {
  id: string;
  /** The name to share it under, or '' for none. */
  by: string;
  notes: boolean;
  steps: boolean;
  library: LibraryIngredient[];
}

/** What to say about it: "230 ingredients", the limit, and what's gone. Null when it's all there. */
export function leftOutWords(left: LeftOut | undefined): { has: string; limit: string; gone: string } | null {
  const kinds = [
    { name: 'ingredients', more: left?.ingredients ?? 0 },
    { name: 'steps', more: left?.steps ?? 0 },
  ].filter((k) => k.more > 0);
  if (!kinds.length) return null;
  return {
    has: kinds.map((k) => `${LIST_MAX + k.more} ${k.name}`).join(' and '),
    limit: kinds.length > 1 ? `${LIST_MAX} of each` : String(LIST_MAX),
    gone: kinds.length > 1 ? 'The rest' : kinds[0].more === 1 ? 'The last one' : `The last ${kinds[0].more}`,
  };
}

/** Keeps a recipe's lists and text to what a shared one can have, and notes what didn't fit. */
function fit(ingredients: SharedIngredient[], steps: string[], notes: string, before: LeftOut = {}) {
  const left: LeftOut = tidy({
    ingredients: (before.ingredients ?? 0) + Math.max(0, ingredients.length - LIST_MAX) || undefined,
    steps: (before.steps ?? 0) + Math.max(0, steps.length - LIST_MAX) || undefined,
    text: before.text || notes.length > NOTES_MAX || steps.slice(0, LIST_MAX).some((s) => s.length > STEP_MAX) || undefined,
  });
  return {
    ingredients: ingredients.slice(0, LIST_MAX),
    steps: steps.slice(0, LIST_MAX).map((s) => s.slice(0, STEP_MAX)),
    notes: notes.slice(0, NOTES_MAX),
    leftOut: Object.keys(left).length ? left : undefined,
  };
}

const CATEGORY_IDS = DEFAULT_CATEGORIES.map((c) => c.id);

function sharedLine(line: IngredientLine, library: LibraryIngredient[]): SharedIngredient {
  const amount = line.amount.trim();
  const out: SharedIngredient = { name: line.name.trim() };
  if (line.quantity != null || line.unit != null) {
    const measured = joinAmount(line.quantity ?? '', line.unit ?? '');
    const comma = amount.indexOf(', ');
    const note = comma >= 0 ? amount.slice(comma + 2).trim() : '';
    if (line.quantity) out.quantity = line.quantity;
    if (line.unit) out.unit = line.unit;
    if ([measured, note].filter(Boolean).join(', ') === amount) {
      if (note) out.note = note;
    } else out.amount = amount;
  } else if (amount) out.amount = amount;
  if (line.stage && line.stage !== 'primary') out.stage = line.stage;
  if (line.dose) out.dose = { quantity: line.dose.quantity, unit: line.dose.unit };
  const category = (library.find((i) => i.id === line.ingredientId) ?? matchIngredient(line.name, library))?.category;
  if (category && category !== 'other' && CATEGORY_IDS.includes(category)) out.category = category;
  return out;
}

/**
 * A recipe as it's shared. Each field is picked by hand, so prices, stock links and ids can't come
 * along. Someone else's recipe keeps its author's name, whatever yours is.
 */
export function toShared(recipe: Recipe, version: { number: number; name: string }, choices: ShareChoices): SharedRecipe {
  const by = (recipe.sharedFrom ? recipe.sharedFrom.by : choices.by).trim().slice(0, NAME_MAX);
  const abvMode = recipe.targetMode === 'abv';
  const { ingredients, steps, notes, leftOut } = fit(
    recipe.ingredients.filter((l) => l.name.trim()).map((l) => sharedLine(l, choices.library)),
    choices.steps ? recipe.steps.map((s) => s.trim()).filter(Boolean) : [],
    choices.notes ? recipe.notes.trim() : '',
  );
  return {
    brewhive: 'recipe',
    format: FORMAT,
    id: choices.id,
    version: version.number,
    ...(version.name.trim() ? { versionName: version.name.trim() } : {}),
    ...(by ? { by } : {}),
    name: recipe.name.trim(),
    type: recipe.beverageType,
    ...(recipe.style.trim() ? { style: recipe.style.trim() } : {}),
    ...(recipe.batchSizeL != null ? { batchSizeL: Number(recipe.batchSizeL.toFixed(4)) } : {}),
    ...(recipe.volumeUnit ? { volumeUnit: recipe.volumeUnit } : {}),
    ...(recipe.targetOG != null ? { targetOG: Number(recipe.targetOG.toFixed(4)) } : {}),
    ...(recipe.fedPoints ? { fedPoints: recipe.fedPoints } : {}),
    ...(!abvMode && recipe.targetFG != null ? { targetFG: Number(recipe.targetFG.toFixed(4)) } : {}),
    ...(abvMode && recipe.targetAbv != null ? { targetAbv: Number(recipe.targetAbv.toFixed(2)) } : {}),
    ...(recipe.ageFor ? { ageFor: { amount: recipe.ageFor.amount, unit: recipe.ageFor.unit } } : {}),
    icon: recipe.icon,
    ...(recipe.extraIcons?.length ? { extraIcons: recipe.extraIcons } : {}),
    color: recipe.color,
    ingredients,
    steps,
    ...(notes ? { notes } : {}),
    ...(recipe.basedOn ? { basedOn: { name: recipe.basedOn.name, version: recipe.basedOn.version, ...(recipe.basedOn.by ? { by: recipe.basedOn.by } : {}) } } : {}),
    ...(leftOut ? { leftOut } : {}),
  };
}

/**
 * A batch, shared as a recipe others can brew: its ingredients, the steps shared with it, and what it
 * really measured as the targets and in the notes. Each share stands on its own (choices.id is new each
 * time), as a batch goes on changing and has no versions.
 */
export function batchToShared(batch: Batch, facts: ShareFacts, measured: { og: number | null; fedPoints?: number | null; fg: number | null }, choices: ShareChoices): SharedRecipe {
  const results = [`From the batch ${facts.name}.`, facts.stats.map((s) => `${s.label} ${s.value}`).join(', ')].filter(Boolean).join(' ');
  const targets = measured.fg != null ? { targetFG: measured.fg, targetMode: 'fg' as const, targetAbv: null } : { targetFG: batch.targetFG ?? null, targetMode: batch.targetMode, targetAbv: batch.targetAbv ?? null };
  const recipe = {
    name: batch.name,
    beverageType: batch.beverageType,
    style: batch.style,
    batchSizeL: batch.volumeL,
    volumeUnit: batch.volumeUnit,
    targetOG: measured.og,
    fedPoints: measured.fedPoints,
    ...targets,
    ingredients: batch.ingredients,
    steps: facts.steps,
    icon: batch.icon,
    extraIcons: batch.extraIcons,
    color: batch.color,
    notes: [results, choices.notes ? batch.notes.trim() : ''].filter(Boolean).join('\n\n'),
  } as Recipe;
  return toShared(recipe, { number: 1, name: '' }, { ...choices, notes: true });
}

// --- Reading one ----------------------------------------------------------------------------------

type Rec = Record<string, unknown>;
const isObject = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const within = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
/** Leaves out what's missing or empty. */
const tidy = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

const NOT_A_RECIPE = 'There’s no BrewHive recipe in that.';

/** A shared recipe from a link or file, with anything unusable left out. Throws when it isn't one. */
export function readShared(value: unknown): SharedRecipe {
  if (!isObject(value) || value.brewhive !== 'recipe' || typeof value.format !== 'number') throw new Error(NOT_A_RECIPE);
  if (value.format > FORMAT) throw new Error('This recipe was shared from a newer BrewHive. Reload to update yours, then try again.');
  const name = text(value.name, 200);
  const id = text(value.id, 100);
  const version = within(value.version, 1, 1e6);
  if (!name || !id || version === undefined || !Number.isInteger(version)) throw new Error('This recipe is damaged, so it can’t be read.');
  const age = isObject(value.ageFor) ? value.ageFor : {};
  const ageAmount = within(age.amount, 0.1, 600);
  const based = isObject(value.basedOn) ? value.basedOn : {};
  const basedName = text(based.name, 200);
  const left = isObject(value.leftOut) ? value.leftOut : {};
  const count = (v: unknown) => Math.floor(within(v, 1, 1e6) ?? 0) || undefined;
  return tidy<SharedRecipe>({
    brewhive: 'recipe',
    format: FORMAT,
    id,
    version,
    versionName: text(value.versionName, VERSION_NAME_MAX),
    by: text(value.by, NAME_MAX),
    name,
    type: BEVERAGE_TYPES.find((t) => t.id === value.type)?.id ?? 'mead',
    style: text(value.style, 100),
    batchSizeL: within(value.batchSizeL, 0.001, 1e6),
    volumeUnit: value.volumeUnit === 'gal' || value.volumeUnit === 'L' ? value.volumeUnit : undefined,
    targetOG: within(value.targetOG, 0.98, 1.2),
    fedPoints: within(value.fedPoints, 1, 200),
    targetFG: within(value.targetFG, 0.9, 1.2),
    targetAbv: within(value.targetAbv, 0, 100),
    ageFor: ageAmount !== undefined && (age.unit === 'weeks' || age.unit === 'months') ? { amount: ageAmount, unit: age.unit } : undefined,
    icon: text(value.icon, 40),
    extraIcons: list(value.extraIcons, 2).filter((i): i is string => typeof i === 'string' && i.length <= 40),
    color: /^#[0-9a-f]{6}$/i.test(String(value.color)) ? String(value.color) : undefined,
    ...fit(
      list(value.ingredients, 10_000).flatMap((v): SharedIngredient[] => {
        if (!isObject(v) || !text(v.name, 200)) return [];
        const dose = isObject(v.dose) && v.dose.unit === 'mg/L' && text(v.dose.quantity, 20) ? { quantity: text(v.dose.quantity, 20), unit: 'mg/L' as const } : undefined;
        return [
          tidy<SharedIngredient>({
            name: text(v.name, 200),
            amount: text(v.amount, 200),
            quantity: text(v.quantity, 20),
            unit: text(v.unit, 20),
            note: text(v.note, 200),
            stage: INGREDIENT_STAGES.find((s) => s.id === v.stage)?.id,
            dose,
            category: CATEGORY_IDS.includes(String(v.category)) ? String(v.category) : undefined,
          }),
        ];
      }),
      list(value.steps, 10_000).map((s) => text(s, MAX_TEXT)).filter(Boolean),
      text(value.notes, MAX_TEXT),
      { ingredients: count(left.ingredients), steps: count(left.steps), text: left.text === true },
    ),
    basedOn: basedName ? tidy({ name: basedName, version: within(based.version, 1, 1e6) ?? 1, by: text(based.by, NAME_MAX) }) : undefined,
  });
}

// --- Links and files ------------------------------------------------------------------------------

/** Far beyond any recipe: a link or file this size is something else. */
const MAX_CODE = 200_000;
const MAX_TEXT = 1_000_000;

const toBase64Url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (code: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The recipe as the end of a link: "1" and the squeezed JSON, or "0" and plain JSON where the browser can't squeeze. */
export async function encodeShared(shared: SharedRecipe): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(shared));
  if (typeof CompressionStream === 'undefined') return `0${toBase64Url(json)}`;
  const packed = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  return `1${toBase64Url(new Uint8Array(packed))}`;
}

export async function decodeShared(code: string): Promise<SharedRecipe> {
  const damaged = () => new Error('This link is damaged or was cut short. Ask for it again, or for the recipe file.');
  if (!/^[01][A-Za-z0-9_-]+$/.test(code) || code.length > MAX_CODE) throw damaged();
  let value: unknown;
  try {
    const bytes = fromBase64Url(code.slice(1));
    value = JSON.parse(code[0] === '0' ? new TextDecoder().decode(bytes) : await inflate(bytes));
  } catch {
    throw damaged();
  }
  return readShared(value);
}

/** Unpacked a piece at a time, so a small link can't unfold into something enormous. */
async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    out += decoder.decode(value, { stream: true });
    if (out.length > MAX_TEXT) {
      void reader.cancel();
      throw new Error('Too big');
    }
  }
}

export const linkFor = (code: string): string => LINK_START + code;

/** The recipe in some pasted text: a link on its own or in the middle of a message, from any BrewHive. */
export function codeIn(pasted: string): string | null {
  return /#\/r\/([01][A-Za-z0-9_-]+)/.exec(pasted)?.[1] ?? null;
}

/** "bramble-melomel.brewhive" */
export const recipeFileName = (slug: string): string => `${slug}.brewhive`;
export const recipeFileText = (shared: SharedRecipe): string => JSON.stringify(shared, null, 2) + '\n';

/** What a card image keeps its recipe under: the same code as a link's. */
const PNG_KEY = 'brewhive-recipe';
const MAX_IMAGE = 30_000_000;

/** The card image with the recipe inside, so the picture itself can be imported. */
export async function withRecipeInside(png: Blob, code: string): Promise<Blob> {
  return new Blob([withPngText(new Uint8Array(await png.arrayBuffer()), PNG_KEY, code)], { type: 'image/png' });
}

/** Pictures by how their files start: PNG, JPEG, WebP, GIF, HEIC. */
const isImage = (head: string) => /^(\x89PNG|\xff\xd8|RIFF....WEBP|GIF8|....ftyp)/s.test(head);

/** A recipe file or card image someone chose or dropped. */
export async function readRecipeFile(file: Blob): Promise<SharedRecipe> {
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (isImage(head)) {
    const code = file.size <= MAX_IMAGE ? pngText(new Uint8Array(await file.arrayBuffer()), PNG_KEY) : null;
    if (!code) throw new Error('There’s no recipe inside this picture. Many apps take it out when they send one, so ask for the link or the recipe file.');
    return decodeShared(code);
  }
  if (file.size > MAX_TEXT) throw new Error(NOT_A_RECIPE);
  let value: unknown;
  try {
    value = JSON.parse(await file.text());
  } catch {
    throw new Error(NOT_A_RECIPE);
  }
  if (isObject(value) && value.app === 'brewhive') throw new Error('That’s a BrewHive backup, not a recipe. Restore it under Backup in More.');
  return readShared(value);
}

// --- Adding one to your recipes -------------------------------------------------------------------

/** The amount as it's shown on a line: "2 lb, frozen". */
export const sharedAmount = (l: SharedIngredient): string => l.amount ?? [joinAmount(l.quantity ?? '', l.unit ?? ''), l.note ?? ''].filter(Boolean).join(', ');

/** Its ingredients as the preview lists them: one added more than once in a stage is one row, with the total and how it goes in. */
export function sharedGroups(list: SharedIngredient[]): { lines: SharedIngredient[]; amount: string }[] {
  const lines = list.map((from) => ({ name: from.name, quantity: from.quantity, unit: from.unit, amount: sharedAmount(from), from }));
  const stages = [...new Set(list.map((l) => l.stage ?? 'primary'))];
  return stages
    .flatMap((stage) => groupRepeats(lines.filter((l) => (l.from.stage ?? 'primary') === stage)))
    .sort((a, b) => lines.indexOf(a.lines[0]) - lines.indexOf(b.lines[0]))
    .map((g) => ({
      lines: g.lines.map((l) => l.from),
      amount: g.lines.length === 1 ? g.lines[0].amount : [g.total, commonNote(g.lines), additionsText(g.lines)].filter(Boolean).join(', '),
    }));
}

function linesOf(shared: SharedRecipe, library: LibraryIngredient[], newId: () => string): IngredientLine[] {
  return shared.ingredients.map((l) => {
    const item = matchIngredient(l.name, library);
    const measured = l.quantity !== undefined || l.unit !== undefined;
    return {
      id: newId(),
      name: l.name,
      amount: sharedAmount(l),
      ...(measured ? { quantity: l.quantity ?? '', unit: l.unit ?? '' } : {}),
      stage: l.stage ?? 'primary',
      ...(l.dose ? { dose: l.dose } : {}),
      ...(item ? { ingredientId: item.id } : {}),
    };
  });
}

export function sharedSnapshot(shared: SharedRecipe, library: LibraryIngredient[], newId: () => string): RecipeSnapshot {
  return {
    batchSizeL: shared.batchSizeL ?? null,
    volumeUnit: shared.volumeUnit,
    targetOG: shared.targetOG ?? null,
    fedPoints: shared.fedPoints ?? null,
    targetFG: shared.targetFG ?? null,
    targetMode: shared.targetAbv !== undefined ? 'abv' : 'fg',
    targetAbv: shared.targetAbv ?? null,
    ingredients: linesOf(shared, library, newId),
    steps: shared.steps,
    ageFor: shared.ageFor ?? null,
  };
}

/** The shared ingredients that aren't in your library, each once. */
export function newIngredients(shared: SharedRecipe, library: LibraryIngredient[]): SharedIngredient[] {
  const seen: LibraryIngredient[] = [];
  return shared.ingredients.filter((l) => {
    if (matchIngredient(l.name, library) || matchIngredient(l.name, seen)) return false;
    seen.push({ name: l.name } as LibraryIngredient);
    return true;
  });
}

/** Library entries for the new ingredients picked: no price and no stock, as those never travel. */
export function libraryFor(picked: SharedIngredient[], categories: { id: string }[], stamp: () => Base): LibraryIngredient[] {
  return picked.map((l) => ({
    ...stamp(),
    name: l.name,
    category: l.category && categories.some((c) => c.id === l.category) ? l.category : 'other',
    defaultUnit: INGREDIENT_UNITS.some((u) => u.id === l.unit) ? l.unit! : '',
    notes: '',
    cost: null,
  }));
}

const fromNote = (by: string) => (by ? `Shared by ${by}` : 'Shared with you');

/** The shared recipe as one of yours: kept as its author wrote it, with the version number it was shared as. */
export function recipeFromShared(shared: SharedRecipe, library: LibraryIngredient[], stamp: Base, look: { icon: string; color: string }, newId: () => string): Recipe {
  const snapshot = sharedSnapshot(shared, library, newId);
  const by = shared.by ?? '';
  return {
    ...stamp,
    ...snapshot,
    name: shared.name,
    beverageType: shared.type,
    style: shared.style ?? '',
    icon: shared.icon ?? look.icon,
    extraIcons: shared.extraIcons ?? [],
    color: shared.color ?? look.color,
    rating: null,
    notes: shared.notes ?? '',
    isPublished: false,
    shareId: shared.id,
    sharedFrom: { by, addedAt: stamp.createdAt },
    basedOn: shared.basedOn ? { recipeId: '', name: shared.basedOn.name, version: shared.basedOn.version, versionName: '', ...(shared.basedOn.by ? { by: shared.basedOn.by } : {}) } : null,
    versions: [{ number: shared.version, name: shared.versionName ?? '', savedAt: stamp.createdAt, snapshot: snapshotOf(snapshot as Recipe), note: fromNote(by) }],
    currentVersion: shared.version,
  };
}

/** What you have of a recipe someone shared. */
export type Standing =
  /** Not in your recipes. */
  | { is: 'new' }
  /** You wrote it: it's your own share. */
  | { is: 'yours'; recipe: Recipe }
  /** You have this very version; `same` unless this share says something different (steps left out, say). */
  | { is: 'have'; recipe: Recipe; same: boolean }
  /** You have an earlier version of it. */
  | { is: 'older'; recipe: Recipe }
  /** You have a later one than this. */
  | { is: 'newer'; recipe: Recipe };

export function standingOf(shared: SharedRecipe, recipes: Recipe[]): Standing {
  const mine = recipes.filter((r) => !r.deletedAt && r.shareId === shared.id).sort((a, b) => currentNumber(b) - currentNumber(a));
  if (!mine.length) return { is: 'new' };
  const own = mine.find((r) => !r.sharedFrom);
  if (own) return { is: 'yours', recipe: own };
  const has = mine.find((r) => versionOf(r, shared.version));
  if (has) return { is: 'have', recipe: has, same: sameSnapshot(versionOf(has, shared.version)!.snapshot, sharedSnapshot(shared, [], () => '')) };
  return { is: currentNumber(mine[0]) < shared.version ? 'older' : 'newer', recipe: mine[0] };
}

/** Your copy brought up to the version shared. Your rating, notes and cover stay, and so does the version you had. */
export function updateFromShared(recipe: Recipe, shared: SharedRecipe, library: LibraryIngredient[], nowIso: string, newId: () => string): Recipe {
  const snapshot = sharedSnapshot(shared, library, newId);
  const by = shared.by ?? recipe.sharedFrom?.by ?? '';
  return {
    ...recipe,
    ...snapshot,
    name: shared.name,
    beverageType: shared.type,
    style: shared.style ?? '',
    icon: shared.icon ?? recipe.icon,
    extraIcons: shared.extraIcons ?? [],
    color: shared.color ?? recipe.color,
    sharedFrom: { by, addedAt: recipe.sharedFrom?.addedAt ?? nowIso },
    versions: [...(recipe.versions ?? []), { number: shared.version, name: shared.versionName ?? '', savedAt: nowIso, snapshot: snapshotOf(snapshot as Recipe), note: fromNote(by) }],
    currentVersion: shared.version,
  };
}

/** Make it mine: your own copy of someone's recipe, to change as you like, which says what it's based on. */
export function makeMine(recipe: Recipe, version = currentOf(recipe).number): ReturnType<typeof copyOfVersion> {
  return { ...copyOfVersion(recipe, version), name: `${recipe.name.trim()} (mine)` };
}
