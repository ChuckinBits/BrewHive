// What a shared recipe or batch shows: on the card image and as copied text. Costs are never part
// of it. Notes and the rating are only included when the person turns them on.

import type { AgeFor, Batch, IngredientLine, Recipe } from '../db/types.ts';
import { abv } from './calc.ts';
import { fmtDate, fmtPercent, fmtSG } from './format.ts';
import { joinAmount } from './stages.ts';

export interface ShareStat {
  label: string;
  value: string;
}

export interface ShareFacts {
  kind: 'recipe' | 'batch';
  name: string;
  /** "Mead · Melomel · 1 gal" */
  subtitle: string;
  /** Shorter lines under it: dates, and the recipe a batch came from. */
  details: string[];
  stats: ShareStat[];
  ingredients: string[];
  steps: string[];
  notes: string;
  rating: number | null;
}

export interface ShareOptions {
  notes: boolean;
  rating: boolean;
}

export const SITE_LINE = 'Made with BrewHive · brewhive.app';

const BEVERAGE: Record<string, string> = { mead: 'Mead', cider: 'Cider', wine: 'Wine', other: '' };

/** "6 months", "1 month", "3 weeks", or "6 mo" and "3 wk" when short. */
export function fmtAgeFor(age: AgeFor | null | undefined, short = false): string {
  if (!age || !(age.amount > 0)) return '';
  const n = String(Number(age.amount.toFixed(1)));
  if (short) return `${n} ${age.unit === 'weeks' ? 'wk' : 'mo'}`;
  const one = age.amount === 1;
  return `${n} ${age.unit === 'weeks' ? (one ? 'week' : 'weeks') : one ? 'month' : 'months'}`;
}

/**
 * An ingredient as people write it in a recipe: "3 lb Clover honey", "2 lb Blackberries, frozen".
 * Older lines with only an amount keep it as typed.
 */
export function ingredientText(line: IngredientLine): string {
  const name = line.name.trim();
  const amount = line.amount.trim();
  if (line.quantity != null && line.unit != null) {
    const qty = joinAmount(line.quantity, line.unit).trim();
    const comma = amount.indexOf(', ');
    const note = comma >= 0 ? amount.slice(comma + 2).trim() : '';
    return [qty ? `${qty} ${name}` : name, note].filter(Boolean).join(', ');
  }
  return amount ? `${amount} ${name}` : name;
}

function subtitleOf(beverageType: string, style: string, volume: string): string {
  const type = BEVERAGE[beverageType] ?? '';
  return [type, style.trim() && style.trim() !== type ? style.trim() : '', volume].filter(Boolean).join(' · ');
}

const named = (lines: IngredientLine[]) => lines.filter((l) => l.name.trim() !== '');

/** A recipe, with what it aims for. `volume` is its batch size as shown, such as "1 gal". */
export function recipeFacts(recipe: Recipe, volume: string): ShareFacts {
  const stats: ShareStat[] = [];
  if (recipe.targetMode === 'abv' && recipe.targetAbv != null) {
    if (recipe.targetOG != null) stats.push({ label: 'OG', value: fmtSG(recipe.targetOG) });
    stats.push({ label: 'ABV', value: fmtPercent(recipe.targetAbv) });
    if (recipe.targetOG != null) stats.push({ label: 'FG', value: `≈ ${fmtSG(recipe.targetOG - recipe.targetAbv / 131.25)}` });
  } else {
    if (recipe.targetOG != null) stats.push({ label: 'OG', value: fmtSG(recipe.targetOG) });
    if (recipe.targetFG != null) stats.push({ label: 'FG', value: fmtSG(recipe.targetFG) });
    if (recipe.targetOG != null && recipe.targetFG != null) stats.push({ label: 'ABV', value: fmtPercent(abv(recipe.targetOG, recipe.targetFG)) });
  }
  const age = fmtAgeFor(recipe.ageFor, true);
  if (age) stats.push({ label: 'Age', value: age });
  return {
    kind: 'recipe',
    name: recipe.name.trim(),
    subtitle: subtitleOf(recipe.beverageType, recipe.style, volume),
    details: [],
    stats,
    ingredients: named(recipe.ingredients).map(ingredientText),
    steps: recipe.steps.map((s) => s.trim()).filter(Boolean),
    notes: recipe.notes.trim(),
    rating: recipe.rating,
  };
}

