// Public recipes in Statistics: how often the recipes you listed were viewed and added. BrewHive Cloud
// keeps only the totals, and gives them to whoever has the link's delete code: your own devices.

import { useEffect, useState } from 'react';
import { linkOwners, type NamedOwner } from '../components/CloudLinks.tsx';
import { Stat, TopBar } from '../components/ui.tsx';
import type { ShortLink } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { CloudError, listingOf, type ListingStatus } from '../lib/cloud.ts';
import { plural } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';

const BACK = '/statistics';

/** The links that could be in Public Recipes, with whose they are. */
export const publicLinks = (owners: NamedOwner[]): { owner: NamedOwner; link: ShortLink }[] => owners.flatMap((owner) => owner.links.filter((l) => l.public).map((link) => ({ owner, link })));

interface Counted {
  owner: NamedOwner;
  /** How many of its links are in Public Recipes now. */
  listed: number;
  hidden: boolean;
  views: number;
  added: number;
  likes: number;
}

/** One row for each recipe, however many links it has had. The ones never listed are left out. */
async function countAll(): Promise<Counted[]> {
  const all = await Promise.all(
    publicLinks(await linkOwners()).map(async ({ owner, link }) => {
      const status = await listingOf(link).catch((e: unknown): ListingStatus | null => {
        // Taken down, or deleted from another device.
        if (e instanceof CloudError && e.why === 'missing') return null;
        throw e;
      });
      return { owner, status };
    }),
  );
  const rows = new Map<string, Counted>();
  for (const { owner, status } of all) {
    if (!status || (!status.listed && !status.views && !status.added && !status.likes)) continue;
    const row = rows.get(owner.id) ?? { owner, listed: 0, hidden: false, views: 0, added: 0, likes: 0 };
    const hidden = status.state === 'hidden' || status.state === 'off';
    if (status.listed && !hidden) row.listed++;
    if (status.listed && hidden) row.hidden = true;
    row.views += status.views;
    row.added += status.added;
    row.likes += status.likes;
    rows.set(owner.id, row);
  }
  return [...rows.values()].sort((a, b) => b.views - a.views || b.added - a.added || a.owner.name.localeCompare(b.owner.name));
}

const about = (r: Counted) => [r.added ? `Added to BrewHive ${plural(r.added, 'time')}` : 'Not added by anyone yet', r.likes > 0 && plural(r.likes, 'like'), !r.listed && (r.hidden ? 'hidden after reports' : 'off the list now')].filter(Boolean).join(' · ');

export function PublicStatsScreen() {
  const [rows, setRows] = useState<Counted[] | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    countAll().then(
      (got) => live && setRows(got),
      (e: unknown) => {
        if (!live) return;
        if (!(e instanceof CloudError)) console.error(e);
        setError(e instanceof CloudError ? (e.why === 'offline' ? 'You’re offline. These numbers need the internet.' : e.message) : 'Something went wrong. Try again.');
      },
    );
    return () => {
      live = false;
    };
  }, [tries]);

  const total = (of: 'views' | 'added' | 'likes') => (rows ?? []).reduce((n, r) => n + r[of], 0).toLocaleString();
  return (
    <>
      <TopBar title="Your public recipes" back={BACK} />
      {error && (
        <div className="form-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-small" onClick={() => setTries(tries + 1)}>
            Try again
          </button>
        </div>
      )}
      {!error && !rows && (
        <p className="muted list-empty" role="status">
          Fetching the numbers…
        </p>
      )}
      {!error && rows?.length === 0 && <p className="muted list-empty">None of your recipes are in Public Recipes. To list one, share it and pick Public recipe.</p>}
      {!error && rows && rows.length > 0 && (
        <>
          <div className="stats">
            <Stat label="Listed" value={rows.filter((r) => r.listed).length} />
            <Stat label="Views" value={total('views')} />
            <Stat label="Times added" value={total('added')} />
            <Stat label="Likes" value={total('likes')} />
          </div>
          <section className="card">
            <h2>Most viewed</h2>
            <ul className="library-list">
              {rows.map((r) => (
                <li key={r.owner.id}>
                  <Link to={`/${r.owner.kind === 'recipe' ? 'recipes' : 'batches'}/${r.owner.id}`} className="library-row yeast-row">
                    <span className="yeast-text">
                      <span className="yeast-head">
                        <span className="library-name">{r.owner.name}</span>
                        <strong>{plural(r.views, 'view')}</strong>
                      </span>
                      <span className="muted">{about(r)}</span>
                    </span>
                    <Icon name="chevron" size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <p className="muted stats-total">
            Counted while a recipe is in Public Recipes, from when BrewHive started counting. Only totals are kept, never who looked, and only you see them. Likes are public. The numbers are close, not exact: your own views count too, and so do some programs.
          </p>
        </>
      )}
    </>
  );
}
