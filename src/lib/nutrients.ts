// Staggered nutrients, TOSNA 3.0: Fermaid-O only, worked out from the must's sugar (its Brix), its
// volume and the yeast's nitrogen need, then given in four equal doses at 24, 48 and 72 hours after
// pitching and at the 1/3 sugar break, or day 7 if that comes first. Wine and cider can have Fermaid K
// and DAP in two doses instead (lib/wine.ts has the amounts).

import type { Batch, BatchEvent, IngredientLine, LibraryIngredient, NitrogenNeed } from '../db/types.ts';
import { sgToBrix } from './calc.ts';
import { fmtDateTime, fmtSG } from './format.ts';

/** How much nitrogen (YAN, in ppm) a yeast wants per gram of sugar in a liter: low, medium or high. */
export const NITROGEN_FACTOR: Record<NitrogenNeed, number> = { low: 0.75, medium: 0.9, high: 1.25 };

/** The YAN to aim for, in ppm: the sugar (about Brix × 10 grams a liter) times the yeast's factor. */
export function yanTarget(og: number, need: NitrogenNeed): number {
  return sgToBrix(og) * 10 * NITROGEN_FACTOR[need];
}

/** Grams of Fermaid-O for the whole schedule: Brix × 10 × gallons × factor ÷ 50. */
export function fermaidOGrams(og: number, gallons: number, need: NitrogenNeed): number {
  return Math.max(0, (sgToBrix(og) * 10 * gallons * NITROGEN_FACTOR[need]) / 50);
}

/** The 1/3 sugar break: a third of the way from the OG down to 1.000. */
export function sugarBreak(og: number): number {
  return og - (og - 1) / 3;
}

/** Go-Ferm for rehydrating the yeast: 1.25 g for each gram of yeast, in 20 times its weight of water. */
export function goFerm(yeastGrams: number): { grams: number; waterMl: number } {
  const grams = yeastGrams * 1.25;
  return { grams, waterMl: grams * 20 };
}

/** When each dose is due, in hours after pitching; the fourth is the sugar break, or this at the latest. */
export const DOSE_HOURS = [24, 48, 72, 24 * 7];

