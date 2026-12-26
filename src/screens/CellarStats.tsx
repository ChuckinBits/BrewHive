// Cellar stats: how many bottles were drunk, gifted and entered in competitions, with a page for each.

import { useState } from 'react';
import { LastBottleSheet, PourSheet } from '../components/PourSheet.tsx';
import { Field, RatingBadge, Sheet, Stat, TopBar, toast } from '../components/ui.tsx';
import { batches, cellar, events, pours, useQuery } from '../db/store.ts';
import type { Batch } from '../db/types.ts';
import { Icon, type IconName } from '../icons/Icon.tsx';
import {
  averageRating,
  awardCount,
  bottles,
  brewCount,
  competitionCount,
  countByType,
  favorites,
  giftsTo,
  inYear,
  livePours,
  ofType,
  people,
  pourYears,
  type PourOf,
} from '../lib/cellarStats.ts';
import { pourDay } from '../lib/cellar.ts';
import { fmtDate, fmtDateShort, fmtRating, plural } from '../lib/format.ts';
import { averageTasting, tastingsBy, tastingsByOthers } from '../lib/people.ts';
import { Link, navigate } from '../lib/router.tsx';

const HOME = '/cellar-stats';
const LATEST = 10;

export const withYear = (to: string, year: string | null) => (year ? `${to}?year=${year}` : to);
const personPage = (name: string) => `${HOME}/gifted/person?who=${encodeURIComponent(name)}`;
export const average = (rating: number) => fmtRating(Math.round(rating * 10) / 10);

export function usePours(): PourOf[] | undefined {
  return useQuery(async () => livePours(await pours.list(), await cellar.list()));
}

/** "2 brews, last on Nov 16". */
export const giftsText = (gifts: PourOf[]) => plural(brewCount(gifts), 'brew') + (gifts[0].pour.date ? `, last on ${fmtDateShort(gifts[0].pour.date)}` : '');

/** All time, or one year: kept in the address, so it carries from page to page. */
export function YearChips({ years, year, to }: { years: string[]; year: string | null; to: string }) {
  if (years.length < 2 && !year) return null;
  return (
    <div className="chips stats-years" role="group" aria-label="Year">
      {[null, ...years].map((y) => (
        <button key={y ?? 'all'} type="button" className={y === year ? 'chip chip-on' : 'chip'} aria-pressed={y === year} onClick={() => navigate(withYear(to, y), { replace: true })}>
          {y ?? 'All time'}
        </button>
      ))}
    </div>
  );
}

