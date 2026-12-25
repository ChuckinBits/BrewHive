// A batch's Stats card: the time in each stage, how long it took, and how fermentation went.

import { Fragment } from 'react';
import { CollapsibleCard } from '../../components/CollapsibleCard.tsx';
import { statusLabel, type Batch, type BatchEvent, type BatchStatus } from '../../db/types.ts';
import { YeastBeside } from '../Statistics.tsx';
import { batchStats, stageTotals, type BatchStats, type StageSpan } from '../../lib/batchStats.ts';
import { finalReading } from '../../lib/batch.ts';
import { daysBetween } from '../../lib/calc.ts';
import { fmtDateShort, fmtSG, plural, today } from '../../lib/format.ts';

const fmtDays = (n: number) => (n < 1 ? 'Less than a day' : plural(n, 'day'));
const fmtAgo = (n: number) => (n < 1 ? 'Today' : `${plural(n, 'day')} ago`);
const fmtRate = (rate: number) => `${rate < 10 ? rate.toFixed(1) : Math.round(rate)} pts/day`;
const fmtTimes = (n: number) => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`);

/** What the whole time is called, by where it ends. */
const TOTAL_LABELS: Record<BatchStats['until'], string> = {
  today: 'Since the start',
  bottled: 'Start to bottles',
  split: 'Start to split',
  archived: 'Start to archived',
};

/** "Before bottling", "Secondary and later": a stretch that covers stages whose dates aren't known. */
function spanLabel(span: StageSpan, first: boolean, stats: BatchStats): string {
  if (!span.missing) return statusLabel(span.stage);
  if (first && stats.until === 'bottled' && stats.spans.length === 1) return 'Before bottling';
  return `${statusLabel(span.stage)} and later`;
}

export function StatsCard({
  batch,
  events,
  splitFrom,
  attenuation,
  rate,
  toTarget,
  onAddStage,
}: {
  batch: Batch;
  /** The whole timeline: a sub-batch's starts with the history it shares. */
  events: BatchEvent[];
  /** For a sub-batch, the batch it was split from. */
  splitFrom?: string;
  attenuation: number | null;
  /** Points a day now, while it's fermenting. */
  rate: number | null;
  toTarget: { days: number; targetFG: number; date: string } | null;
  /** Adds a stage change the timeline is missing, starting on that stage and day. */
  onAddStage?: (start: { stage: BatchStatus; date: string }) => void;
}) {
  const stats = batchStats(batch, events, today());
  if (!stats && attenuation == null) return null;
  const rows = stats ? stageTotals(stats.spans) : [];
  const gap = stats?.spans.find((s) => s.missing);
  // Where to start a missing change: the final reading ends Primary, so that day when there is one.
  const addMissing = () => {
    const final = finalReading(events)?.date;
    const within = gap!.stage === 'primary' && final && final.slice(0, 10) >= gap!.from && (!gap!.to || final.slice(0, 10) <= gap!.to);
    onAddStage!({ stage: gap!.missing!, date: within ? (final.length === 10 ? `${final}T12:00` : final.slice(0, 16)) : `${gap!.from}T12:00` });
  };
  const current = stats?.spans[stats.spans.length - 1];
  const summary = stats
    ? [
        stats.bottledDays != null
          ? `In bottles for ${fmtDays(stats.bottledDays).toLowerCase()}`
          : current && current.to === null && !current.missing
            ? `${statusLabel(current.stage)} for ${fmtDays(current.days).toLowerCase()}`
            : null,
        stats.until === 'today' ? `${fmtDays(stats.days)} since the start` : `${TOTAL_LABELS[stats.until]} ${fmtDays(stats.days).toLowerCase()}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  const facts: [string, string][] = [];
  if (stats) {
    facts.push([TOTAL_LABELS[stats.until], fmtDays(stats.days)]);
    if (stats.bottledDays != null) facts.push(['In bottles', fmtDays(stats.bottledDays)]);
    if (stats.daysToFG != null) facts.push(['Reached FG', `in ${fmtDays(stats.daysToFG).toLowerCase()}`]);
  }
  if (attenuation != null) facts.push(['Attenuation', `${Math.round(attenuation)}%`]);
  if (rate != null) facts.push(['Rate now', fmtRate(rate)]);
  if (stats?.averageRate != null) facts.push(['Average rate', fmtRate(stats.averageRate)]);
  if (stats?.fastestRate != null && rate == null) facts.push(['Fastest', fmtRate(stats.fastestRate)]);
  // Counted from the last reading, so the date stays put as the days go by.
  if (toTarget) facts.push([`To ${fmtSG(toTarget.targetFG)}`, `${toTarget.days < 1 ? 'Less than a day' : `About ${plural(Math.ceil(toTarget.days), 'day')}`} (${fmtDateShort(toTarget.date)})`]);
  if (stats?.lastRacked) facts.push(stats.until === 'today' ? ['Last racked', fmtAgo(daysBetween(stats.lastRacked, today()))] : ['Racked', fmtTimes(stats.rackings)]);

  return (
    <CollapsibleCard id="stats" title="Stats" summary={summary}>
      {stats && rows.length > 0 && (
        <div className="stage-time">
          {/* The rows below say the same in words. */}
          {stats.spans.some((s) => s.days > 0) && (
            <div className="stage-bar" aria-hidden="true">
              {stats.spans
                .filter((s) => s.days > 0)
                .map((s) => (
                  <span key={`${s.stage}-${s.from}`} className={`stage-${s.missing ? 'unknown' : s.stage}`} style={{ flexGrow: s.days }} />
                ))}
            </div>
          )}
          <ul className="stage-rows" aria-label="Time in each stage">
            {rows.map((row, i) => (
              <li key={`${row.stage}-${row.from}`}>
                <span className={`stage-dot stage-${row.missing ? 'unknown' : row.stage}`} aria-hidden="true" />
                <span className="stage-name">
                  {spanLabel(row, i === 0, stats)}{' '}
                  <span className="stage-dates">{row.times > 1 ? fmtTimes(row.times) : `${fmtDateShort(row.from)} to ${row.to ? fmtDateShort(row.to) : 'now'}`}</span>
                </span>
                <strong>{fmtDays(row.days)}</strong>
              </li>
            ))}
          </ul>
          {gap && onAddStage && (
            <>
              <p className="field-hint">The move to {statusLabel(gap.missing!)} isn't on the timeline. Add the day it moved to see each stage.</p>
              <button type="button" className="btn btn-small" onClick={addMissing}>
                Add a stage change
              </button>
            </>
          )}
          {splitFrom && batch.splitAt && (
            <p className="field-hint">
              Includes {fmtDays(daysBetween(batch.startDate, batch.splitAt)).toLowerCase()} before it was split from {splitFrom}.
            </p>
          )}
        </div>
      )}
      <dl className="facts">
        {facts.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      {stats && <YeastBeside batch={batch} />}
    </CollapsibleCard>
  );
}
