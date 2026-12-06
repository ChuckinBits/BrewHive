// Get started: a checklist at the top of Batches, of things to try with the sample batches. Each
// ticks itself off when it's done; tapping one says where. When it's all done, it offers to clear
// the sample data and goes for good (it can be started again in More).

import { useState } from 'react';
import { batches, cellar, events, loadSettings, photos, reminders, saveSettings, stock, useFeatures, useQuery, useSettings } from '../db/store.ts';
import { clearSampleData, hasSampleData, loadSampleData } from '../db/sample.ts';
import { tourItems } from '../lib/tour.ts';
import { Link } from '../lib/router.tsx';
import { Icon } from '../icons/Icon.tsx';
import { ConfirmSheet, toast } from './ui.tsx';

/** The checklist's steps, while it's on. */
export function useTour() {
  const settings = useSettings();
  const features = useFeatures();
  const tour = settings.tour;
  const data = useQuery(async () => ({
    batches: await batches.list(),
    events: await events.list(),
    photos: await photos.list(),
    reminders: await reminders.list(),
    cellar: await cellar.list(),
    stock: await stock.list(),
  }));
  if (!tour || !data) return null;
  return tourItems({ ...data, startedAt: tour.startedAt, seen: tour.seen }, { nutrients: features.nutrients, stock: features.stock });
}

/** Ends the checklist, for good (More can start it again). */
export const endTour = () => saveSettings({ tour: null });

/** Starts the checklist again, with the sample batches if they've been cleared. */
export async function restartTour(): Promise<void> {
  if (!hasSampleData(await loadSettings())) await loadSampleData();
  await saveSettings({ tour: { startedAt: new Date().toISOString(), seen: [] } });
}

/** A confirmation, then the sample data goes. */
export function ClearSampleSheet({ onClose, onCleared }: { onClose: () => void; onCleared?: () => void }) {
  return (
    <ConfirmSheet
      title="Clear the sample data?"
      message="The sample batches, recipes, bottles and supplies go, with anything you added to them. Your own batches and your ingredient library stay."
      confirmLabel="Clear the sample data"
      onClose={onClose}
      onConfirm={async () => {
        onClose();
        await clearSampleData();
        await endTour();
        toast('Sample data cleared');
        onCleared?.();
      }}
    />
  );
}

export function Checklist() {
  const items = useTour();
  const settings = useSettings();
  const [open, setOpen] = useState(true);
  const [hint, setHint] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  if (!items) return null;
  const done = items.filter((i) => i.done).length;
  const all = done === items.length;
  const samples = hasSampleData(settings);

  return (
    <section className="card checklist" aria-label="Get started">
      <div className="checklist-head">
        <button type="button" className="checklist-toggle" aria-expanded={open} aria-controls="checklist-items" onClick={() => setOpen(!open)}>
          <strong>{all ? "You're all set" : 'Get started'}</strong>
          <span className="muted">
            {' '}
            · {done} of {items.length}
          </span>
          <Icon name="chevron" size={16} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close the checklist" onClick={() => void endTour()}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="checklist-bar" role="progressbar" aria-label="Done" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
        <span style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      {open && (
        <div id="checklist-items">
          {all ? (
            <>
              <p className="checklist-done">
                That's the tour. {samples ? 'Clear the sample batches to start on your own, or keep them a while.' : 'Start your own batch with + on Batches.'}
              </p>
              <div className="button-row">
                {samples && (
                  <button type="button" className="btn btn-primary" onClick={() => setClearing(true)}>
                    Clear the sample data
                  </button>
                )}
                <button type="button" className="btn" onClick={() => void endTour()}>
                  {samples ? 'Keep them' : 'Done'}
                </button>
              </div>
            </>
          ) : (
            <>
              <ul className="checklist-items">
                {items.map((item) => (
                  <li key={item.id} className={item.done ? 'checklist-item checklist-item-done' : 'checklist-item'}>
                    <button type="button" className="checklist-item-btn" aria-expanded={hint === item.id} onClick={() => setHint(hint === item.id ? null : item.id)}>
                      <span className="checklist-check" aria-hidden="true">
                        {item.done && <Icon name="check" size={14} />}
                      </span>
                      <span>
                        {item.label}
                        <span className="visually-hidden">{item.done ? ', done' : ''}</span>
                      </span>
                    </button>
                    {hint === item.id && (
                      <p className="checklist-hint">
                        {item.hint}{' '}
                        {!item.done && (
                          <Link to={item.to} className="link-button">
                            Go there
                          </Link>
                        )}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {samples && (
                <p className="field-hint">
                  Done with the samples?{' '}
                  <button type="button" className="link-button" onClick={() => setClearing(true)}>
                    Clear the sample data
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      )}
      {clearing && <ClearSampleSheet onClose={() => setClearing(false)} />}
    </section>
  );
}

/** Opening a batch: "Open Strawberry Sunrise" is done when it's that one. */
export async function markTourSeen(step: string, settings: { tour?: { startedAt: string; seen: string[] } | null }): Promise<void> {
  const tour = settings.tour;
  if (!tour || tour.seen.includes(step)) return;
  await saveSettings({ tour: { ...tour, seen: [...tour.seen, step] } });
}
