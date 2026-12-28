// Home screen: every batch, as carboys on a shelf or as a list.

import { useCallback, useState } from 'react';
import { useStartingArt } from '../lib/brews.ts';
import { timelineOf } from '../lib/split.ts';
import { batches, equipment, events, photos as photoStore, reminders, useFeature, usePrefs, useQuery, useSettings } from '../db/store.ts';
import { hasSampleData, loadSampleData } from '../db/sample.ts';
import { BATCH_STATUSES, type Batch, type BatchEvent, type Equipment, type Photo, type Reminder } from '../db/types.ts';
import { Book, Carboy, VesselArt, shapeFor } from '../components/Vessels.tsx';
import { vesselsOf } from '../lib/equipment.ts';
import { carbonationOf } from '../lib/carbonation.ts';
import { Collection, SortSelect, ViewToggle, byRating, type ShelfEntry } from '../components/Shelf.tsx';
import { EmptyState, Fab, TopBar, toast } from '../components/ui.tsx';
import { abvEstimate, batchAbv, fillLevel, isActive } from '../lib/batch.ts';
import { daysBetween } from '../lib/calc.ts';
import { fmtDateShort, fmtPercent, nowLocal, today } from '../lib/format.ts';
import { dueBadge, dueFor, dueItems, type DueItem } from '../lib/reminders.ts';
import { setPendingAction, type BatchAction } from '../lib/pendingAction.ts';
import { DueBell, DueDrop } from '../components/DueSection.tsx';
import { ReminderSheet } from './ReminderSheet.tsx';
import { BringIn } from '../components/BringIn.tsx';
import { Icon } from '../icons/Icon.tsx';
import { iconsOf } from '../icons/FlavorIcon.tsx';
import { Link, navigate } from '../lib/router.tsx';
import { useListFilter } from '../lib/useListFilter.ts';

type Filter = 'active' | 'bottled' | 'archived' | 'all';

const FILTER_LABELS: Record<Filter, string> = { active: 'Active', bottled: 'Bottled', archived: 'Archived', all: 'All' };

const SORTS = [
  { id: 'newest', label: 'Newest' },
  { id: 'rating', label: 'Rating' },
  { id: 'name', label: 'Name' },
  { id: 'status', label: 'Status' },
];

const statusOrder = (b: Batch) => BATCH_STATUSES.findIndex((s) => s.id === b.status);

/** A batch's shelf artwork: the vessel it's in (a carboy when there's none), or a book spine once archived. */
export function BatchArt({ batch, size, equipment: gear = [], timeline = [], photo = null }: { batch: Batch; size?: number; equipment?: Equipment[]; timeline?: BatchEvent[]; photo?: Photo | null }) {
  if (batch.status === 'archived') return <Book icon={batch.icon} extraIcons={batch.extraIcons} color={batch.color} size={size} photo={photo} />;
  const shape = shapeFor(vesselsOf(batch, gear)[0]?.vessel.vesselType);
  const carbonated = carbonationOf(timeline);
  return <VesselArt shape={shape} icon={batch.icon} extraIcons={batch.extraIcons} color={batch.color} level={fillLevel(batch.status)} fermenting={batch.status === 'primary'} carbonation={carbonated ? (carbonated.carbLevel ?? 'sparkling') : undefined} size={size} photo={photo} />;
}

export function statusLabel(batch: Batch): string {
  return BATCH_STATUSES.find((s) => s.id === batch.status)?.label ?? batch.status;
}

/** "Primary · Day 9", or "Planned · Starts Nov 23". */
export function batchSubtitle(batch: Batch): string {
  const label = statusLabel(batch);
  if (batch.status === 'planned') {
    return batch.startDate > today() ? `${label} · Starts ${fmtDateShort(batch.startDate)}` : label;
  }
  if (!isActive(batch.status)) return label;
  return `${label} · Day ${daysBetween(batch.startDate, today()) + 1}`;
}

