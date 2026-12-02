// Reminders: what's due, when, and what ticks them off. Pure functions over reminders, batches and
// their timelines; times are yyyy-mm-ddThh:mm local.

import { REMINDER_KINDS, type Batch, type BatchEvent, type Reminder, type ReminderKind, type ReminderRepeat } from '../db/types.ts';
import { addHours, dosesOf, type Dose } from './nutrients.ts';

/** What a reminder says: its own text, or its kind's ("Take a reading"). */
export function reminderTitle(r: Pick<Reminder, 'kind' | 'text'>): string {
  return r.text.trim() || REMINDER_KINDS.find((k) => r.kind === k.id)?.title || 'Reminder';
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

/** A repeat's next time after this one: a week on, or the same day next month (the last day, if that month is shorter). */
export function nextTime(dueAt: string, repeat: ReminderRepeat): string {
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

/** Snoozed: due again this many days from now, at the same time of day. */
export function snoozed(r: Reminder, now: string, days: number): Reminder {
  return { ...r, dueAt: addHours(now, days * 24) };
}

/** Reminders an entry ticks off: open ones for its batch, of its kind, due by the end of the day it's logged. */
export function tickedBy(e: BatchEvent, open: Reminder[]): Reminder[] {
  const kind = kindOfEntry(e);
  if (!kind) return [];
  const endOfDay = `${e.date.slice(0, 10)}T23:59`;
  return open.filter((r) => !r.doneAt && r.batchId === e.batchId && r.kind === kind && r.dueAt <= endOfDay);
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
 * schedules on batches still going. Soonest first.
 */
export function dueItems(all: Reminder[], batches: Batch[], timeline: BatchEvent[], now: string): { due: DueItem[]; comingUp: DueItem[] } {
  const live = batches.filter((b) => !b.deletedAt);
  const items: DueItem[] = [];
  for (const r of all) {
    if (r.doneAt || r.deletedAt) continue;
    const batch = r.batchId ? (live.find((b) => b.id === r.batchId) ?? null) : null;
    if (r.batchId && !batch) continue;
    items.push({ kind: 'reminder', reminder: r, batch, dueAt: r.dueAt });
  }
  for (const batch of live) {
    if (!batch.nutrientPlan || batch.status === 'bottled' || batch.status === 'archived') continue;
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
