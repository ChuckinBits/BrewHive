// Statistics (More, Statistics): your brewing in numbers, with pages for your yeasts and the people
// you share with. Bottles are the cellar's own stats.

import { Fragment, useId, useState, type ReactNode } from 'react';
import { linkOwners } from '../components/CloudLinks.tsx';
import { Stat, TopBar } from '../components/ui.tsx';
import { batches, cellar, events, ingredients, photos, pours, useFeature, useQuery, useSettings } from '../db/store.ts';
import type { Batch, LibraryIngredient, UnitSystem } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import {
  besideItsYeast,
  bottlesFilled,
  brewsOf,
  brewYears,
  overview,
  photosOf,
  rankYeasts,
  usedToFerment,
  yeastStats,
  type Best,
  type Overview,
  type Used,
  type YeastMeasure,
  type YeastStats,
} from '../lib/brewStats.ts';
import { litersToGallons } from '../lib/calc.ts';
import { bottles, countByType, inYear, ofType, people, pourYears } from '../lib/cellarStats.ts';
import { convert } from '../lib/cost.ts';
import { fmtDateShort, fmtPercent, fmtVolume, plural, today } from '../lib/format.ts';
import { averageTasting, peopleCount, tastedCount, tasters, tastingsByOthers } from '../lib/people.ts';
import { Link, navigate } from '../lib/router.tsx';
import { volumeUnitOf } from '../lib/units.ts';
import { publicLinks } from './PublicStats.tsx';
import { average, giftsText, MenuRow, PersonScreen, usePours, withYear, YearChips } from './CellarStats.tsx';

const HOME = '/statistics';
export const yeastPage = (key: string) => `${HOME}/yeast?of=${encodeURIComponent(key)}`;
const personPage = (name: string) => `${HOME}/person?who=${encodeURIComponent(name)}`;

const fmtDays = (n: number) => (n < 0.5 ? 'Same day' : plural(Math.round(n), 'day'));
const fmtRate = (rate: number) => `${rate < 10 ? rate.toFixed(1) : Math.round(rate)} pts/day`;
/** One decimal at most: totals and averages don't need more. */
const rounded = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString();
const fmtTotal = (liters: number, unit: 'gal' | 'L') => `${rounded(unit === 'gal' ? litersToGallons(liters) : liters)} ${unit}`;

function useBrews() {
  return useQuery(async () => {
    const [allBatches, allEvents, library] = [await batches.list(), await events.list(), await ingredients.list()];
    return { allBatches, allEvents, library, brews: brewsOf(allBatches, allEvents, library, today()) };
  });
}

/** "62 lb", or "6 gal" for a juice. Null for a trace. */
function fmtUsed(used: Used, units: UnitSystem): string | null {
  // Measured both ways: a gallon of juice weighs about 8.8 lb.
  if (used.pounds > 0) {
    const pounds = used.pounds + used.gallons * 8.8;
    const n = units === 'us' ? pounds : convert(pounds, 'lb', 'kg')!;
    return n < 0.05 ? null : `${rounded(n)} ${units === 'us' ? 'lb' : 'kg'}`;
  }
  const n = units === 'us' ? used.gallons : convert(used.gallons, 'gal', 'L')!;
  return n < 0.05 ? null : `${rounded(n)} ${units === 'us' ? 'gal' : 'L'}`;
}

