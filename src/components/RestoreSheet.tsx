// Restoring a backup: what's in the file and what it would change here, before anything is saved.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BackupTooBigError, openBackup, restoreBackup, type OpenedBackup } from '../db/backup.ts';
import { ensureThumbs } from '../db/store.ts';
import type { StoreName } from '../db/idb.ts';
import { fmtDateShort, fmtDateTime, plural, toLocalMinute } from '../lib/format.ts';
import { formatBytes } from '../lib/photos.ts';
import { countOf, summarize, whatHappensToYours, type ChangeRow } from '../lib/restorePlan.ts';
import { Sheet, Switch, toast } from './ui.tsx';

interface PickedBackup {
  name: string;
  size: number;
  backup: OpenedBackup;
}

/** The rest of what's in a backup, after its batches, recipes and photos. */
export const ALSO: [StoreName, string, string][] = [
  ['events', 'timeline entry', 'timeline entries'],
  ['cellar', 'cellar entry', 'cellar entries'],
  ['pours', 'pour', 'pours'],
  ['ingredients', 'ingredient', 'ingredients'],
  ['stock', 'stock entry', 'stock entries'],
  ['equipment', 'piece of equipment', 'pieces of equipment'],
  ['packaging', 'packaging entry', 'packaging entries'],
  ['shopping', 'shopping list item', 'shopping list items'],
  ['reminders', 'reminder', 'reminders'],
];

/** Rows shown in each list of changes; a file could hold any number. */
const MOST_ROWS = 200;

const dayOf = (iso: string | undefined) => (iso && !Number.isNaN(Date.parse(iso)) ? fmtDateShort(toLocalMinute(iso).slice(0, 10)) : '');