/** Pours as rows that open to edit. */
function PourList({ list, icon, title }: { list: PourOf[]; icon: IconName; title: (x: PourOf) => string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [askArchive, setAskArchive] = useState<Batch | null>(null);
  const open = list.find((x) => x.pour.id === editing);
  return (
    <>
      <ol className="timeline">
        {list.map((x) => {
          const { pour, entry } = x;
          const heading = title(x);
          return (
            <li key={pour.id} className="timeline-row">
              <button type="button" className="timeline-entry" onClick={() => setEditing(pour.id)} aria-label={`Edit ${heading}, ${fmtDate(pour.date) || 'no date'}`}>
                <span className="timeline-icon">
                  <Icon name={icon} size={20} />
                </span>
                <span className="timeline-body">
                  <span className="timeline-head">
                    <strong className="timeline-title">
                      <span>{heading}</span>
                      <RatingBadge rating={pour.rating} small />
                    </strong>
                    <time dateTime={pour.date || undefined}>{pourDay(pour)}</time>
                  </span>
                  {pour.result && <span className="timeline-note pour-result">{pour.result}</span>}
                  {pour.type === 'competition' && (
                    <span className="timeline-note">
                      {entry.name}, {plural(pour.count, 'bottle')}
                    </span>
                  )}
                  {pour.note && <span className="timeline-note">{pour.note}</span>}
                </span>
                <span className="timeline-edit">
                  <Icon name="edit" size={18} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {open && <PourSheet entry={open.entry} existing={open.pour} onClose={() => setEditing(null)} onLastBottle={setAskArchive} />}
      {askArchive && <LastBottleSheet batch={askArchive} onClose={() => setAskArchive(null)} />}
    </>
  );
}

export function MenuRow({ to, icon, title, about, count }: { to: string; icon: IconName; title: string; about: string; count?: number }) {
  return (
    <Link to={to} className="card more-link">
      <span className="timeline-icon">
        <Icon name={icon} size={20} />
      </span>
      <span className="more-link-text">
        <strong>{title}</strong>
        <span className="muted">{about}</span>
      </span>
      {count != null && <strong className="stats-count">{count}</strong>}
      <Icon name="chevron" size={18} />
    </Link>
  );
}

export function CellarStatsScreen({ year }: { year: string | null }) {
  const all = usePours();
  if (!all) return <TopBar title="Stats" back="/cellar" />;
  const list = inYear(all, year);
  const count = countByType(list);
  const drank = ofType(list, 'drank');
  const gifted = ofType(list, 'gifted');
  const rating = averageRating(drank);
  const named = people(list).filter((p) => p.name).length;
  const awards = awardCount(list);
  const total = bottles(list);
  const say = (...parts: (string | false)[]) => parts.filter(Boolean).join(', ') || 'None yet';
  return (
    <>
      <TopBar title="Stats" back="/cellar" />
      <YearChips years={pourYears(all)} year={year} to={HOME} />
      <MenuRow to={withYear(`${HOME}/drank`, year)} icon="glass" title="Drank" count={count.drank} about={say(drank.length > 0 && plural(brewCount(drank), 'brew'), rating != null && `${average(rating)} average rating`)} />
      <MenuRow
        to={withYear(`${HOME}/gifted`, year)}
        icon="gift"
        title="Gifted"
        count={count.gifted}
        about={say(named > 0 && plural(named, 'person', 'people'), gifted.length > 0 && plural(brewCount(gifted), 'brew'))}
      />
      <MenuRow
        to={withYear(`${HOME}/competitions`, year)}
        icon="trophy"
        title="Competitions"
        count={count.competition}
        about={say(count.competition > 0 && plural(competitionCount(list), 'competition'), awards > 0 && plural(awards, 'award'))}
      />
      <p className="muted stats-total">{total === 0 ? 'No bottles have left the cellar yet.' : `${plural(total, 'bottle')} ${total === 1 ? 'has' : 'have'} left the cellar${year ? ` in ${year}` : ''}.`}</p>
      {count.unsaid > 0 && <p className="muted stats-total">{count.unsaid} of them {count.unsaid === 1 ? "doesn't" : "don't"} say where. You can add it under Pours on their page in the Cellar.</p>}
      {!year && list.some((x) => !x.pour.date) && <p className="muted stats-total">Bottles gone before you imported them have no date, so they count under All time, not in a year.</p>}
    </>
  );
}

export function DrankScreen({ year }: { year: string | null }) {
  const all = usePours();
  const [showAll, setShowAll] = useState(false);
  if (!all) return <TopBar title="Drank" back={HOME} />;
  const list = ofType(inYear(all, year), 'drank');
  const rating = averageRating(list);
  const best = favorites(list);
  return (
    <>
      <TopBar title="Drank" back={withYear(HOME, year)} />
      <YearChips years={pourYears(all)} year={year} to={`${HOME}/drank`} />
      <div className="stats stats-3">
        <Stat label={bottles(list) === 1 ? 'Bottle' : 'Bottles'} value={bottles(list)} />
        <Stat label={brewCount(list) === 1 ? 'Brew' : 'Brews'} value={brewCount(list)} />
        <Stat label="Average rating" value={rating == null ? '–' : average(rating)} />
      </div>
      {list.length === 0 ? (
        <p className="muted list-empty">No bottles logged as drank{year ? ` in ${year}` : ' yet'}.</p>
      ) : (
        <>
          <section className="card">
            <h2>Your favorites</h2>
            {best.length === 0 ? (
              <p className="muted">Rate a bottle when you log it, and your favorites show here.</p>
            ) : (
              <ul className="library-list">
                {best.map((f) => (
                  <li key={f.entry.id}>
                    <Link to={`/cellar/${f.entry.id}`} className="library-row equipment-row">
                      <span className="equipment-text">
                        <span className="library-name">{f.entry.name}</span>
                        <span className="muted">{plural(f.bottles, 'bottle')}</span>
                      </span>
                      <strong>{average(f.rating)}</strong>
                      <Icon name="chevron" size={18} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card">
            <h2>Latest</h2>
            <PourList list={showAll ? list : list.slice(0, LATEST)} icon="glass" title={({ pour, entry }) => (pour.count === 1 ? entry.name : `${pour.count} bottles of ${entry.name}`)} />
            {!showAll && list.length > LATEST && (
              <button type="button" className="btn btn-block" onClick={() => setShowAll(true)}>
                Show all {list.length}
              </button>
            )}
          </section>
        </>
      )}
    </>
  );
}

export function GiftedScreen({ year }: { year: string | null }) {
  const all = usePours();
  if (!all) return <TopBar title="Gifted" back={HOME} />;
  const list = ofType(inYear(all, year), 'gifted');
  const who = people(list);
  const named = who.filter((p) => p.name).length;
  return (
    <>
      <TopBar title="Gifted" back={withYear(HOME, year)} />
      <YearChips years={pourYears(all)} year={year} to={`${HOME}/gifted`} />
      <div className="stats stats-3">
        <Stat label={bottles(list) === 1 ? 'Bottle' : 'Bottles'} value={bottles(list)} />
        <Stat label={named === 1 ? 'Person' : 'People'} value={named} />
        <Stat label={brewCount(list) === 1 ? 'Brew' : 'Brews'} value={brewCount(list)} />
      </div>
      {who.length === 0 ? (
        <p className="muted list-empty">No bottles gifted{year ? ` in ${year}` : ' yet'}.</p>
      ) : (
        <section className="card">
          <h2>Who got what</h2>
          <ul className="library-list">
            {who.map((p) => (
              <li key={p.name.toLocaleLowerCase()}>
                <Link to={personPage(p.name)} className="library-row equipment-row">
                  <span className="equipment-text">
                    <span className={p.name ? 'library-name' : 'library-name muted'}>{p.name || 'No name'}</span>
                    <span className="muted">{p.name ? giftsText(p.gifts) : 'Tap to add who got them'}</span>
                  </span>
                  <strong>{bottles(p.gifts)}</strong>
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** One person: the bottles they were gifted, and what they thought of your brews. Opened from Gifted, and from People in Statistics. */
export function PersonScreen({ who, back, page }: { who: string; back: string; page: (name: string) => string }) {
  const all = usePours();
  const feedback = useQuery(async () => tastingsByOthers(await events.list(), await batches.list()));
  const [renaming, setRenaming] = useState(false);
  const title = who || 'No name';
  if (!all || !feedback) return <TopBar title={title} back={back} />;
  const list = giftsTo(all, who);
  const tastings = who ? tastingsBy(feedback, who) : [];
  const rating = averageTasting(tastings);
  return (
    <>
      <TopBar title={title} back={back} />
      {list.length + tastings.length === 0 ? (
        <p className="muted list-empty">{who ? `Nothing for ${who}.` : 'Every gift says who got it.'}</p>
      ) : (
        <>
          <div className="stats stats-3">
            <Stat label={bottles(list) === 1 ? 'Bottle' : 'Bottles'} value={bottles(list)} />
            {tastings.length > 0 ? (
              <>
                <Stat label={tastings.length === 1 ? 'Tasting' : 'Tastings'} value={tastings.length} />
                <Stat label="Average rating" value={rating == null ? '–' : average(rating)} />
              </>
            ) : (
              <>
                <Stat label={brewCount(list) === 1 ? 'Brew' : 'Brews'} value={brewCount(list)} />
                <Stat label="Last gift" value={pourDay(list[0].pour)} />
              </>
            )}
          </div>
          {tastings.length > 0 && (
            <section className="card">
              <h2>What {who} thought</h2>
              <ol className="timeline">
                {tastings.map(({ event, batch }) => (
                  <li key={event.id} className="timeline-row">
                    <Link to={`/batches/${batch.id}?entry=${event.id}`} className="timeline-entry" aria-label={`${batch.name}, ${fmtDate(event.date)}`}>
                      <span className="timeline-icon">
                        <Icon name="glass" size={20} />
                      </span>
                      <span className="timeline-body">
                        <span className="timeline-head">
                          <strong className="timeline-title">
                            <span>{batch.name}</span>
                            <RatingBadge rating={event.rating} small />
                          </strong>
                          <time dateTime={event.date}>{fmtDateShort(event.date)}</time>
                        </span>
                        {event.note && <span className="timeline-note">{event.note}</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {list.length > 0 && (
            <section className="card">
              <h2>{who ? `Bottles for ${who}` : 'Tap one to say who got it'}</h2>
              <PourList list={list} icon="gift" title={({ pour, entry }) => `${plural(pour.count, 'bottle')} of ${entry.name}`} />
            </section>
          )}
          {who && (
            <div className="button-row">
              <button type="button" className="btn" onClick={() => setRenaming(true)}>
                Rename
              </button>
            </div>
          )}
        </>
      )}
      {renaming && <RenameSheet who={who} page={page} onClose={() => setRenaming(false)} />}
    </>
  );
}

export const GiftedToScreen = ({ who }: { who: string }) => <PersonScreen who={who} back={`${HOME}/gifted`} page={personPage} />;

/** Changes a person's name on every bottle they were given and every tasting. Another person's name puts the two together. */
function RenameSheet({ who, page, onClose }: { who: string; page: (name: string) => string; onClose: () => void }) {
  const [name, setName] = useState(who);
  const all = usePours() ?? [];
  const feedback = useQuery(async () => tastingsByOthers(await events.list(), await batches.list())) ?? [];
  const next = name.trim();
  const changed = next !== '' && next.toLocaleLowerCase() !== who.trim().toLocaleLowerCase();
  const hint = !changed
    ? undefined
    : giftsTo(all, next).length > 0
      ? `You've gifted ${next} bottles too. They'll all be listed together.`
      : tastingsBy(feedback, next).length > 0
        ? `${next} has given you feedback too. It'll all be listed together.`
        : undefined;
  const save = async () => {
    if (!next) return;
    for (const { pour } of giftsTo(all, who)) await pours.save({ ...pour, givenTo: next });
    for (const { event } of tastingsBy(feedback, who)) await events.save({ ...event, taster: next });
    onClose();
    navigate(page(next), { replace: true });
    toast('Name changed');
  };
  return (
    <Sheet title="Rename" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name" hint={hint}>
          <input type="text" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <button type="submit" className="btn btn-primary btn-block" disabled={!next}>
          Save name
        </button>
      </form>
    </Sheet>
  );
}

export function CompetitionsScreen({ year }: { year: string | null }) {
  const all = usePours();
  if (!all) return <TopBar title="Competitions" back={HOME} />;
  const list = ofType(inYear(all, year), 'competition');
  const awards = awardCount(list);
  return (
    <>
      <TopBar title="Competitions" back={withYear(HOME, year)} />
      <YearChips years={pourYears(all)} year={year} to={`${HOME}/competitions`} />
      <div className="stats stats-3">
        <Stat label={bottles(list) === 1 ? 'Bottle' : 'Bottles'} value={bottles(list)} />
        <Stat label={competitionCount(list) === 1 ? 'Competition' : 'Competitions'} value={competitionCount(list)} />
        <Stat label={awards === 1 ? 'Award' : 'Awards'} value={awards} />
      </div>
      {list.length === 0 ? (
        <p className="muted list-empty">No bottles entered in a competition{year ? ` in ${year}` : ' yet'}.</p>
      ) : (
        <section className="card">
          <h2>Entries</h2>
          <PourList list={list} icon="trophy" title={({ pour }) => pour.competition || 'Competition'} />
        </section>
      )}
    </>
  );
}
