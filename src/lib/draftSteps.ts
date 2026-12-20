// Drafting a recipe's steps from a batch's timeline: what was done, in order, by day. The same step on
// several days becomes one ("Days 2 and 4: Add Fermaid O, 1.5 g"). Readings, tastings and moves are left
// out; notes only when asked for.

import type { Batch, BatchEvent } from '../db/types.ts';
import { daysBetween } from './calc.ts';

export interface DraftOptions {
  /** Include note entries, and the notes written on other entries. */
  notes: boolean;
  /** Each ingredient entry's category, from your ingredients (yeast is pitched, the rest added). */
  categoryOf?: (event: BatchEvent) => string | undefined;
}

/** What an entry asks you to do, or null for entries that aren't steps. */
function action(e: BatchEvent, opts: DraftOptions): string | null {
  const amount = (e.amount ?? '').trim();
  const withAmount = (s: string) => (amount ? `${s}, ${amount}` : s);
  switch (e.type) {
    case 'ingredient': {
      const what = (e.ingredient ?? '').trim();
      if (!what) return null;
      if (opts.categoryOf?.(e) === 'yeast') return withAmount(`Pitch ${what}`);
      return withAmount(`Add ${what}`);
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

function dayList(days: number[]): string {
  if (days.length === 1) return `Day ${days[0]}`;
  return `Days ${days.slice(0, -1).join(', ')} and ${days.at(-1)}`;
}

/** "A, B and C". */
const joinAnd = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/**
 * The steps, oldest first, each starting with the day or days it was done on. Additions made once,
 * on the same day, are one step: "Day 1: Add Clover honey (3 lb), Spring water (1 gal) and Blackberries (2 lb)."
 */
export function draftSteps(batch: Pick<Batch, 'startDate'>, events: BatchEvent[], opts: DraftOptions): string[] {
  const groups = new Map<string, { days: number[]; add?: { what: string; amount: string } }>();
  const sorted = events.filter((e) => !e.deletedAt).slice().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  for (const e of sorted) {
    let text = action(e, opts);
    if (!text) continue;
    const note = opts.notes && e.type !== 'note' && e.type !== 'status' ? e.note.trim() : '';
    if (note) text = `${text} (${note})`;
    const day = daysBetween(batch.startDate, e.date) + 1;
    const group = groups.get(text) ?? { days: [] };
    if (!group.days.includes(day)) group.days.push(day);
    // A plain addition, which can join others made the same day.
    if (e.type === 'ingredient' && !note && text.startsWith('Add ')) group.add = { what: (e.ingredient ?? '').trim(), amount: (e.amount ?? '').trim() };
    groups.set(text, group);
  }
  const out: { days: number[]; text: string; adds?: { what: string; amount: string }[] }[] = [];
  for (const [text, group] of groups) {
    const once = group.add && group.days.length === 1;
    const joinWith = once ? out.find((o) => o.adds && o.days[0] === group.days[0]) : undefined;
    if (joinWith && group.add) joinWith.adds!.push(group.add);
    else out.push({ days: group.days, text, adds: once && group.add ? [group.add] : undefined });
  }
  return out.map((o) => {
    const text = o.adds && o.adds.length > 1 ? `Add ${joinAnd(o.adds.map((a) => (a.amount ? `${a.what} (${a.amount})` : a.what)))}` : o.text;
    return `${dayList(o.days)}: ${text}.`.replace(/\.\.$/, '.');
  });
}