function RestoreSheet({ picked, onSaveFirst, onRestored, onClose }: { picked: PickedBackup; onSaveFirst: () => void; onRestored?: () => void; onClose: () => void }) {
  const { name, size, backup } = picked;
  const { plan } = backup;
  const [listing, setListing] = useState(false);
  const [withSettings, setWithSettings] = useState(true);
  const [saving, setSaving] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  // Each view starts at its top.
  useEffect(() => {
    top.current?.parentElement?.scrollTo(0, 0);
  }, [listing]);

  const added = countOf(plan.added);
  const replaced = countOf(plan.replaced);
  const deleted = countOf(plan.deleted);
  const changes = added + replaced + deleted;
  // With nothing of your own here, only untouched starter ingredients can be replaced or deleted.
  const overwrites = !plan.freshDevice && replaced + deleted > 0;
  const also = ALSO.flatMap(([store, one, many]) => (plan.counts[store] ? [plural(plan.counts[store], one, many)] : []));

  const restore = async () => {
    setSaving(true);
    try {
      const { changed, skipped } = await restoreBackup(backup, withSettings);
      toast(`Backup restored: ${changed ? plural(changed, 'record') : 'everything in it was already here'}${skipped ? `. Skipped ${plural(skipped, 'record')} that couldn't be read.` : ''}`);
      // Photos come back without their small copies for lists: make them now, quietly.
      void ensureThumbs();
      onClose();
      onRestored?.();
    } catch (error) {
      console.error(error);
      toast('The backup could not be restored. This device may be out of space.');
      setSaving(false);
    }
  };

  if (listing) {
    return (
      <Sheet title="Every change" onClose={onClose}>
        <div className="restore" ref={top}>
          <ChangeList title="Added" mark="+" tone="add" rows={plan.added} />
          <ChangeList title="Replaced" mark="~" tone="change" rows={plan.replaced} />
          <ChangeList title="Deleted" mark="−" tone="remove" rows={plan.deleted} />
          <button type="button" className="btn btn-block" onClick={() => setListing(false)}>
            Back
          </button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="Restore this backup?" onClose={() => !saving && onClose()}>
      <div className="restore" ref={top}>
        <p className="restore-file">
          <strong>{name}</strong>
          <span className="muted">
            {backup.exportedAt && `Saved ${fmtDateTime(toLocalMinute(backup.exportedAt))} · `}
            {formatBytes(size)}
          </span>
        </p>

        <h3>In this backup</h3>
        <div className="stats stats-3">
          {(
            [
              ['batches', 'Batches'],
              ['recipes', 'Recipes'],
              ['photos', 'Photos'],
            ] as const
          ).map(([store, label]) => (
            <div className="stat" key={store}>
              <span className="stat-value">{plan.counts[store] ?? 0}</span>
              <span className="stat-label">{label}</span>
            </div>
          ))}
        </div>
        {also.length > 0 && <p className="muted restore-also">Also {also.length > 1 ? `${also.slice(0, -1).join(', ')} and ${also.at(-1)}` : also[0]}.</p>}

        <h3>What happens on this device</h3>
        {!plan.freshDevice && <p className="restore-yours">{whatHappensToYours(plan)}</p>}
        <ul className="version-diff restore-changes">
          {plan.freshDevice && added > 0 ? (
            <Change tone="add" mark="+" title="All of it is added" detail="There's nothing of yours here yet to replace or delete." />
          ) : (
            <>
              {added > 0 && <Change tone="add" mark="+" title={`${added} added`} detail={summarize(plan.added)} />}
              {replaced > 0 && <Change tone="change" mark="~" title={`${replaced} replaced`} rest=" because the backup's copy is newer" detail={summarize(plan.replaced)} />}
              {deleted > 0 && <Change tone="remove" mark="−" title={`${deleted} deleted`} rest={` because ${deleted === 1 ? 'it was' : 'they were'} deleted in the backup`} detail={summarize(plan.deleted)} />}
              <Change
                tone="same"
                mark="="
                rest={changes ? 'Everything else here stays as it is' : 'Everything here stays as it is'}
                detail={plan.kept ? `${plan.kept} in the backup ${plan.kept === 1 ? 'is' : 'are'} the same or newer here.` : "What isn't in the backup is never touched."}
              />
            </>
          )}
          {backup.skipped > 0 && <Change tone="same" mark="!" rest={`${plural(backup.skipped, 'record')} can't be read`} detail="Left out when you restore." />}
        </ul>
        {changes > 0 && (
          <button type="button" className="link-button restore-every" onClick={() => setListing(true)}>
            See every change
          </button>
        )}

        {backup.newSettings && <Switch label="Use this backup's settings too" hint="Units, theme, mode and features" on={withSettings} onChange={setWithSettings} />}

        <p className="warning" role="note">
          <strong>Only restore backups you trust.</strong>{' '}
          {overwrites ? `This one ${replaced && deleted ? 'replaces and deletes' : replaced ? 'replaces' : 'deletes'} things here, and that can't be undone. Save a backup of this device first if you're not sure.` : 'Yours, or from someone you know.'}
        </p>
        <div className="make-mine">
          {overwrites && (
            <button type="button" className="btn btn-block" disabled={saving} onClick={onSaveFirst}>
              Save a backup of this device
            </button>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={saving} onClick={() => void restore()}>
            {saving ? 'Restoring…' : 'Restore'}
          </button>
          <button type="button" className="btn btn-block" disabled={saving} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
}

type Tone = 'add' | 'change' | 'remove' | 'same';

export function Change({ tone, mark, title, rest, detail }: { tone: Tone; mark: string; title?: string; rest?: string; detail: string }) {
  return (
    <li className={`restore-${tone}`}>
      <b aria-hidden="true">{mark}</b>
      <span>
        {title && <strong>{title}</strong>}
        {rest}
        <small className="muted">{detail}</small>
      </span>
    </li>
  );
}

export function ChangeList({ title, mark, tone, rows }: { title: string; mark: string; tone: Tone; rows: ChangeRow[] }) {
  if (rows.length === 0) return null;
  const more = countOf(rows.slice(MOST_ROWS));
  return (
    <section className="restore-list">
      <h3 className={`restore-${tone}`}>
        <b aria-hidden="true">{mark}</b>
        {title} · {countOf(rows)}
      </h3>
      <ul>
        {rows.slice(0, MOST_ROWS).map((row, i) => (
          <li key={i}>
            <span>
              {row.name}
              {row.kind && <span className="muted"> · {row.kind}</span>}
            </span>
            {row.backup && (
              <small className="muted">
                {tone === 'remove' ? (
                  `deleted ${dayOf(row.backup)}`
                ) : (
                  <>
                    here {dayOf(row.here)}
                    <br />
                    backup {dayOf(row.backup)}
                  </>
                )}
              </small>
            )}
          </li>
        ))}
        {more > 0 && <li className="muted">and {more} more</li>}
      </ul>
    </section>
  );
}

/** A file that would unpack to far more than a backup should. */
function BackupRefusedSheet({ file, onAnother, onClose }: { file: File; onAnother: () => void; onClose: () => void }) {
  return (
    <Sheet title="This backup can't be restored" onClose={onClose}>
      <div className="restore">
        <p className="restore-file">
          <strong>{file.name}</strong>
          <span className="muted">{formatBytes(file.size)}</span>
        </p>
        <p>
          It unpacks to far more than a BrewHive backup should, so BrewHive stopped before it could freeze this device. <strong>Nothing was changed.</strong>
        </p>
        <p className="warning" role="note">
          <strong>Only restore backups you trust.</strong> A file like this is damaged, or made to cause trouble. If someone sent it to you, delete it.
        </p>
        <div className="make-mine">
          <button type="button" className="btn btn-primary btn-block" onClick={onAnother}>
            Choose another file
          </button>
          <button type="button" className="btn btn-block" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Sheet>
  );
}

interface RestoreOptions {
  onSaveFirst: () => void;
  onRestored?: () => void;
}

/**
 * Choosing a backup file to restore. `choose` opens the file picker, and `sheets` goes on the page: it shows
 * what's in the file picked, and nothing is saved until Restore is tapped there.
 */
export function useRestoreFile({ onSaveFirst, onRestored }: RestoreOptions): { choose: () => void; sheets: ReactNode } {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<PickedBackup | null>(null);
  const [refused, setRefused] = useState<File | null>(null);
  const choose = () => input.current?.click();
  const read = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPicked({ name: file.name, size: file.size, backup: await openBackup(file) });
    } catch (error) {
      if (error instanceof BackupTooBigError) setRefused(file);
      else toast(error instanceof Error ? error.message : 'The backup could not be read.');
    }
    if (input.current) input.current.value = '';
  };
  const sheets = (
    <>
      <input name="backup-file" ref={input} type="file" accept="application/json,.json,application/zip,.zip" className="visually-hidden" tabIndex={-1} aria-label="Backup file" onChange={(e) => void read(e.target.files?.[0])} />
      {picked && <RestoreSheet picked={picked} onSaveFirst={onSaveFirst} onRestored={onRestored} onClose={() => setPicked(null)} />}
      {refused && (
        <BackupRefusedSheet
          file={refused}
          onAnother={() => {
            setRefused(null);
            choose();
          }}
          onClose={() => setRefused(null)}
        />
      )}
    </>
  );
  return { choose, sheets };
}
