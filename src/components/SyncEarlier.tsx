// Earlier days: going back to how a synced brew log was before a day's changes.

import { useEffect, useMemo, useState } from 'react';
import type { SyncState } from '../db/syncDevice.ts';
import { fmtDateShort, today } from '../lib/format.ts';
import { countOf, summarize, type ChangeRow } from '../lib/restorePlan.ts';
import { goBack, lookEarlier } from '../lib/sync.ts';
import { dayBefore, earlierDays, planEarlier, type GoBack } from '../lib/syncEarlier.ts';
import { Change, ChangeList } from './RestoreSheet.tsx';
import { Problem, useTry } from './SyncSheets.tsx';
import { Sheet, toast } from './ui.tsx';

const weekday = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-US', { weekday: 'long' });
function dayName(day: string): string {
  const now = today();
  return day === now ? 'Today' : day === dayBefore(now) ? 'Yesterday' : weekday(day);
}

export function EarlierSheet({ state, onClose }: { state: SyncState; onClose: () => void }) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof lookEarlier>> | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const { problem, run } = useTry();
  const look = () => run(async () => setFound(await lookEarlier(state)));
  useEffect(() => {
    void look();
  }, []);
  const days = useMemo(() => found && earlierDays(found.earlier, found.records, today()), [found]);
  if (found && day) {
    const again = () => {
      setDay(null);
      setFound(null);
      void look();
    };
    return <GoBackSheet state={state} found={found} day={day} onBack={() => setDay(null)} onChanged={again} onClose={onClose} />;
  }
  return (
    <Sheet title="Earlier days" onClose={onClose}>
      <div className="cloud-sheet">
        <p className="muted">Pick a day to go back to how your brew log was before that day’s changes. You see them all before anything is saved.</p>
        {!days && !problem && <p role="status">Looking…</p>}
        <Problem text={problem?.text} />
        {days?.length === 0 && <p>Nothing was changed or deleted in the last 30 days, or it’s all as it was again.</p>}
        {!!days?.length && (
          <ul className="cloud-list">
            {days.map((d) => (
              <li key={d.day}>
                <span>
                  {dayName(d.day)}, {fmtDateShort(d.day)}
                  <small>{d.what}</small>
                </span>
                <button type="button" className="btn btn-small" aria-label={`Look at ${fmtDateShort(d.day)}`} onClick={() => setDay(d.day)}>
                  Look
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="field-hint">Days when nothing was changed or deleted aren’t listed. Going back is a change like any other, so your other devices follow.</p>
      </div>
    </Sheet>
  );
}

const comesBack = (rows: ChangeRow[]) => (rows.length === 1 && !rows[0].unit ? `${rows[0].name} comes back` : `${countOf(rows)} come${countOf(rows) === 1 ? 's' : ''} back`);
const goesBack = (n: number) => (n === 1 ? '1 goes back to how it was' : `${n} go back to how they were`);

function GoBackSheet({ state, found, day, onBack, onChanged, onClose }: { state: SyncState; found: Awaited<ReturnType<typeof lookEarlier>>; day: string; onBack: () => void; onChanged: () => void; onClose: () => void }) {
  const plan = useMemo(() => planEarlier(found.earlier, found.records, day), [found, day]);
  const [listing, setListing] = useState(false);
  const { busy, problem, run } = useTry();
  const { back, changed, backRows, changedRows, addedRows } = plan;
  const go = (changes: GoBack[], done: string) =>
    run(async () => {
      if (await goBack(state, changes)) {
        toast(done);
        onClose();
      } else {
        toast('Something changed meanwhile, so nothing was saved. Look again.');
        onChanged();
      }
    });
  if (listing)
    return (
      <Sheet title="Every change" onClose={onClose}>
        <div className="restore">
          <ChangeList title="Comes back" mark="+" tone="add" rows={backRows} />
          <ChangeList title="Goes back to how it was" mark="~" tone="change" rows={changedRows} />
          <ChangeList title="Added since, and stays" mark="=" tone="same" rows={addedRows} />
          <button type="button" className="btn btn-block" onClick={() => setListing(false)}>
            Back
          </button>
        </div>
      </Sheet>
    );
  const name = dayName(day);
  const all = [...back, ...changed];
  const wentBack = `Your brew log is back to before ${fmtDateShort(day)}`;
  return (
    <Sheet title={`Go back to before ${fmtDateShort(day)}?`} onClose={() => !busy && onClose()}>
      <div className="restore">
        <p>How it was before {name === 'Today' || name === 'Yesterday' ? name.toLowerCase() : name}’s changes.</p>
        <ul className="version-diff restore-changes">
          {back.length > 0 && <Change tone="add" mark="+" title={comesBack(backRows)} detail={backRows.length === 1 ? (backRows[0].kind ? `The ${backRows[0].kind}` : 'Deleted since') : summarize(backRows)} />}
          {changed.length > 0 && <Change tone="change" mark="~" title={goesBack(countOf(changedRows))} detail={summarize(changedRows)} />}
          <Change tone="same" mark="=" title="What you’ve added since stays" detail={addedRows.length ? summarize(addedRows) : 'Nothing is deleted.'} />
        </ul>
        <button type="button" className="link-button restore-every" onClick={() => setListing(true)}>
          See every change
        </button>
        <Problem text={problem?.text} />
        <div className="make-mine">
          {back.length > 0 && (
            <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void go(back, 'What was deleted is back')}>
              Bring back {changed.length ? 'only ' : ''}what was deleted
            </button>
          )}
          {changed.length > 0 && (
            <button type="button" className={`btn btn-block${back.length ? '' : ' btn-primary'}`} disabled={busy} onClick={() => void go(all, wentBack)}>
              {back.length ? 'Do all of it' : 'Go back'}
            </button>
          )}
          <button type="button" className="btn btn-block" disabled={busy} onClick={onBack}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
}
