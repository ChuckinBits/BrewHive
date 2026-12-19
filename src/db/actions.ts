// Writes that touch more than one record.

import { batches, events, reminders, syncOgEntry } from './store.ts';
import type { Batch, BatchStatus, VesselFill } from './types.ts';
import { fillsOf, normalizeFills, volumeAfterRack } from '../lib/equipment.ts';
import { planReviewEntry, planStatusEntry } from '../lib/batch.ts';
import { newId, nowLocal } from '../lib/format.ts';
import { addHours } from '../lib/nutrients.ts';
import { planSplit, splitReminders, subBatchesOf, unsplitReminders, type SplitPart } from '../lib/split.ts';

/**
 * Moves a batch to a new stage and records it on the timeline, keeping at
 * most one automatic stage entry per day (see planStatusEntry).
 */
/** Moves a batch to a stage, with a stage entry on the timeline dated `date` (now, unless given). */
export async function changeStatus(batch: Batch, to: BatchStatus, patch: Partial<Batch> = {}, date = nowLocal()): Promise<void> {
  if (to === batch.status) return;
  const saved = await batches.save({ ...batch, ...startedPatch(batch, to, date), ...backToPlannedPatch(batch, to), ...patch, status: to });
  if (saved.startDate !== batch.startDate) await syncOgEntry(saved, batch.startDate);
  await recordStatusEntry(batch.id, batch.status, to, date);
}

/** The stages a planned batch has started by. */
const STARTED: BatchStatus[] = ['primary', 'secondary', 'aging', 'bottled'];

/**
 * A planned batch moving on to a fermenting stage started then, whatever date was planned: its start
 * date becomes that day, and a nutrient schedule nothing's been logged from counts from then.
 */
export function startedPatch(batch: Batch, to: BatchStatus, date: string): Partial<Batch> {
  if (batch.status !== 'planned' || !STARTED.includes(to)) return {};
  return {
    ...withStartDate(batch, date.slice(0, 10)),
    ...(batch.nutrientPlan ? { nutrientPlan: { ...batch.nutrientPlan, pitchedAt: date.slice(0, 16) } } : {}),
    // Remembered, so going back to Planned puts them back.
    plannedStart: { startDate: batch.startDate, pitchedAt: batch.nutrientPlan?.pitchedAt ?? null },
  };
}

/**
 * Back to Planned (the Planned button, or removing the entry that started it): the planned start
 * date and pitch time come back, as remembered when it started. Without them, the dates stay.
 */
export function backToPlannedPatch(batch: Batch, to: BatchStatus): Partial<Batch> {
  const planned = batch.plannedStart;
  if (to !== 'planned' || batch.status === 'planned' || !planned) return {};
  const plan = batch.nutrientPlan;
  return {
    startDate: planned.startDate,
    ...(plan ? { nutrientPlan: { ...plan, pitchedAt: planned.pitchedAt ?? withStartDate(batch, planned.startDate).nutrientPlan!.pitchedAt } } : {}),
    plannedStart: null,
  };
}

/** A batch on a new start date: a nutrient schedule's pitch time moves by as many days, keeping its time of day. */
export function withStartDate(batch: Batch, startDate: string): Pick<Batch, 'startDate' | 'nutrientPlan'> {
  const plan = batch.nutrientPlan;
  if (!plan || !batch.startDate || startDate === batch.startDate) return { startDate, nutrientPlan: plan };
  const days = Math.round((Date.parse(`${startDate}T00:00Z`) - Date.parse(`${batch.startDate}T00:00Z`)) / 86_400_000);
  return { startDate, nutrientPlan: { ...plan, pitchedAt: addHours(plan.pitchedAt, days * 24) } };
}

/**
 * Racks the batch into a vessel (or out of tracking, with null): a Racked entry that records where
 * it went and where it came from, and the batch's vessel follows.
 */
export async function rackInto(batchId: string, fills: VesselFill[], date = nowLocal(), note = '', keepVolume = true): Promise<void> {
  // Read fresh: racking is offered right after a stage change, which saved the batch.
  const batch = await batches.get(batchId);
  if (!batch) return;
  const vessels = normalizeFills(fills);
  await events.save({ batchId, type: 'rack', date, value: null, note, vessels, fromVessels: fillsOf(batch), fromVolumeL: batch.volumeL });
  await batches.save(withVessels(batch, vessels, keepVolume ? batch.volumeL : undefined));
}

