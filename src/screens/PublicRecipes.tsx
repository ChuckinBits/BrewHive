// Public Recipes: what people chose to list for everyone, searched on BrewHive Cloud. Opening one shows
// the same preview as any shared recipe, and nothing is saved until you add it. It works with BrewHive
// Cloud Sharing off, as nothing of yours is sent but the search. Nothing is asked for until it's opened.

import { useEffect, useRef, useState } from 'react';
import { Collection, SortSelect, ViewToggle, type ShelfEntry } from '../components/Shelf.tsx';
import { Book } from '../components/Vessels.tsx';
import { EmptyState, TopBar } from '../components/ui.tsx';
import { usePrefs, useSettings } from '../db/store.ts';
import { BEVERAGE_TYPES, OFFERED_TYPES } from '../db/types.ts';
import { DEFAULT_FLAVOR, getFlavor } from '../icons/FlavorIcon.tsx';
import { CloudError, searchPublic, type PublicRecipe } from '../lib/cloud.ts';
import { fmtPercent } from '../lib/format.ts';
import { navigate } from '../lib/router.tsx';

const SORTS = [
  { id: 'newest', label: 'Newest' },
  { id: 'name', label: 'Name' },
];
const TYPING_MS = 350;

const addressOf = (q: string, type: string) => {
  const query = new URLSearchParams({ ...(q ? { q } : {}), ...(type ? { type } : {}) }).toString();
  return `/recipes/public${query && `?${query}`}`;
};

/** The search is in the address, so Back from a recipe returns to it. */
export function PublicRecipesScreen({ q, type }: { q: string; type: string }) {
  const { cloudSharing } = useSettings();
  const { view, sort, setView, setSort } = usePrefs('public', 'newest');
  const [typed, setTyped] = useState(q);
  const [found, setFound] = useState<{ recipes: PublicRecipe[]; more: boolean; page: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Only the last search's answer counts: an earlier one can arrive after it.
  const last = useRef(0);

  const load = async (page: number) => {
    const me = ++last.current;
    setBusy(true);
    setError('');
    try {
      const got = await searchPublic({ q, type, sort, page });
      if (me !== last.current) return;
      setFound((had) => {
        // One listed meanwhile moves the rest down, so the next page can start with one already here.
        const before = page > 1 && had ? had.recipes : [];
        return { recipes: [...before, ...got.recipes.filter((r) => !before.some((b) => b.id === r.id))], more: got.more, page };
      });
    } catch (e) {
      if (me !== last.current) return;
      if (!(e instanceof CloudError)) console.error(e);
      setError(e instanceof CloudError ? (e.why === 'offline' ? 'You’re offline. Public recipes need the internet.' : e.message) : 'Something went wrong. Try again.');
    }
    setBusy(false);
  };
  useEffect(() => {
    void load(1);
    return () => void last.current++;
  }, [q, type, sort]);
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => navigate(addressOf(typed.trim(), type), { replace: true }), TYPING_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const items: ShelfEntry[] = (found?.recipes ?? []).map((r) => {
    const icon = r.icons[0] ?? DEFAULT_FLAVOR;
    const kind = BEVERAGE_TYPES.find((t) => t.id === r.type)?.label ?? 'Other';
    return {
      key: r.id,
      to: `/s/${r.id}`,
      visual: <Book icon={icon} extraIcons={r.icons.slice(1)} color={r.color || getFlavor(icon).color} />,
      icons: r.icons.length ? r.icons : [icon],
      title: r.name,
      subtitle: [view === 'shelf' && r.abv != null && `${fmtPercent(r.abv)} ABV`, view === 'list' && r.style ? r.style : kind, r.by && `by ${r.by}`].filter(Boolean).join(' · '),
      meta: r.abv != null ? fmtPercent(r.abv) : undefined,
      rating: null,
    };
  });

  return (
    <>
      <TopBar title="Public recipes" back="/recipes">
        <ViewToggle value={view} onChange={setView} />
      </TopBar>
      <p className="muted public-about">Shared by people who use BrewHive. They come from BrewHive Cloud, and nothing of yours is shared.</p>
      <input name="search" type="search" className="search" placeholder="Search a name or ingredient" aria-label="Search a name or ingredient" maxLength={60} value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="chips chips-scroll" role="group" aria-label="Kind">
        {[{ id: '', label: 'All' }, ...OFFERED_TYPES].map((t) => (
          <button key={t.id} type="button" className={t.id === type ? 'chip chip-on' : 'chip'} aria-pressed={t.id === type} onClick={() => navigate(addressOf(typed.trim(), t.id), { replace: true })}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <span className="muted" role="status">
          {busy && !found ? 'Fetching recipes…' : ''}
        </span>
        <SortSelect value={sort} options={SORTS} onChange={setSort} />
      </div>
      {error && (
        <div className="form-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-small" onClick={() => void load(1)}>
            Try again
          </button>
        </div>
      )}
      {!error && found && !items.length && (
        <EmptyState art={<Book icon="traditional" color="#E8A33A" size={132} />} title={q || type ? 'No recipes match' : 'Nothing is listed yet'}>
          <p>{q || type ? 'Try fewer words, or another kind.' : `To list one, ${cloudSharing ? '' : 'turn on BrewHive Cloud Sharing in More, then '}make a public link for a recipe in Share, with List in Public Recipes on.`}</p>
        </EmptyState>
      )}
      {items.length > 0 && <Collection view={view} items={items} />}
      {!error && found?.more && (
        <button type="button" className="btn btn-block" disabled={busy} onClick={() => void load(found.page + 1)}>
          {busy ? 'Fetching…' : 'Show more'}
        </button>
      )}
    </>
  );
}
