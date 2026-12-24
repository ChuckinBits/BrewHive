// A batch's stats: how long it spent in each stage, how long to the final gravity and to bottles,
// how fast it fermented, and when it was racked. All of it comes from the timeline.

import type { Batch, BatchEvent, BatchStatus } from '../db/types.ts';
import { analyzeGravity, chartPoints, finalReading, type GravityPoint } from './batch.ts';
import { daysBetween } from './calc.ts';
import { stageBeforeFirstChange, stageOfEntry } from './stages.ts';

/** The stages with a length. A batch stays bottled, so that's counted on its own. */
export type TimedStage = 'primary' | 'secondary' | 'aging';
const ORDER: BatchStatus[] = ['primary', 'secondary', 'aging', 'bottled'];
const rank = (s: BatchStatus) => ORDER.indexOf(s);

/** A stretch of time in one stage. */
export interface StageSpan {
  stage: TimedStage;
  /** yyyy-mm-dd */
  from: string;
  /** yyyy-mm-dd, or null while the batch is still in it. */
  to: string | null;
  days: number;
  /**
   * The stage the timeline is missing the move to, when it says the batch went on from here but not
   * when: this stretch covers `stage` and what came after it.
   */
  missing?: BatchStatus;
}

export interface BatchStats {
  /** In order, oldest first. A stage gone back to has a span each time. */
  spans: StageSpan[];
  /** Days from the start to bottling, to the end (split or archived), or to today. */
  days: number;
  until: 'today' | 'bottled' | 'split' | 'archived';
  /** Days since it was first bottled, once it's bottled and the timeline says when. */
  bottledDays: number | null;
  /** Days from the start to the final gravity reading. */
  daysToFG: number | null;
  /** Points a day, from the OG to the final (or latest) reading. Null with fewer than two stretches between readings while it's fermenting, as it's the rate now. */
  averageRate: number | null;
  /** The fastest stretch between two readings, points a day. */
  fastestRate: number | null;
  /** Times racked, and when last (yyyy-mm-dd). */
  rackings: number;
  lastRacked: string | null;
}

const day = (date: string) => date.slice(0, 10);

/** The stage a batch is in, or was in when it was archived or split. */
function stageNow(batch: Batch): BatchStatus {
  if (batch.status === 'archived') return batch.statusBeforeArchive ?? 'bottled';
  if (batch.status === 'split') return batch.statusBeforeSplit ?? 'primary';
  return batch.status;
}

/**
 * The stats of a batch as of `today` (yyyy-mm-dd), from its whole timeline (for a sub-batch, with the
 * history it shares). Null for a batch that hasn't started.
 */
