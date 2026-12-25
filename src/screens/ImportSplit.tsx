// Importing a batch that was racked into several vessels: whether to split it, what each part is called,
// and which part each later entry goes to. Entries that don't name a vessel are listed to check.

import { useMemo } from 'react';
import { Switch } from '../components/ui.tsx';
import { statusLabel } from '../db/types.ts';
import { listNames } from '../lib/equipment.ts';
import { fmtDate, newId, plural } from '../lib/format.ts';
import { choicesFrom, type ImportEntry, type ImportPicks, type ImportPlan } from '../lib/importing.ts';
import { buildImports, goesTo, nameOfPart, type ImportSorted, type ImportSplit, type SplitPicks } from '../lib/importSplit.ts';

interface Props {
  plan: ImportPlan;
  split: ImportSplit;
  draft: ImportPicks;
  onChange: (patch: Partial<SplitPicks>) => void;
  titleOf: (e: ImportEntry) => string;
  detailOf: (e: ImportEntry) => string;
}

const ALL = 'all';

export function SplitCards({ plan, split, draft, onChange, titleOf, detailOf }: Props) {
  const picks = draft.split;
  const { parts } = split;
  const tagOf = (key: string) => parts.find((p) => p.key === key)!.tag;
  // The latest on top, as on a timeline.
  const after = useMemo(() => split.after.filter((x) => draft.entryKeys.has(x.entry.key)).reverse(), [split, draft.entryKeys]);
  const built = useMemo(() => (picks.on ? buildImports(plan, choicesFrom(plan, draft), [], new Date().toISOString(), newId).slice(1) : []), [plan, draft, picks.on]);
  const check = after.filter((x) => x.why !== 'named');
  const sorted = after.filter((x) => x.why === 'named');

  const line = (x: ImportSorted) => {
    const to = goesTo(x, picks);
    const title = titleOf(x.entry);
    const detail = x.entry.bottles ? x.entry.bottles.map((b) => `${b.count} × ${b.size}${b.note ? ` · ${b.note.replace(/\s*\n\s*/g, ' · ')}` : ''}`).join(', ') : detailOf(x.entry);
    // Two of three parts, named together: offered as it is, beside each one and all of them.
    const some = x.to.length > 1 && x.to.length < parts.length ? x.to : null;
    const id = (keys: string[]) => (keys.length === parts.length ? ALL : keys.join(' '));
    return (
      <li key={x.key} className="import-line">
        <span className="import-line-text">
          <strong>{title}</strong>
          <span className="muted import-bottling-note">{[fmtDate(x.entry.date), detail].filter(Boolean).join(' · ')}</span>
          {x.why === 'minute' && <span className="import-split-why">Same minute as a {tagOf(x.to[0])} entry</span>}
          {x.why === 'rest' && <span className="import-split-why">The other parts have one from then</span>}
          {x.why === 'unsaid' && split.named && <span className="import-split-why">No vessel named</span>}
        </span>
        <select
          name={`part-${x.key}`}
          aria-label={`Part for ${title}, ${fmtDate(x.entry.date)}`}
          value={id(to)}
          onChange={(e) => onChange({ moved: new Map(picks.moved).set(x.key, e.target.value === ALL ? parts.map((p) => p.key) : e.target.value.split(' ')) })}
        >
          {/* Bottles were filled from one vessel. */}
          {!x.entry.bottles && <option value={ALL}>All parts</option>}
          {some && <option value={id(some)}>{listNames(some.map(tagOf))}</option>}
          {parts.map((p) => (
            <option key={p.key} value={p.key}>
              {p.tag}
            </option>
          ))}
        </select>
      </li>
    );
  };

  const where = `Racked into ${parts.length} vessels on ${fmtDate(split.at)}`;
  return (
    <>
      <section className="card import-split">
        <h2>{split.named ? 'Looks like a split' : 'Could be a split'}</h2>
        <Switch
          label="Import as a split"
          hint={split.named ? `${where}, and your notes name each one.` : `${where}, but your notes don't name them.${picks.on ? '' : ' Turn on to say which entry goes where.'}`}
          on={picks.on}
          onChange={(on) => onChange({ on })}
        />
        {picks.on && (
          <ul className="import-parts">
            {parts.map((part, i) => {
              const own = after.filter((x) => goesTo(x, picks).length < parts.length && goesTo(x, picks).includes(part.key)).length;
              const shared = after.filter((x) => goesTo(x, picks).length === parts.length).length;
              return (
                <li key={part.key}>
                  <span className="import-part-tag">{part.tag}</span>
                  <input
                    type="text"
                    name={`part-name-${part.tag}`}
                    aria-label={`Name of ${part.tag}`}
                    value={nameOfPart(part, picks, draft.name)}
                    onChange={(e) => onChange({ names: new Map(picks.names).set(part.key, e.target.value) })}
                  />
                  <span className="muted">{[part.size, `${plural(own, 'entry', 'entries')}${shared ? `, ${shared} for all` : ''}`, built[i] && statusLabel(built[i].batch.status)].filter(Boolean).join(' · ')}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {picks.on && check.length > 0 && (
        <section className="card import-bottlings import-split-check">
          <h2>Check {plural(check.length, 'entry', 'entries')}</h2>
          <p className="field-hint">{split.named ? "These don't name a vessel. Change any that are wrong." : 'Pick the part each one belongs to.'} An addition to all parts is shared out by volume.</p>
          <ul className="import-lines">{check.map(line)}</ul>
        </section>
      )}
      {picks.on && sorted.length > 0 && (
        <details className="card import-section import-bottlings import-split-sorted">
          <summary>Sorted by name ({sorted.length})</summary>
          <p className="field-hint">These name their vessel. You can still move one.</p>
          <ul className="import-lines">{sorted.map(line)}</ul>
        </details>
      )}
    </>
  );
}
