// Reminders: what's due, when, and what ticks them off. Pure functions over reminders, batches and
// their timelines; times are yyyy-mm-ddThh:mm local.

import { REMINDER_KINDS, type Batch, type BatchEvent, type Reminder, type ReminderKind, type ReminderRepeat } from '../db/types.ts';
import { addHours, dosesOf, type Dose } from './nutrients.ts';
import type { BatchAction } from './pendingAction.ts';

/** What a reminder says: its own text, or its kind's ("Take a reading"). */
export function reminderTitle(r: Pick<Reminder, 'kind' | 'text'>): string {
  return r.text.trim() || REMINDER_KINDS.find((k) => r.kind === k.id)?.title || 'Reminder';
}

/** What the reminder suggested after stabilizing says: Done on it asks which of the two it was. */
export const BACKSWEETEN_OR_BOTTLE = 'Backsweeten or bottle';

/** The Bottle reminder suggested after stabilizing, where backsweetening is as much what's due as bottling. */
export function isBacksweetenOrBottle(r: Pick<Reminder, 'kind' | 'text'>): boolean {
  return r.kind === 'bottle' && r.text.trim().toLowerCase() === BACKSWEETEN_OR_BOTTLE.toLowerCase();
}

/** The kind of reminder an entry ticks off, if any: a reading, racking (or moving to Secondary), stabilizing, bottling or a tasting. */
export function kindOfEntry(e: BatchEvent): ReminderKind | null {
  if (e.type === 'gravity' && !e.og) return 'reading';
  if (e.type === 'rack' || (e.type === 'status' && e.toStatus === 'secondary')) return 'rack';
  if (e.type === 'stabilize') return 'stabilize';
  if (e.type === 'status' && e.toStatus === 'bottled') return 'bottle';
  if (e.type === 'tasting') return 'taste';
  return null;
}

/** A local time a number of days from now, at 6 pm: reminders for "in 3 days" land in the evening. */
export function daysAhead(now: string, days: number, hour = 18): string {
  return `${addHours(`${now.slice(0, 10)}T12:00`, days * 24).slice(0, 10)}T${String(hour).padStart(2, '0')}:00`;
}

/** The quick picks for when: tomorrow, in 3 days, a week, two weeks, a month. */
export const WHEN_PICKS: { id: string; label: string; days: number }[] = [
  { id: '1d', label: 'Tomorrow', days: 1 },
  { id: '3d', label: 'In 3 days', days: 3 },
  { id: '1w', label: '1 week', days: 7 },
  { id: '2w', label: '2 weeks', days: 14 },
  { id: '1m', label: '1 month', days: 30 },
];

