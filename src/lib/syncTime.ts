// How long a synced account can still send changes. Its days are the server's, in UTC.

import { fmtDateShort, plural } from './format.ts';

const DAY = 86_400_000;
/** From this many days on, the folded card says how many are left. */
export const SOON_DAYS = 30;
/** How long the synced copy is kept at least, after the time runs out. */
const KEPT_DAYS = 90;

const utcDay = (at: number) => Math.floor(at / DAY);

/** Days after today, up to and with the last one: 0 on that day, and below 0 once it's over. */
export const daysLeft = (until: string, now = Date.now()): number => utcDay(Date.parse(until)) - utcDay(now);

/** Such as "23 days, until Jan 21, 2027". `until` is the last day, or '' for no end. */
export function timeLeftText(until: string, now = Date.now()): string {
  if (!until) return 'No end date';
  const days = daysLeft(until, now);
  return days > 0 ? `${plural(days, 'day')}, until ${fmtDateShort(until)}` : `Today is the last day, ${fmtDateShort(until)}`;
}

/** The day the synced copy is kept until, at least. */
export const keptUntil = (until: string): string => new Date(Date.parse(until) + KEPT_DAYS * DAY).toISOString().slice(0, 10);
