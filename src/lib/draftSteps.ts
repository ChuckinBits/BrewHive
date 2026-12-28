// Drafting a recipe's steps from a batch's timeline: what was done, in order. The recipe's ingredient list
// has the amounts, so the steps leave them out. Later days vary from brew to brew, so they're written only
// when asked for, except for additions made on several days ("Add Fermaid O on days 2 and 4"): the steps
// are the only place a recipe keeps that schedule. Readings, tastings and moves are left out; notes only
// when asked for.

import type { Batch, BatchEvent, IngredientLine } from '../db/types.ts';
import { daysBetween } from './calc.ts';
import { stageOf } from './stages.ts';

export interface DraftOptions {
  /** Include note entries, and the notes written on other entries. */
  notes: boolean;
  /** Start each step after day 1 with its day. Without it, only additions made on several days say theirs. */
  days?: boolean;
  /** The recipe's ingredients, which have the amounts. The batch's, unless the recipe will differ. */
  listed?: Pick<IngredientLine, 'name'>[];
  /** Each ingredient entry's category, from your ingredients (yeast is pitched, the rest added). */
  categoryOf?: (event: BatchEvent) => string | undefined;
}

/** What an entry asks you to do, or null for entries that aren't steps. */
function action(e: BatchEvent, opts: DraftOptions, listed: boolean): string | null {
  switch (e.type) {
    case 'ingredient': {
      const what = (e.ingredient ?? '').trim();
      if (!what) return null;
      const amount = listed ? '' : (e.amount ?? '').trim();
      return `${opts.categoryOf?.(e) === 'yeast' ? 'Pitch' : 'Add'} ${what}${amount ? ` (${amount})` : ''}`;
    }
    case 'pitch':
      return 'Pitch the yeast';
    case 'nutrient':
      return 'Add nutrients';
    case 'feeding':
      return 'Step feed';
    case 'rack':
      return 'Rack';
    case 'stabilize':
      return e.method ? `Stabilize (${e.method.toLowerCase()})` : 'Stabilize';
    case 'backsweeten':
      return 'Backsweeten';
    case 'carbonate':
      return 'Carbonate';
    case 'press':
      return 'Press off the skins';
    case 'malolactic':
      return e.mlf === 'finished' ? null : 'Start malolactic fermentation';
    case 'fining':
      return 'Fine';
    case 'status':
      if (e.toStatus === 'secondary') return 'Move to secondary';
      if (e.toStatus === 'aging') return 'Move to aging';
      if (e.toStatus === 'bottled') return 'Bottle';
      return null;
    case 'note':
      return opts.notes && e.note.trim() ? e.note.trim() : null;
    default:
      return null;
  }
}

/** "A, B and C". */
const joinAnd = (items: (string | number)[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** Additions, which are one step with a schedule when made on several days. Anything else is a step each time. */
const REPEATS = new Set(['ingredient', 'nutrient', 'feeding']);

interface Step {
  key: string;
  /** The ingredient and its stage, the same for additions written with different amounts. */
  of: string;
  text: string;
  days: number[];
  notes: { day: number; note: string }[];
  /** The ingredients of a plain addition, which others made the same day can join. */
  adds?: string[];
}

/**
 * The steps, oldest first. Amounts are left to the recipe's ingredient list, and written only for
 * additions that aren't on it. Additions made once, on the same day, are one step; one made on several
 * days says which: "Add Fermaid O on days 2, 3, 4 and 7."
 */
export function draftSteps(batch: Pick<Batch, 'startDate' | 'ingredients'>, events: BatchEvent[], opts: DraftOptions): string[] {
  const steps: Step[] = [];
  const nameOf = (x: { name: string }) => x.name.trim().toLowerCase();
  const listed = new Set((opts.listed ?? batch.ingredients).map(nameOf));
  const sorted = events.filter((e) => !e.deletedAt).slice().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  for (const e of sorted) {
    const name = (e.ingredient ?? '').trim().toLowerCase();
    // The batch's line for it: the one it was logged from, or one with the same name.
    const line = e.type === 'ingredient' ? (batch.ingredients.find((l) => l.id === e.ingredientLineId) ?? batch.ingredients.find((l) => nameOf(l) === name)) : undefined;
    const text = action(e, opts, listed.has(name) || (!!line && listed.has(nameOf(line))));
    if (!text) continue;
    const day = daysBetween(batch.startDate, e.date) + 1;
    const stage = line ? stageOf(line) : '';
    const key = `${text}|${stage}`;
    let step = steps.find((s) => s.key === key && (REPEATS.has(e.type) || s.days.includes(day)));
    if (!step) steps.push((step = { key, of: `${name}|${stage}`, text, days: [], notes: [], adds: e.type === 'ingredient' && text.startsWith('Add ') ? [text.slice(4)] : undefined }));
    if (!step.days.includes(day)) step.days.push(day);
    const note = opts.notes && e.type !== 'note' && e.type !== 'status' ? e.note.trim() : '';
    if (note) step.notes.push({ day, note });
  }
  // Made on several days: as one step, or as a few with different amounts.
  const repeated = (s: Step) => s.days.length > 1 || (!!s.adds && steps.some((o) => o !== s && o.of === s.of && o.days[0] !== s.days[0]));
  const plain = (s: Step) => s.adds && s.notes.length === 0 && !repeated(s);
  const out: Step[] = [];
  for (const s of steps) {
    const joinWith = plain(s) ? out.find((o) => plain(o) && o.days[0] === s.days[0]) : undefined;
    if (joinWith) joinWith.adds!.push(...s.adds!);
    else out.push(s);
  }
  return out.map((s) => {
    const many = s.days.length > 1;
    const notes = s.notes.map((n) => (many ? `day ${n.day}: ${n.note}` : n.note)).join('; ');
    const what = s.adds ? `Add ${joinAnd(s.adds)}` : s.text;
    const on = !opts.days && repeated(s) ? ` on ${many ? 'days' : 'day'} ${joinAnd(s.days)}` : '';
    const lead = opts.days && (many || s.days[0] !== 1) ? `${many ? 'Days' : 'Day'} ${joinAnd(s.days)}: ` : '';
    return `${lead}${what}${on}${notes ? ` (${notes})` : ''}.`.replace(/\.\.$/, '.');
  });
}