export function BatchesScreen() {
  const { view, sort, setView, setSort } = usePrefs('batches', 'newest');
  const startingArt = useStartingArt();
  const sampled = hasSampleData(useSettings());
  const [filter, setFilter] = useListFilter<Filter>('batches', 'active');
  const data = useQuery(async () => ({ batches: await batches.list(), events: await events.list(), equipment: await equipment.list(), reminders: await reminders.list(), photos: await photoStore.list() }));
  const [reminding, setReminding] = useState<Reminder | true | null>(null);
  // The bell's drop-down, closed each time Batches opens.
  const [dueOpen, setDueOpen] = useState(false);
  const closeDue = useCallback(() => setDueOpen(false), []);
  const nutrientsOn = useFeature('nutrients');

  if (!data) return <TopBar title="Batches" />;

  const eventsByBatch = new Map<string, BatchEvent[]>();
  for (const event of data.events) {
    const list = eventsByBatch.get(event.batchId) ?? [];
    list.push(event);
    eventsByBatch.set(event.batchId, list);
  }
  // A sub-batch's readings start with those of the batch it was split from.
  for (const b of data.batches) if (b.parentId) eventsByBatch.set(b.id, timelineOf(b, data.batches, data.events).events);

  const inFilter = (b: Batch, f: Filter) =>
    f === 'all' ? true : f === 'active' ? isActive(b.status) : f === 'bottled' ? b.status === 'bottled' : b.status === 'archived';
  const counts = {
    active: data.batches.filter((b) => inFilter(b, 'active')).length,
    bottled: data.batches.filter((b) => inFilter(b, 'bottled')).length,
    archived: data.batches.filter((b) => inFilter(b, 'archived')).length,
    all: data.batches.length,
  };
  // Fall back to "all" when the chosen filter would hide every batch.
  // With nothing active, open on everything rather than an empty shelf.
  const shown: Filter = filter === 'active' && counts.active === 0 && counts.all > 0 ? 'all' : filter;

  const visible = data.batches
    .filter((b) => inFilter(b, shown))
    .sort((a, b) => {
      if (sort === 'rating') return byRating(a, b);
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'status') return statusOrder(a) - statusOrder(b) || b.startDate.localeCompare(a.startDate);
      return b.startDate.localeCompare(a.startDate);
    });

  const now = nowLocal();
  const { due, comingUp } = dueItems(data.reminders, data.batches, data.events, now, nutrientsOn);
  // Done in Due: open what it's for on its batch, such as the reading form.
  const act = (item: DueItem, action: BatchAction) => {
    if (!item.batch) return;
    setPendingAction(item.batch.id, action);
    navigate(`/batches/${item.batch.id}`);
  };
  const items: ShelfEntry[] = visible.map((batch) => {
    const timeline = eventsByBatch.get(batch.id) ?? [];
    const abv = batchAbv(batch, timeline);
    const estimated = abvEstimate(batch, timeline) != null;
    return {
      key: batch.id,
      to: `/batches/${batch.id}`,
      visual: <BatchArt batch={batch} equipment={data.equipment} timeline={eventsByBatch.get(batch.id)} photo={batch.coverPhotoId ? (data.photos.find((p) => p.id === batch.coverPhotoId && !p.deletedAt && p.bytes > 0) ?? null) : null} />,
      icons: iconsOf(batch),
      title: batch.name,
      subtitle: batchSubtitle(batch),
      meta: abv != null && batch.status !== 'planned' ? `${estimated ? '≈ ' : ''}${fmtPercent(abv)}` : undefined,
      rating: batch.rating,
      flag: dueBadge(dueFor(batch.id, due)),
    };
  });

  return (
    <>
      <TopBar title="Batches">
        {counts.all > 0 && <DueBell count={due.length} open={dueOpen} onToggle={() => setDueOpen(!dueOpen)} />}
        {counts.all > 0 && <ViewToggle value={view} onChange={setView} />}
      </TopBar>

      {counts.all === 0 ? (
        <EmptyState art={<Carboy {...startingArt} level={0.9} fermenting size={132} />} title="Your shelf is empty">
          <p>Start your first batch and it shows up here.</p>
          <Link to="/batches/new" className="btn btn-primary btn-block">
            <Icon name="plus" size={20} />
            Start a batch
          </Link>
          <section className="card bring-card">
            <h3>Already have a brew log?</h3>
            <BringIn onMeadCorner={() => navigate('/import')} />
          </section>
          <p>
            Just looking?{' '}
            <button
              type="button"
              className="link-button"
              onClick={async () => {
                await loadSampleData();
                toast(sampled ? 'Sample data restored' : 'Sample data added');
              }}
            >
              {sampled ? 'Restore sample data' : 'Load sample data'}
            </button>
          </p>
        </EmptyState>
      ) : (
        <>
          {dueOpen && <DueDrop due={due} comingUp={comingUp} onAct={act} onEdit={(r) => setReminding(r)} onAdd={() => setReminding(true)} onClose={closeDue} />}
          {reminding && <ReminderSheet batches={data.batches.filter((b) => isActive(b.status))} existing={reminding === true ? null : reminding} onClose={() => setReminding(null)} />}
          <div className="toolbar">
            <div className="chips" role="group" aria-label="Filter batches" data-tour="batch-filters">
              {(['active', 'bottled', 'archived', 'all'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={id === shown ? 'chip chip-on' : 'chip'}
                  aria-pressed={id === shown}
                  onClick={() => setFilter(id)}
                >
                  {FILTER_LABELS[id]} <span className="chip-count">{counts[id]}</span>
                </button>
              ))}
            </div>
            <SortSelect value={sort} options={SORTS} onChange={setSort} />
          </div>
          {items.length === 0 ? (
            <p className="muted list-empty">No {FILTER_LABELS[shown].toLowerCase()} batches.</p>
          ) : (
            <Collection view={view} items={items} />
          )}
        </>
      )}

      {counts.all > 0 && <Fab to="/batches/new" label="New batch" />}
    </>
  );
}