export interface BatchShareInput {
  batch: Batch;
  volume: string;
  og: number | null;
  /** The gravity now, or the final one. */
  sg: number | null;
  abv: number | null;
  /** Whether sg is the final gravity, so it's shown as FG. */
  final: boolean;
  /** Whether abv is an estimate. */
  estimated: boolean;
  /** When it was first bottled, if it has been. */
  bottled: string | null;
  /** The recipe it was started from, if any. */
  recipeName: string | null;
  /** Steps to include: the recipe's, when it came from one. */
  steps: string[];
}

/** A batch, with its real results: what it was measured at, when it was started and bottled. */
export function batchFacts(input: BatchShareInput): ShareFacts {
  const { batch } = input;
  const stats: ShareStat[] = [];
  if (input.og != null) stats.push({ label: 'OG', value: fmtSG(input.og) });
  if (input.sg != null && input.sg !== input.og) stats.push({ label: input.final ? 'FG' : 'Gravity', value: fmtSG(input.sg) });
  if (input.abv != null) stats.push({ label: input.final ? 'ABV' : 'ABV so far', value: `${input.estimated ? '≈ ' : ''}${fmtPercent(input.abv)}` });
  const details: string[] = [];
  const dates = [batch.status === 'planned' ? '' : `Started ${fmtDate(batch.startDate)}`, input.bottled ? `Bottled ${fmtDate(input.bottled)}` : ''].filter(Boolean);
  if (dates.length) details.push(dates.join(' · '));
  if (input.recipeName && input.recipeName.trim() !== batch.name.trim()) details.push(`From the recipe ${input.recipeName.trim()}`);
  return {
    kind: 'batch',
    name: batch.name.trim(),
    subtitle: subtitleOf(batch.beverageType, batch.style, input.volume),
    details,
    stats,
    ingredients: named(batch.ingredients).map(ingredientText),
    steps: input.steps.map((s) => s.trim()).filter(Boolean),
    notes: batch.notes.trim(),
    rating: batch.rating,
  };
}

/** The stats on one line, as in "OG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo". */
function statsLine(stats: ShareStat[]): string {
  const get = (label: string) => stats.find((s) => s.label === label);
  const parts: string[] = [];
  const og = get('OG');
  const end = get('FG') ?? get('Gravity');
  if (og && end) parts.push(`OG ${og.value} → ${end.label} ${end.value}`);
  else if (og) parts.push(`OG ${og.value}`);
  else if (end) parts.push(`${end.label} ${end.value}`);
  for (const s of stats) {
    if (s.label === 'OG' || s === end) continue;
    if (s.label.startsWith('ABV')) parts.push(`${s.value} ${s.label}`);
    else parts.push(`${s.label} ${s.value}`);
  }
  return parts.join(' · ');
}

/** The recipe or batch as text that pastes well into Reddit, a forum or a message. */
export function shareText(facts: ShareFacts, options: ShareOptions): string {
  const out: string[] = [facts.name];
  if (facts.subtitle) out.push(facts.subtitle);
  out.push(...facts.details);
  const stats = statsLine(facts.stats);
  if (stats) out.push(stats);
  if (options.rating && facts.rating != null) out.push(`Rated ${String(Number(facts.rating.toFixed(1)))}/10`);
  if (facts.ingredients.length) out.push('', 'Ingredients', ...facts.ingredients.map((i) => `- ${i}`));
  if (facts.steps.length) out.push('', 'Steps', ...facts.steps.map((s, i) => `${i + 1}. ${s}`));
  if (options.notes && facts.notes) out.push('', 'Notes', facts.notes);
  out.push('', SITE_LINE);
  return out.join('\n');
}

/** A file name for the card image: "bramble-melomel-brewhive.png". */
export function cardFileName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'recipe'}-brewhive.png`;
}
