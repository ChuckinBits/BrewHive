// Every entry of a batch being imported, the latest on top, each ticked to come in. In a split, what came
// before and after it is set apart, and each later entry says which part it goes to.

import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../icons/Icon.tsx';
import { listNames } from '../lib/equipment.ts';
import { fmtDate } from '../lib/format.ts';
import type { ImportEntry, ImportPlan } from '../lib/importing.ts';
import { goesTo, timelineOfSplit, type ImportSorted, type ImportSplit, type SplitPicks } from '../lib/importSplit.ts';
import { PartSelect } from './ImportSplit.tsx';

interface Props {
  plan: ImportPlan;
  /** The split that's switched on. */
  split: ImportSplit | null;
  picks: SplitPicks;
  onMove: (key: string, to: string[]) => void;
  ticked: Set<string>;
  onTick: (key: string) => void;
  onTickAll: (keys: string[]) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** The entry to check that was tapped (an ImportSorted key). */
  at: string | null;
  onBack: () => void;
  titleOf: (e: ImportEntry) => string;
  detailOf: (e: ImportEntry) => string;
}

export function ImportTimeline({ plan, split, picks, onMove, ticked, onTick, onTickAll, open, onOpen, at, onBack, titleOf, detailOf }: Props) {
  const here = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    here.current?.scrollIntoView({ block: 'center' });
    here.current?.focus({ preventScroll: true });
  }, [at]);

  const pieces = new Map<string, ImportSorted[]>();
  for (const x of split?.after ?? []) pieces.set(x.entry.key, [...(pieces.get(x.entry.key) ?? []), x]);

  const partOf = (e: ImportEntry): ReactNode => {
    const own = pieces.get(e.key);
    if (!split || !own || !ticked.has(e.key)) return null;
    const looking = own.find((x) => x.key === at);
    if (looking) return <PartSelect x={looking} split={split} picks={picks} name={`part-here-${looking.key}`} label={`Part for ${titleOf(e)}, here in the timeline`} onMove={onMove} />;
    const to = split.parts.filter((p) => own.some((x) => goesTo(x, picks).includes(p.key)));
    const guessed = own.some((x) => x.why !== 'named' && !picks.moved.has(x.key));
    return (
      <span className={guessed ? 'import-part-tag import-part-guess' : 'import-part-tag'}>
        <span className="visually-hidden">{guessed ? 'Probably goes to ' : 'Goes to '}</span>
        {to.length === split.parts.length ? 'All' : listNames(to.map((p) => p.tag))}
      </span>
    );
  };

  const row = (e: ImportEntry, day?: string) => {
    const looking = !!at && !!pieces.get(e.key)?.some((x) => x.key === at);
    return (
      <div key={e.key}>
        <div ref={looking ? here : undefined} tabIndex={looking ? -1 : undefined} className={looking ? 'import-entry-row import-entry-here' : 'import-entry-row'}>
          <label className="import-entry">
            <input type="checkbox" name={`entry-${e.key}`} checked={ticked.has(e.key)} onChange={() => onTick(e.key)} />
            <span className="import-entry-text">
              <strong>
                {titleOf(e)}
                {e.og && <span className="og-chip">OG</span>}
                {e.final && <span className="final-chip">Final</span>}
                {e.photoMissing && <span className="import-chip">Photo not imported</span>}
              </strong>
              <span className="muted">{[day, timeOf(e.date), detailOf(e)].filter(Boolean).join(' · ')}</span>
            </span>
          </label>
          {partOf(e)}
        </div>
        {looking && (
          <div className="import-back">
            <button type="button" className="chip" onClick={onBack}>
              <Icon name="up" size={16} />
              Back to Check
            </button>
          </div>
        )}
      </div>
    );
  };

  const byDay = (entries: ImportEntry[]) =>
    groupByDay([...entries].reverse()).map(([day, own]) => (
      <div key={day} className="import-day">
        <h3 className="import-day-head">{fmtDate(day)}</h3>
        {own.map((e) => row(e))}
      </div>
    ));

  const sides = split && timelineOfSplit(plan.entries, split);
  return (
    <details className="card import-section import-timeline" open={open} onToggle={(e) => onOpen(e.currentTarget.open)}>
      <summary>Show every entry</summary>
      <div className="import-links">
        <p className="field-hint">
          Untick an entry to leave it out.{split && ' An outlined tag is a guess.'}
        </p>
        <button type="button" className="link-button" onClick={() => onTickAll(ticked.size ? [] : plan.entries.map((e) => e.key))}>
          {ticked.size ? 'Unselect all' : 'Select all'}
        </button>
      </div>
      {split && sides ? (
        <>
          {sides.after.length > 0 && <p className="import-side">After the split</p>}
          {byDay(sides.after)}
          <div className="import-split-band" role="group" aria-label="The split">
            <strong>Split into {listNames(split.parts.map((p) => p.tag))}</strong>
            <span className="muted">{[fmtDate(split.at), timeOf(split.at)].filter(Boolean).join(', ')}</span>
            {[...sides.racked].reverse().map((e) => row(e, e.date.slice(0, 10) === split.at.slice(0, 10) ? undefined : fmtDate(e.date)))}
          </div>
          {sides.before.length > 0 && <p className="import-side">Before the split, shared by all parts</p>}
          {byDay(sides.before)}
        </>
      ) : (
        byDay(plan.entries)
      )}
    </details>
  );
}

/** "3:43 PM" from a local yyyy-mm-ddThh:mm. */
function timeOf(date: string): string {
  const [h, m] = date.slice(11, 16).split(':').map(Number);
  if (Number.isNaN(h)) return '';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function groupByDay(entries: ImportEntry[]): [string, ImportEntry[]][] {
  const days: [string, ImportEntry[]][] = [];
  for (const e of entries) {
    const day = e.date.slice(0, 10);
    const last = days[days.length - 1];
    if (last && last[0] === day) last[1].push(e);
    else days.push([day, [e]]);
  }
  return days;
}