export function batchStats(batch: Batch, events: BatchEvent[], today: string): BatchStats | null {
  const start = day(batch.startDate);
  if (batch.status === 'planned' || !start || start > today) return null;
  const live = events
    .filter((e) => !e.deletedAt && day(e.date) <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  // Archiving and splitting aren't stages: a batch unarchived was in its stage all along.
  const changes = live.flatMap((e) => {
    const to = stageOfEntry(e);
    return to && ORDER.includes(to) && e.fromStatus !== 'archived' ? [{ e, to, date: day(e.date) < start ? start : day(e.date) }] : [];
  });

  const now = stageNow(batch);
  const archivedOn = batch.status === 'archived' ? live.filter((e) => stageOfEntry(e) === 'archived').pop()?.date : undefined;
  const end = batch.status === 'split' && batch.splitAt ? day(batch.splitAt) : archivedOn ? day(archivedOn) : today;

  // Each stretch as it comes, bottled ones too. `missing` is set when the next change (or the stage
  // it's in now) says the batch had already moved on from the stage the stretch started in.
  const runs: { stage: BatchStatus; from: string; to: string | null; missing?: BatchStatus }[] = [{ stage: 'primary', from: start, to: null }];
  const movedOn = (was: BatchStatus | undefined) => {
    const run = runs[runs.length - 1];
    if (was && rank(was) > rank(run.stage)) run.missing = ORDER[rank(run.stage) + 1];
  };
  changes.forEach(({ e, to, date }, i) => {
    const run = runs[runs.length - 1];
    // A first change that doesn't say where the batch was, such as one logged as Bottled from the
    // start, leaves what came before unknown, unless it can only have been Primary.
    if (i === 0) movedOn(e.fromStatus && e.fromStatus !== to ? stageBeforeFirstChange(e) : ORDER[rank(to) - 1]);
    else if (e.fromStatus !== 'bottled') movedOn(e.fromStatus);
    if (to === run.stage) return;
    run.to = date;
    runs.push({ stage: to, from: date, to: null });
  });
  movedOn(now);

  // Bottled: from the first bottling since it was last anything else.
  const last = runs[runs.length - 1];
  const bottledOn = last.stage === 'bottled' ? last.from : null;
  const ongoing = end === today && batch.status !== 'archived' && batch.status !== 'split' && now !== 'bottled';
  const spans = runs
    .filter((r): r is typeof r & { stage: TimedStage } => r.stage !== 'bottled')
    .map((r): StageSpan => {
      const to = r.to ?? (ongoing ? null : end);
      return { stage: r.stage, from: r.from, to, days: daysBetween(r.from, to ?? end), ...(r.missing ? { missing: r.missing } : {}) };
    })
    // Passed straight through, such as Primary to Aging by way of Secondary on the same day.
    .filter((s, _, all) => s.days > 0 || s.to === null || all.length === 1);

  const final = finalReading(live);
  const points = chartPoints(batch, live).filter((p) => !final || p.date <= final.date);
  const { average, fastest } = rates(batch, live, points);
  const rackings = live.filter((e) => e.type === 'rack');

  return {
    spans,
    days: daysBetween(start, bottledOn ?? end),
    until: bottledOn ? 'bottled' : batch.status === 'split' ? 'split' : archivedOn ? 'archived' : 'today',
    bottledDays: bottledOn ? daysBetween(bottledOn, today) : null,
    daysToFG: final ? daysBetween(start, final.date) : null,
    averageRate: points.length > 2 || (final && points.length > 1) ? average : null,
    fastestRate: points.length > 2 ? fastest : null,
    rackings: rackings.length,
    lastRacked: rackings.length ? day(rackings[rackings.length - 1].date) : null,
  };
}

const daysOf = (a: GravityPoint, b: GravityPoint) => {
  const ms = (d: string) => new Date(d.length === 10 ? `${d}T00:00` : d).getTime();
  return (ms(b.date) - ms(a.date)) / 86_400_000;
};

/** Readings closer together than this say too little about the speed: a wobble of a point looks fast. */
const SHORTEST_STRETCH = 0.5;

function rates(batch: Batch, events: BatchEvent[], points: GravityPoint[]): { average: number | null; fastest: number | null } {
  if (points.length < 2) return { average: null, fastest: null };
  const total = daysOf(points[0], points[points.length - 1]);
  const average = total >= SHORTEST_STRETCH ? (analyzeGravity(batch, events).fermented * 1000) / total : null;
  const stretches = points.slice(1).flatMap((p, i) => {
    const length = daysOf(points[i], p);
    return length >= SHORTEST_STRETCH && p.sg < points[i].sg ? [((points[i].sg - p.sg) * 1000) / length] : [];
  });
  return { average, fastest: stretches.length ? Math.max(...stretches) : null };
}

/** The spans added up by stage, in the order they were first in: a stage gone back to is one row. */
export function stageTotals(spans: StageSpan[]): (StageSpan & { times: number })[] {
  const rows: (StageSpan & { times: number })[] = [];
  for (const span of spans) {
    // A stretch that covers more than its stage stays apart.
    const row = rows.find((r) => r.stage === span.stage && !r.missing && !span.missing);
    if (row) Object.assign(row, { days: row.days + span.days, to: span.to, times: row.times + 1 });
    else rows.push({ ...span, times: 1 });
  }
  return rows;
}