/**
 * The batch in these vessels. Several with amounts that add up differently change its volume
 * (racking losses) unless `volumeL` is given: the volume it keeps.
 */
export function withVessels(batch: Batch, vessels: VesselFill[], volumeL: number | null = volumeAfterRack(vessels, batch)): Batch {
  const { vesselId: _older, ...rest } = batch;
  return { ...rest, vessels, volumeL };
}

/**
 * Splits a batch into sub-batches, one per part, from `date` on (the racking that put it in their
 * vessels). The batch becomes Split; each sub-batch is a batch of its own in its vessel.
 */
export async function splitBatch(parentId: string, parts: SplitPart[], date: string): Promise<Batch[]> {
  const parent = await batches.get(parentId);
  if (!parent) return [];
  const plan = planSplit(parent, parts, date, newId);
  const saved: Batch[] = [];
  for (const child of plan.children) saved.push(await batches.save(child));
  await batches.save(plan.parent);
  // Its open reminders move to the sub-batches, a copy for each.
  const moved = splitReminders(parent.id, saved.map((c) => c.id), await reminders.list());
  for (const r of moved.copies) await reminders.save(r);
  for (const id of moved.remove) await reminders.remove(id);
  return saved;
}

/** Undoes a split nothing has happened in since: the sub-batches go, and the batch carries on in their vessels. */
export async function undoSplit(parentId: string): Promise<void> {
  const parent = await batches.get(parentId);
  if (!parent || parent.status !== 'split') return;
  const children = subBatchesOf(parent, await batches.list());
  // The reminders the split copied to them come back to the batch, once each.
  const moved = unsplitReminders(parent.id, children.map((c) => c.id), await reminders.list());
  for (const r of moved.back) await reminders.save(r);
  for (const id of moved.remove) await reminders.remove(id);
  for (const child of children) await batches.remove(child.id);
  const { splitAt: _s, statusBeforeSplit, ...rest } = parent;
  await batches.save({ ...rest, status: statusBeforeSplit ?? 'secondary', vessels: children.flatMap((c) => fillsOf(c).map((f) => ({ vesselId: f.vesselId, volumeL: c.volumeL }))) });
}

/** Archives a batch, remembering its stage so it can be unarchived. */
export async function archiveBatch(batch: Batch): Promise<void> {
  if (batch.status === 'archived') return;
  await changeStatus(batch, 'archived', { statusBeforeArchive: batch.status });
}

/** Puts an archived batch back in the stage it was in before. Batches without one go back to Bottled. */
export async function unarchiveBatch(batch: Batch): Promise<void> {
  if (batch.status !== 'archived') return;
  const back = batch.statusBeforeArchive && batch.statusBeforeArchive !== 'archived' ? batch.statusBeforeArchive : 'bottled';
  await changeStatus(batch, back, { statusBeforeArchive: null });
}

/** Records a stage change on the timeline, following the one-automatic-entry-per-day rule. */
export async function recordStatusEntry(batchId: string, from: BatchStatus, to: BatchStatus, date = nowLocal()): Promise<void> {
  const timeline = (await events.list()).filter((e) => e.batchId === batchId);
  const plan = planStatusEntry(timeline, from, to, date);
  if (plan.action === 'add') {
    await events.save({ batchId, ...plan.entry });
  } else if (plan.action === 'replace') {
    const entry = timeline.find((e) => e.id === plan.id);
    if (entry) await events.save({ ...entry, toStatus: plan.toStatus, date: plan.date });
  } else if (plan.action === 'remove') {
    await events.remove(plan.id);
  }
}

/**
 * Sets the batch rating by hand and records it on the timeline, keeping at most
 * one automatic "Batch rating" entry per day (see planReviewEntry).
 */
export async function setBatchRating(batch: Batch, rating: number | null): Promise<void> {
  await batches.save({ ...batch, rating });
  const timeline = (await events.list()).filter((e) => e.batchId === batch.id);
  const now = nowLocal();
  const plan = planReviewEntry(timeline, rating, now);
  if (plan.action === 'add') {
    await events.save({ batchId: batch.id, type: 'review', date: now, value: null, note: '', rating: plan.rating, auto: true });
  } else if (plan.action === 'update') {
    const entry = timeline.find((e) => e.id === plan.id);
    if (entry) await events.save({ ...entry, rating: plan.rating, date: now });
  } else if (plan.action === 'remove') {
    await events.remove(plan.id);
  }
}