/** A repeat's next time after this one: the next day, a week on, or the same day next month (the last day, if that month is shorter). */
export function nextTime(dueAt: string, repeat: ReminderRepeat): string {
  // By the calendar, so it keeps its time of day when the clocks change.
  if (repeat === 'daily') return `${addHours(`${dueAt.slice(0, 10)}T12:00`, 24).slice(0, 10)}${dueAt.slice(10)}`;
  if (repeat === 'weekly') return addHours(dueAt, 24 * 7);
  if (repeat !== 'monthly') return dueAt;
  const [y, m, d] = dueAt.slice(0, 10).split('-').map(Number);
  const year = m === 12 ? y + 1 : y;
  const month = m === 12 ? 1 : m + 1;
  const last = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}${dueAt.slice(10)}`;
}

/**
 * Done: a one-off is closed; a repeat moves on to its next time after now, so a monthly tasting
 * that was missed for two months doesn't come due twice.
 */
export function doneNow(r: Reminder, now: string): Reminder {
  if (r.repeat === 'none') return { ...r, doneAt: now };
  let next = nextTime(r.dueAt, r.repeat);
  while (next <= now) next = nextTime(next, r.repeat);
  return { ...r, dueAt: next };
}

/** Snoozed: this many days later, from now if it's due, or from when it's due if that's still to come. */
export function snoozed(r: Reminder, now: string, days: number): Reminder {
  return { ...r, dueAt: addHours(r.dueAt > now ? r.dueAt : now, days * 24) };
}

/** Snooze is for what's due now or soon: today or tomorrow. */
export function canSnooze(r: Reminder, now: string): boolean {
  return r.dueAt.slice(0, 10) <= addHours(`${now.slice(0, 10)}T12:00`, 24).slice(0, 10);
}

/**
 * Reminders an entry ticks off: open ones for its batch, of its kind, due by the end of the day it's
 * logged (for a Backsweetened entry, "Backsweeten or bottle"). Never the one it set itself, such as
 * a first step of stabilizing's reminder for the second.
 */
export function tickedBy(e: BatchEvent, open: Reminder[]): Reminder[] {
  const kind = kindOfEntry(e);
  // Backsweetening ticks off "Backsweeten or bottle", but not a plain Bottle reminder.
  const ticks = (r: Reminder) => (e.type === 'backsweeten' ? isBacksweetenOrBottle(r) : r.kind === kind);
  if (!kind && e.type !== 'backsweeten') return [];
  const endOfDay = `${e.date.slice(0, 10)}T23:59`;
  return open.filter((r) => !r.doneAt && r.batchId === e.batchId && ticks(r) && r.dueAt <= endOfDay && r.id !== e.followUpId);
}

/** A batch's open reminders close when it's bottled or archived: there's nothing left to do for it. */
export function closedBy(e: BatchEvent, open: Reminder[]): Reminder[] {
  if (e.type !== 'status' || (e.toStatus !== 'bottled' && e.toStatus !== 'archived')) return [];
  return open.filter((r) => !r.doneAt && r.batchId === e.batchId);
}

/** One thing in Due: a reminder, or a nutrient dose from a batch's schedule. */
export type DueItem = { kind: 'reminder'; reminder: Reminder; batch: Batch | null; dueAt: string } | { kind: 'dose'; dose: Dose; batch: Batch; dueAt: string };

/** A batch's open reminders, due or not, soonest first. */
export function openReminders(all: Reminder[], batch: Batch): DueItem[] {
  return all
    .filter((r) => !r.doneAt && !r.deletedAt && r.batchId === batch.id)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .map((reminder) => ({ kind: 'reminder', reminder, batch, dueAt: reminder.dueAt }));
}

/** How far ahead Coming up looks. */
export const COMING_UP_DAYS = 7;

/**
 * Everything due now, and coming up in the next week: open reminders, and the doses of nutrient
 * schedules on batches still going (unless nutrient schedules are switched off). Soonest first.
 */
export function dueItems(all: Reminder[], batches: Batch[], timeline: BatchEvent[], now: string, withDoses = true): { due: DueItem[]; comingUp: DueItem[] } {
  const live = batches.filter((b) => !b.deletedAt);
  const items: DueItem[] = [];
  for (const r of all) {
    if (r.doneAt || r.deletedAt) continue;
    const batch = r.batchId ? (live.find((b) => b.id === r.batchId) ?? null) : null;
    if (r.batchId && !batch) continue;
    items.push({ kind: 'reminder', reminder: r, batch, dueAt: r.dueAt });
  }
  for (const batch of live) {
    if (!withDoses || !batch.nutrientPlan || batch.status === 'bottled' || batch.status === 'archived') continue;
    for (const dose of dosesOf(batch, timeline.filter((e) => e.batchId === batch.id), now)) if (dose.state !== 'logged') items.push({ kind: 'dose', dose, batch, dueAt: dose.dueAt });
  }
  items.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const horizon = addHours(now, COMING_UP_DAYS * 24);
  return { due: items.filter((i) => i.dueAt <= now), comingUp: items.filter((i) => i.dueAt > now && i.dueAt <= horizon) };
}

/** How many things are due for a batch, and whether they're all nutrient doses: the batch list's badge. */
export function dueFor(batchId: string, items: DueItem[]): { count: number; onlyDoses: boolean } {
  const mine = items.filter((i) => i.batch?.id === batchId);
  return { count: mine.length, onlyDoses: mine.length > 0 && mine.every((i) => i.kind === 'dose') };
}

/** The badge for a batch: "Nutrients due" when that's all, else "Due" or "2 due". */
export function dueBadge(due: { count: number; onlyDoses: boolean }): string | undefined {
  if (due.count === 0) return undefined;
  if (due.onlyDoses) return 'Nutrients due';
  return due.count === 1 ? 'Due' : `${due.count} due`;
}

/** A reminder worth suggesting after an entry: what, in how many days, and how to say it. */
export interface Suggestion {
  kind: ReminderKind;
  days: number;
  repeat?: ReminderRepeat;
  /** Its own words, where the kind's title isn't enough ("Check for refermentation"). */
  text?: string;
  /** The prompt: "Take another reading in 3 days?" */
  prompt: string;
}

const isOak = (name: string) => /\boak\b/i.test(name);

/**
 * What to suggest after an entry, if anything, from the usual mead timings: another reading while
 * it's still dropping, racking once it's steady, tasting what went in for flavor, and so on. Nothing
 * when the batch already has an open reminder of that kind.
 */
export function suggestAfter(entry: BatchEvent, batch: Batch, timeline: BatchEvent[], open: Reminder[]): Suggestion | null {
  const s = suggestion(entry, batch, timeline);
  if (!s) return null;
  if (open.some((r) => !r.doneAt && !r.deletedAt && r.batchId === batch.id && r.kind === s.kind)) return null;
  return s;
}

/** The suggestion for an entry, whatever reminders there are: for Remind me… on an entry. */
export function suggestion(entry: BatchEvent, batch: Batch, timeline: BatchEvent[]): Suggestion | null {
  const status = entry.type === 'status' ? entry.toStatus : null;
  // Pitched, or moved to Primary: the first reading, unless a nutrient schedule is already keeping watch.
  if ((entry.type === 'pitch' || status === 'primary') && !batch.nutrientPlan) return { kind: 'reading', days: 3, prompt: 'Take a reading in 3 days?' };
  if (entry.type === 'gravity' && !entry.og && entry.value != null && batch.status === 'primary') {
    const before = timeline
      .filter((e) => e.id !== entry.id && !e.deletedAt && e.type === 'gravity' && e.value != null && e.date < entry.date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!before || before.value == null) return { kind: 'reading', days: 3, prompt: 'Take another reading in 3 days?' };
    const days = (Date.parse(entry.date) - Date.parse(before.date)) / 86_400_000;
    // The same a few days apart: done fermenting.
    if (Math.abs(entry.value - before.value) <= 0.001 && days >= 2) return { kind: 'rack', days: 7, prompt: 'Fermentation looks done. Rack in a week?' };
    if (entry.value < before.value) return { kind: 'reading', days: 3, prompt: 'Take another reading in 3 days?' };
    return null;
  }
  if (status === 'secondary' || (entry.type === 'rack' && batch.status === 'secondary')) return { kind: 'reading', days: 28, text: 'Check it', prompt: 'Check it in 4 weeks?' };
  if (entry.type === 'ingredient' && entry.ingredient) {
    if (isOak(entry.ingredient)) return { kind: 'taste', days: 14, text: 'Taste the oak', prompt: 'Taste the oak in 2 weeks?' };
    const line = batch.ingredients.find((l) => l.id === entry.ingredientLineId);
    if ((line?.stage ?? (batch.status === 'secondary' ? 'secondary' : 'primary')) === 'secondary') return { kind: 'taste', days: 7, prompt: `Taste in a week, to see how the ${entry.ingredient.toLowerCase()} is coming through?` };
    return null;
  }
  // The first of two steps has its own reminder for the second: the next suggestion waits for that.
  if (entry.type === 'stabilize' && entry.stabilizeStep === 1) return null;
  if (entry.type === 'stabilize') return { kind: 'bottle', days: 1, text: BACKSWEETEN_OR_BOTTLE, prompt: 'Backsweeten or bottle tomorrow, once the sorbate has worked?' };
  if (entry.type === 'backsweeten') return { kind: 'reading', days: 14, text: 'Check for refermentation', prompt: 'Check for refermentation in 2 weeks?' };
  if (status === 'aging') return { kind: 'taste', days: 30, repeat: 'monthly', prompt: 'Taste it monthly while it ages?' };
  if (status === 'bottled') {
    const primed = timeline.some((e) => !e.deletedAt && e.type === 'carbonate' && e.carbMethod === 'natural');
    return primed ? { kind: 'taste', days: 14, text: "Check a bottle's fizz", prompt: "Check a bottle's fizz in 2 weeks?" } : { kind: 'taste', days: 90, text: 'Try a bottle', prompt: 'Try a bottle in 3 months?' };
  }
  return null;
}

/**
 * What Done does for an item: open its entry (for a batch), or tick it off. A batch that's been split
 * has nothing left to log, so its reminders just tick off.
 */
export function actionFor(item: DueItem): BatchAction | null {
  if (item.kind === 'dose') return { kind: 'dose', lineId: item.dose.line.id };
  const { reminder, batch } = item;
  if (!batch || batch.status === 'split' || reminder.kind === 'other') return null;
  return isBacksweetenOrBottle(reminder) ? { kind: 'finish' } : { kind: reminder.kind };
}