/** A local yyyy-mm-ddThh:mm, moved on by some hours. */
export function addHours(local: string, hours: number): string {
  const d = new Date(local.length <= 10 ? `${local}T00:00` : local);
  d.setTime(d.getTime() + hours * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface Dose {
  /** 0 to 3 for the Fermaid-O doses; -1 for Go-Ferm, at pitching. */
  index: number;
  /** Its line; of Fermaid K and DAP, the first one not logged yet. */
  line: IngredientLine;
  /** Everything that goes in with this dose, each with the entry it was logged by. */
  parts: { line: IngredientLine; logged: BatchEvent | null }[];
  /** When it's due: a time, the sugar break's reading, or day 7 for the last. */
  dueAt: string;
  /** The last dose: due at this gravity, if it gets there before day 7. */
  atGravity: number | null;
  /** The last dose: the sugar break was reached, by this reading. */
  breakReading: BatchEvent | null;
  /** Logged on the timeline, by this entry (all of it, when it has two parts). */
  logged: BatchEvent | null;
  state: 'logged' | 'due' | 'upcoming';
}

/** The plan's doses, with what's logged, what's due and what's next. Doses whose line is gone are left out. */
export function dosesOf(batch: Batch, timeline: BatchEvent[], now: string): Dose[] {
  const plan = batch.nutrientPlan;
  if (!plan) return [];
  const live = timeline.filter((e) => !e.deletedAt);
  const breakSg = sugarBreak(plan.og);
  // The first reading at or below the break, after pitching.
  const breakReading =
    live
      .filter((e) => e.type === 'gravity' && !e.og && e.value != null && e.value <= breakSg + 0.0005 && e.date >= plan.pitchedAt)
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const doses: Dose[] = [];
  const loggedFor = (id: string) => live.find((e) => e.type === 'ingredient' && e.ingredientLineId === id) ?? null;
  // Go-Ferm first: the yeast is rehydrated in it when it's pitched.
  const goFermLine = plan.goFermLineId ? batch.ingredients.find((l) => l.id === plan.goFermLineId) : undefined;
  if (goFermLine) {
    const logged = loggedFor(goFermLine.id);
    doses.push({ index: -1, line: goFermLine, parts: [{ line: goFermLine, logged }], dueAt: plan.pitchedAt, atGravity: null, breakReading: null, logged, state: logged ? 'logged' : plan.pitchedAt <= now ? 'due' : 'upcoming' });
  }
  plan.lineIds.forEach((id, index) => {
    // Fermaid K and its DAP are one dose. A line taken off the list is left out.
    const parts = [id, plan.dapLineIds?.[index]].flatMap((lineId) => {
      const line = lineId ? batch.ingredients.find((l) => l.id === lineId) : undefined;
      return line ? [{ line, logged: loggedFor(line.id) }] : [];
    });
    if (parts.length === 0) return;
    const last = index === plan.lineIds.length - 1;
    const byTime = addHours(plan.pitchedAt, DOSE_HOURS[last && plan.mix === 'kdap' ? DOSE_HOURS.length - 1 : Math.min(index, DOSE_HOURS.length - 1)]);
    const dueAt = last && breakReading && breakReading.date < byTime ? breakReading.date : byTime;
    const open = parts.find((p) => !p.logged);
    const logged = open ? null : parts[parts.length - 1].logged;
    const state = logged ? 'logged' : dueAt <= now ? 'due' : 'upcoming';
    doses.push({ index, line: (open ?? parts[0]).line, parts, dueAt, atGravity: last ? breakSg : null, breakReading: last ? breakReading : null, logged, state });
  });
  return doses;
}

/** The dose a line is part of, if any. */
export const doseWith = (doses: Dose[], lineId: string): Dose | undefined => doses.find((d) => d.parts.some((p) => p.line.id === lineId));

/** What's still to go in for a dose: "4.7 g Fermaid K and 3 g DAP". */
export const doseText = (d: Dose): string => (d.parts.filter((p) => !p.logged).length ? d.parts.filter((p) => !p.logged) : d.parts).map((p) => `${p.line.amount} ${p.line.name}`).join(' and ');

/** When a dose is due, or went in: "Due Dec 24, 5:08 PM", or "At 1.070 or below, or Dec 29, 5:08 PM" for the last. */
export function doseWhen(d: Dose): string {
  if (d.logged) return `Added ${fmtDateTime(d.logged.date)}`;
  if (d.breakReading) return `Due: ${fmtSG(d.breakReading.value)} reached the 1/3 sugar break`;
  const due = d.state === 'due';
  if (d.index < 0) return `${due ? 'Due at pitching' : 'At pitching'}, ${fmtDateTime(d.dueAt)}`;
  if (d.atGravity != null && !due) return `At ${fmtSG(d.atGravity)} or below, or ${fmtDateTime(d.dueAt)}`;
  return `${due ? 'Due ' : ''}${fmtDateTime(d.dueAt)}`;
}

/**
 * The next dose to give, due or not: one at a time, so a batch's Coming up stays short. None once
 * they're all in, or when the batch is bottled or archived.
 */
export function nextDose(batch: Batch, doses: Dose[]): Dose | null {
  if (batch.status === 'bottled' || batch.status === 'archived') return null;
  return doses.filter((d) => !d.logged).sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.index - b.index)[0] ?? null;
}

/** How many doses are due now and not logged: the batch list shows "Nutrients due" for these. */
export function dosesDue(batch: Batch, timeline: BatchEvent[], now: string): number {
  if (!batch.nutrientPlan || batch.status === 'archived' || batch.status === 'bottled') return 0;
  return dosesOf(batch, timeline, now).filter((d) => d.state === 'due').length;
}

/** The yeast's nitrogen need: from the batch's yeast in your library, or medium. */
export function nitrogenNeedOf(batch: Batch | null, library: LibraryIngredient[]): NitrogenNeed {
  for (const line of batch?.ingredients ?? []) {
    const item = library.find((i) => i.id === line.ingredientId);
    if (item?.category === 'yeast') return item.nitrogenNeed ?? 'medium';
  }
  return 'medium';
}

/** Grams of yeast in the batch, for Go-Ferm: its yeast lines in grams, or 5 g a packet. */
export function yeastGramsOf(batch: Batch | null, library: LibraryIngredient[]): number | null {
  let grams = 0;
  for (const line of batch?.ingredients ?? []) {
    const item = library.find((i) => i.id === line.ingredientId);
    if (item?.category !== 'yeast') continue;
    const q = Number(line.quantity ?? '');
    if (!(q > 0)) continue;
    if (line.unit === 'g') grams += q;
    else if (line.unit === 'packet' || line.unit === '') grams += q * 5;
  }
  return grams > 0 ? grams : null;
}

/** A plan's grams per dose, as the lines say. */
export function planTotal(batch: Batch): number {
  const plan = batch.nutrientPlan;
  if (!plan) return 0;
  return plan.lineIds.reduce((sum, id) => sum + (Number(batch.ingredients.find((l) => l.id === id)?.quantity ?? 0) || 0), 0);
}

/** A batch on a new start date: a nutrient schedule's pitch time moves by as many days, keeping its time of day. */
export function withStartDate(batch: Batch, startDate: string): Pick<Batch, 'startDate' | 'nutrientPlan'> {
  const plan = batch.nutrientPlan;
  if (!plan || !batch.startDate || startDate === batch.startDate) return { startDate, nutrientPlan: plan };
  const days = Math.round((Date.parse(`${startDate}T00:00Z`) - Date.parse(`${batch.startDate}T00:00Z`)) / 86_400_000);
  return { startDate, nutrientPlan: { ...plan, pitchedAt: addHours(plan.pitchedAt, days * 24) } };
}