function Facts({ title, rows }: { title: string; rows: ([string, ReactNode] | false | null)[] }) {
  const shown = rows.filter((r): r is [string, ReactNode] => !!r);
  if (shown.length === 0) return null;
  return (
    <section className="card">
      <h2>{title}</h2>
      <dl className="facts">
        {shown.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

/** How many of each kind of drink. A tap on one shows its styles. */
function WhatYouBrew({ kinds }: { kinds: Overview['kinds'] }) {
  const id = useId();
  const [tapped, setTapped] = useState<ReadonlyMap<string, boolean>>(new Map());
  if (kinds.length === 0) return null;
  return (
    <section className="card">
      <h2>What you brew</h2>
      <ul className="kind-list">
        {kinds.map(({ kind, count, styles }) => {
          // With only one kind, its styles are all there is to see.
          const open = tapped.get(kind) ?? kinds.length === 1;
          const most = Math.max(...styles.map((s) => s.count));
          return (
            <li key={kind}>
              <button type="button" className="kind-toggle" aria-expanded={open} aria-controls={open ? `${id}-${kind}` : undefined} onClick={() => setTapped(new Map(tapped).set(kind, !open))}>
                <Icon name="chevron" size={18} />
                <span>{kind}</span>
                <strong>{count}</strong>
              </button>
              {open && (
                <ul className="style-bars" id={`${id}-${kind}`}>
                  {styles.map((s) => (
                    <li key={s.style}>
                      <span>{s.style}</span>
                      <span className="style-bar" aria-hidden="true">
                        <span style={{ width: `${(s.count / most) * 100}%` }} />
                      </span>
                      <strong>{s.count}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function StatisticsScreen({ year }: { year: string | null }) {
  const data = useBrews();
  const allPours = usePours();
  const more = useQuery(async () => ({ entries: await cellar.list(), pours: await pours.list(), photos: await photos.list(), links: await linkOwners() }));
  const settings = useSettings();
  if (!data || !allPours || !more) return <TopBar title="Statistics" back="/more" />;
  const { brews: allBrews, allEvents, library } = data;
  const tastings = tastingsByOthers(allEvents, data.allBatches);
  const years = [...new Set([...brewYears(allBrews), ...pourYears(allPours), ...more.entries.map((e) => e.bottledDate.slice(0, 4)).filter(Boolean), ...tastings.map((t) => t.event.date.slice(0, 4))])].sort().reverse();
  // The counts come from BrewHive Cloud, which is only asked once the page is opened. They have no years.
  const shared = !year && publicLinks(more.links).length > 0 && <MenuRow to={`${HOME}/public`} icon="share" title="Public recipes" about="How often yours are viewed and added" />;
  if (years.length === 0)
    return (
      <>
        <TopBar title="Statistics" back="/more" />
        {shared}
        <p className="muted list-empty">Nothing to count yet. Start a batch, and its numbers show here.</p>
      </>
    );

  const brews = year ? allBrews.filter((b) => b.batch.startDate.startsWith(year)) : allBrews;
  const unit = volumeUnitOf(settings);
  const o = overview(brews);
  const filled = bottlesFilled(more.entries, more.pours, year);
  const count = countByType(inYear(allPours, year));
  const taken = photosOf(brews, more.photos);
  const yeasts = yeastStats(allBrews);
  const topYeast = rankYeasts(yeasts, 'rating').ranked[0];
  const gifts = ofType(inYear(allPours, year), 'gifted');
  const feedback = year ? tastings.filter((t) => t.event.date.startsWith(year)) : tastings;
  const persons = peopleCount(gifts, feedback);
  const topPerson = people(gifts).find((p) => p.name);
  const topTaster = tasters(feedback)[0];
  const used = usedToFerment(brews, allEvents, library)
    .map((u): [string, string | null] => [u.name, fmtUsed(u, settings.units)])
    .filter((u): u is [string, string] => u[1] != null)
    .slice(0, 3);
  const best = (label: string, record: Best | null, value: (n: number) => string): [string, ReactNode] | null =>
    record && [
      label,
      <>
        <Link to={`/batches/${record.batch.id}`}>{record.batch.name}</Link>
        <span className="facts-sub">{value(record.value)}</span>
      </>,
    ];
  return (
    <>
      <TopBar title="Statistics" back="/more" />
      <YearChips years={years} year={year} to={HOME} />
      <div className="stats stats-3">
        <Stat label={o.brews === 1 ? 'Batch' : 'Batches'} value={o.brews} />
        <Stat label="Brewed" value={fmtTotal(o.volumeL, unit)} />
        <Stat label={filled === 1 ? 'Bottle filled' : 'Bottles filled'} value={filled.toLocaleString()} />
      </div>
      {/* Yeasts take all the brews they can get, so they aren't split by year. */}
      {yeasts.length > 0 && !year && <MenuRow to={`${HOME}/yeasts`} icon="yeast" title="Yeasts" about={topYeast ? `${yeasts.length} used, ${topYeast.name} is rated highest` : `${yeasts.length} used`} />}
      {allPours.length > 0 && <MenuRow to={withYear('/cellar-stats', year)} icon="glass" title="Bottles" about={`${count.drank} drank, ${count.gifted} gifted, ${count.competition} in competitions`} />}
      {persons > 0 && (
        <MenuRow
          to={withYear(`${HOME}/people`, year)}
          icon="people"
          title="People"
          about={persons === 1 ? '1 person' : `${persons} people, ${topPerson ? `${topPerson.name} got the most bottles` : `${topTaster.name} gave the most feedback`}`}
        />
      )}
      {shared}
      <Facts
        title="Averages"
        rows={[
          o.averageVolumeL != null && ['Batch size', fmtTotal(o.averageVolumeL, unit)],
          o.abv != null && ['ABV', fmtPercent(o.abv)],
          o.rating != null && ['Rating', average(o.rating)],
          o.days != null && ['Time to FG', fmtDays(o.days)],
          taken > 0 && o.brews > 0 && ['Photos per batch', rounded(taken / o.brews)],
        ]}
      />
      <WhatYouBrew kinds={o.kinds} />
      <Facts title="Most used to ferment" rows={used} />
      <Facts
        title="Records"
        rows={[
          best('Highest rated', o.records.rated, average),
          best('Strongest', o.records.strongest, (n) => fmtPercent(n)),
          best('Fastest to FG', o.records.fastest, fmtDays),
          best('Biggest', o.records.biggest, (n) => fmtVolume(n, unit)),
        ]}
      />
    </>
  );
}

// --- Yeasts

/** On a yeast's ingredient page: how it has done, once a batch has it. */
export function YeastStatsLink({ item }: { item: LibraryIngredient }) {
  const data = useBrews();
  const y = data && yeastStats(data.brews).find((x) => x.key === item.id);
  if (!y) return null;
  const about = [y.brews.length > 0 ? plural(y.brews.length, 'batch', 'batches') : 'Only with another yeast', y.rating != null && `rated ${average(y.rating)}`, y.days != null && `${fmtDays(y.days)} to FG`].filter(Boolean).join(', ');
  return <MenuRow to={yeastPage(y.key)} icon="chart" title="Stats" about={about} />;
}

/** At the foot of a batch's Stats: its yeast, and how it did next to your others with it. */
export function YeastBeside({ batch }: { batch: Batch }) {
  const data = useBrews();
  const beside = data && besideItsYeast(batch, data.brews);
  if (!beside) return null;
  const { yeast, others, days } = beside;
  const than = others === 1 ? 'your other batch' : `your ${others} others`;
  const about = days == null ? `In ${plural(others, 'other batch', 'other batches')}` : days === 0 ? `Reached FG as fast as ${than}` : `Reached FG ${plural(Math.abs(days), 'day')} ${days > 0 ? 'slower' : 'faster'} than ${than}`;
  return (
    <Link to={yeastPage(yeast.key)} className="library-row equipment-row yeast-beside">
      <span className="equipment-text">
        <span className="library-name">{yeast.name}</span>
        <span className="muted">{about}</span>
      </span>
      <Icon name="chevron" size={18} />
    </Link>
  );
}

const MEASURES: { id: YeastMeasure; label: string; best: string; value: (n: number) => string; about: string; one: string; none: string }[] = [
  { id: 'rating', label: 'Rating', best: 'Highest rated', value: average, about: 'Averages of the ratings you gave your batches.', one: 'Only one rated so far', none: 'Not rated yet' },
  { id: 'days', label: 'Speed', best: 'Fastest to final gravity', value: fmtDays, about: 'From the start to the final gravity reading, on average. Temperature and the starting gravity count too, not only the yeast.', one: 'Only one finished so far', none: 'Not finished yet' },
  { id: 'abv', label: 'ABV', best: 'Highest ABV', value: (n) => fmtPercent(n), about: 'The highest each one reached, by its final gravity reading.', one: 'Only one finished so far', none: 'Not finished yet' },
  { id: 'attenuation', label: 'Attenuation', best: 'Highest attenuation', value: (n) => `${Math.round(n)}%`, about: 'How much of the sugar it ate, on average.', one: 'Only one finished so far', none: 'Not finished yet' },
];

export function YeastsScreen({ by }: { by: string | null }) {
  const data = useBrews();
  if (!data) return <TopBar title="Your yeasts" back={HOME} />;
  const measure = MEASURES.find((m) => m.id === by) ?? MEASURES[0];
  const yeasts = yeastStats(data.brews);
  const { ranked, single, none } = rankYeasts(yeasts, measure.id);
  const longest = measure.id === 'rating' ? 10 : Math.max(...yeasts.map((y) => y[measure.id] ?? 0));
  const about = (y: YeastStats) =>
    [
      y.brews.length > 0 ? plural(y.brews.length, 'batch', 'batches') : 'Only with another yeast',
      measure.id !== 'rating' && y.rating != null && `rated ${average(y.rating)}`,
      measure.id === 'days' ? y.rate != null && fmtRate(y.rate) : y.days != null && `${fmtDays(y.days)} to FG`,
      measure.id === 'rating' && y.abv != null && `up to ${fmtPercent(y.abv)}`,
    ]
      .filter(Boolean)
      .join(' · ');
  const group = (title: string, list: YeastStats[]) =>
    list.length > 0 && (
      <section className="card">
        <h2>{title}</h2>
        <ul className="library-list">
          {list.map((y) => (
            <li key={y.key}>
              <Link to={yeastPage(y.key)} className="library-row yeast-row">
                <span className="yeast-text">
                  <span className="yeast-head">
                    <span className="library-name">{y.name}</span>
                    {y[measure.id] != null && <strong>{measure.value(y[measure.id]!)}</strong>}
                  </span>
                  {y[measure.id] != null && (
                    <span className="yeast-bar" aria-hidden="true">
                      <span style={{ width: `${longest > 0 ? (y[measure.id]! / longest) * 100 : 0}%` }} />
                    </span>
                  )}
                  <span className="muted">{about(y)}</span>
                </span>
                <Icon name="chevron" size={18} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      <TopBar title="Your yeasts" back={HOME} />
      {yeasts.length === 0 ? (
        <p className="muted list-empty">No yeast in any batch yet. Add one to a batch's ingredients, and it shows here.</p>
      ) : (
        <>
          <div className="chips stats-years" role="group" aria-label="Compare by">
            {MEASURES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={m === measure ? 'chip chip-on' : 'chip'}
                aria-pressed={m === measure}
                onClick={() => navigate(`${HOME}/yeasts?by=${m.id}`, { replace: true })}
              >
                {m.label}
              </button>
            ))}
          </div>
          {group(measure.best, ranked)}
          {group(measure.one, single)}
          {group(measure.none, none)}
          <p className="muted stats-total">{measure.about}</p>
        </>
      )}
    </>
  );
}

export function YeastScreen({ of }: { of: string }) {
  const data = useBrews();
  const targets = useFeature('targets');
  const back = `${HOME}/yeasts`;
  if (!data) return <TopBar title="Yeast" back={back} />;
  const y = yeastStats(data.brews).find((x) => x.key === of);
  if (!y)
    return (
      <>
        <TopBar title="Yeast" back={back} />
        <p className="muted list-empty">No batch has this yeast.</p>
      </>
    );
  const row = (batch: Batch, about: string, rating: number | null) => (
    <li key={batch.id}>
      <Link to={`/batches/${batch.id}`} className="library-row equipment-row">
        <span className="equipment-text">
          <span className="library-name">{batch.name}</span>
          <span className="muted">{about}</span>
        </span>
        {rating != null && <strong>{average(rating)}</strong>}
        <Icon name="chevron" size={18} />
      </Link>
    </li>
  );
  return (
    <>
      <TopBar title={y.name} back={back} />
      <div className="stats stats-3">
        <Stat label="Average rating" value={y.rating == null ? '–' : average(y.rating)} />
        <Stat label="Days to FG" value={y.days == null ? '–' : Math.round(y.days)} />
        <Stat label="Attenuation" value={y.attenuation == null ? '–' : `${Math.round(y.attenuation)}%`} />
      </div>
      <Facts
        title="How it ferments"
        rows={[
          y.abv != null && ['ABV', fmtPercent(y.lowAbv) === fmtPercent(y.abv) ? fmtPercent(y.abv) : `${fmtPercent(y.lowAbv)} to ${fmtPercent(y.abv)}`],
          y.rate != null && ['Average rate', fmtRate(y.rate)],
          targets && y.aimed > 0 && ['Reached target FG', `${y.reached} of ${y.aimed}`],
        ]}
      />
      {y.brews.length > 0 && (
        <section className="card">
          <h2>Batches</h2>
          <ul className="library-list">
            {[...y.brews]
              .map((b) => ({ brew: b, one: yeastStats([b]).find((x) => x.key === y.key) }))
              .sort((a, b) => (b.one?.rating ?? -1) - (a.one?.rating ?? -1))
              .map(({ brew, one }) =>
                row(brew.batch, [brew.batch.style, one?.days != null ? fmtDays(one.days) : 'Not finished', one?.abv != null && fmtPercent(one.abv)].filter(Boolean).join(' · '), one?.rating ?? null),
              )}
          </ul>
        </section>
      )}
      {y.shared.length > 0 && (
        <section className="card">
          <h2>With another yeast too</h2>
          <p className="field-hint">Not counted above, as there's no telling which yeast did the work.</p>
          <ul className="library-list">{y.shared.map((b) => row(b, b.style || fmtDateShort(b.startDate), null))}</ul>
        </section>
      )}
    </>
  );
}

// --- People

export function PeopleScreen({ year }: { year: string | null }) {
  const all = usePours();
  const feedback = useQuery(async () => tastingsByOthers(await events.list(), await batches.list()));
  if (!all || !feedback) return <TopBar title="People" back={HOME} />;
  const gifts = ofType(inYear(all, year), 'gifted');
  const tastings = year ? feedback.filter((t) => t.event.date.startsWith(year)) : feedback;
  const years = [...new Set([...pourYears(ofType(all, 'gifted')), ...feedback.map((t) => t.event.date.slice(0, 4))])].sort().reverse();
  const count = peopleCount(gifts, tastings);
  const row = (key: string, name: string, about: string, value: number) => (
    <li key={key}>
      <Link to={personPage(name)} className="library-row equipment-row">
        <span className="equipment-text">
          <span className={name ? 'library-name' : 'library-name muted'}>{name || 'No name'}</span>
          <span className="muted">{about}</span>
        </span>
        <strong>{value}</strong>
        <Icon name="chevron" size={18} />
      </Link>
    </li>
  );
  return (
    <>
      <TopBar title="People" back={withYear(HOME, year)} />
      <YearChips years={years} year={year} to={`${HOME}/people`} />
      <div className="stats stats-3">
        <Stat label={count === 1 ? 'Person' : 'People'} value={count} />
        <Stat label={bottles(gifts) === 1 ? 'Bottle gifted' : 'Bottles gifted'} value={bottles(gifts)} />
        <Stat label={tastings.length === 1 ? 'Tasting' : 'Tastings'} value={tastings.length} />
      </div>
      {gifts.length > 0 && (
        <section className="card">
          <h2>Most bottles gifted</h2>
          <ul className="library-list">
            {people(gifts).map((p) => row(p.name.toLocaleLowerCase(), p.name, p.name ? giftsText(p.gifts) : 'Tap to add who got them', bottles(p.gifts)))}
          </ul>
        </section>
      )}
      <section className="card">
        <h2>Most tasting feedback</h2>
        {tastings.length === 0 ? (
          <p className="muted">Say who tasted it when you log a tasting, and they show here.</p>
        ) : (
          <ul className="library-list">
            {tasters(tastings).map((t) => {
              const rating = averageTasting(t.tastings);
              return row(t.name.toLocaleLowerCase(), t.name, `${plural(tastedCount(t.tastings), 'brew')}${rating == null ? '' : `, ${average(rating)} average rating`}`, t.tastings.length);
            })}
          </ul>
        )}
      </section>
    </>
  );
}

export const StatisticsPersonScreen = ({ who }: { who: string }) => <PersonScreen who={who} back={`${HOME}/people`} page={personPage} />;
