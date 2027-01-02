// The app shell: picks the screen for the current address and draws the
// tab bar.

import { Welcome } from './components/Welcome.tsx';
import { Coach } from './components/Coach.tsx';
import { PackagingScreen } from './screens/Packaging.tsx';
import { ShoppingScreen } from './screens/Shopping.tsx';
import { CalculatorsScreen } from './screens/Calculators.tsx';
import { RemindersScreen } from './screens/Reminders.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { batches, cellar, loadSettings, recipes, useSettings, ensureOgEntries, ensureStarterIngredients, renameJugsToJars } from './db/store.ts';
import type { Settings } from './db/types.ts';
import { isDemo } from './lib/demo.ts';
import { applyTheme } from './lib/theme.ts';
import { Toaster } from './components/ui.tsx';
import { ErrorBoundary, ProblemScreen } from './components/ErrorBoundary.tsx';
import { withTimeout } from './db/idb.ts';
import { Icon, type IconName } from './icons/Icon.tsx';
import { Link, matchPath, navigate, useRoute } from './lib/router.tsx';
import { IngredientFormScreen, IngredientsScreen } from './screens/Ingredients.tsx';
import { BatchDetailScreen } from './screens/BatchDetail.tsx';
import { BatchFormScreen } from './screens/BatchForm.tsx';
import { BatchesScreen } from './screens/Batches.tsx';
import { CellarDetailScreen, CellarFormScreen, CellarScreen } from './screens/Cellar.tsx';
import { PublicStatsScreen } from './screens/PublicStats.tsx';
import { PeopleScreen, StatisticsPersonScreen, StatisticsScreen, YeastScreen, YeastsScreen } from './screens/Statistics.tsx';
import { CellarStatsScreen, CompetitionsScreen, DrankScreen, GiftedScreen, GiftedToScreen } from './screens/CellarStats.tsx';
import { startSync } from './lib/sync.ts';
import { SettingsScreen } from './screens/Settings.tsx';
import { MoreScreen } from './screens/More.tsx';
import { SyncScreen } from './screens/Sync.tsx';
import { ImportScreen } from './screens/Import.tsx';
import { EquipmentScreen } from './screens/Equipment.tsx';
import { ImportRecipeScreen, SharedRecipeScreen } from './screens/SharedRecipe.tsx';
import { PublicRecipesScreen } from './screens/PublicRecipes.tsx';
import { RecipeDetailScreen, RecipeFormScreen, RecipesScreen } from './screens/Recipes.tsx';
import { RecipeCompareScreen, RecipeVersionsScreen } from './screens/RecipeVersions.tsx';

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Batches', icon: 'batches' },
  { to: '/recipes', label: 'Recipes', icon: 'recipes' },
  { to: '/cellar', label: 'Cellar', icon: 'cellar' },
  { to: '/more', label: 'More', icon: 'more' },
];

/** Sync and backup. A QR code that links a device adds its code. */
const isSyncPage = (path: string) => /^\/sync(\/|$)/.test(path);
const syncCode = (path: string) => path.split('/')[2] || undefined;

/** A recipe opened from someone's link: the recipe itself in the address (/r/), or a short link's secret (/s/). */
const isShared = (path: string) => /^\/[rs](\/|$)/.test(path);

function activeTab(path: string): string {
  if (path.startsWith('/recipes') || isShared(path)) return '/recipes';
  if (path.startsWith('/cellar')) return '/cellar';
  if (path.startsWith('/more') || path.startsWith('/settings') || isSyncPage(path) || path.startsWith('/ingredients') || path.startsWith('/equipment') || path.startsWith('/shopping') || path.startsWith('/calculators') || path.startsWith('/reminders') || path.startsWith('/statistics')) return '/more';
  return '/';
}

function pickScreen(path: string, query: URLSearchParams, isNew: boolean): ReactNode {
  let m: Record<string, string> | null;
  if (path === '/' || path === '/batches') return <BatchesScreen />;
  if (path === '/batches/new') return <BatchFormScreen recipeId={query.get('recipe') ?? undefined} version={query.get('version') ? Number(query.get('version')) : undefined} />;
  if ((m = matchPath('/batches/:id/edit', path))) return <BatchFormScreen id={m.id} section={query.get('section') ?? undefined} />;
  if ((m = matchPath('/batches/:id', path))) return <BatchDetailScreen key={m.id} id={m.id} openEntry={query.get('entry')} />;
  if (path === '/recipes') return <RecipesScreen />;
  if (isShared(path)) return <SharedRecipeScreen {...(path.startsWith('/s') ? { short: path.slice(3) } : { code: path.slice(3), from: query.get('public') })} isNew={isNew} />;
  if (path === '/recipes/import') return <ImportRecipeScreen />;
  if (path === '/recipes/public') return <PublicRecipesScreen q={query.get('q') ?? ''} type={query.get('type') ?? ''} />;
  if (path === '/recipes/new') return <RecipeFormScreen />;
  if ((m = matchPath('/recipes/:id/edit', path))) return <RecipeFormScreen id={m.id} focus={query.get('focus')} />;
  if ((m = matchPath('/recipes/:id/versions', path))) return <RecipeVersionsScreen id={m.id} />;
  if ((m = matchPath('/recipes/:id/compare', path))) return <RecipeCompareScreen id={m.id} a={query.get('a')} b={query.get('b')} />;
  if ((m = matchPath('/recipes/:id', path))) return <RecipeDetailScreen id={m.id} />;
  if (path === '/cellar') return <CellarScreen />;
  if (path === '/cellar-stats') return <CellarStatsScreen year={query.get('year')} />;
  if (path === '/cellar-stats/drank') return <DrankScreen year={query.get('year')} />;
  if (path === '/cellar-stats/gifted') return <GiftedScreen year={query.get('year')} />;
  if (path === '/cellar-stats/gifted/person') return <GiftedToScreen who={query.get('who') ?? ''} />;
  if (path === '/cellar-stats/competitions') return <CompetitionsScreen year={query.get('year')} />;
  if (path === '/statistics') return <StatisticsScreen year={query.get('year')} />;
  if (path === '/statistics/yeasts') return <YeastsScreen by={query.get('by')} />;
  if (path === '/statistics/yeast') return <YeastScreen of={query.get('of') ?? ''} />;
  if (path === '/statistics/people') return <PeopleScreen year={query.get('year')} />;
  if (path === '/statistics/public') return <PublicStatsScreen />;
  if (path === '/statistics/person') return <StatisticsPersonScreen who={query.get('who') ?? ''} />;
  if (path === '/cellar/new') return <CellarFormScreen />;
  if ((m = matchPath('/cellar/:id/edit', path))) return <CellarFormScreen id={m.id} />;
  if ((m = matchPath('/cellar/:id', path))) return <CellarDetailScreen id={m.id} />;
  if (path === '/settings') return <SettingsScreen />;
  if (path === '/more') return <MoreScreen to={query.get('open')} />;
  if (isSyncPage(path)) return <SyncScreen scanned={syncCode(path)} />;
  // One screen for both, so an account's choices stay while you look at a batch.
  if (path === '/import' || path.startsWith('/import/')) return <ImportScreen batch={path.split('/')[2]} />;
  if (path === '/equipment') return <EquipmentScreen />;
  if ((m = matchPath('/equipment/:id', path))) return <PackagingScreen id={m.id} />;
  if (path === '/shopping') return <ShoppingScreen />;
  if (path === '/reminders') return <RemindersScreen />;
  if (path === '/calculators') return <CalculatorsScreen batchId={query.get('batch') ?? undefined} show={query.get('show') ?? undefined} />;
  if (path === '/ingredients') return <IngredientsScreen />;
  if (path === '/ingredients/new') return <IngredientFormScreen category={query.get('category') ?? undefined} />;
  if ((m = matchPath('/ingredients/:id', path))) return <IngredientFormScreen id={m.id} />;
  return <BatchesScreen />;
}

/**
 * A first visit: no mode chosen, the welcome not seen, and nothing in BrewHive yet. Anyone with
 * batches, recipes or bottles used it before the modes, and goes straight in (in Advanced).
 */
let firstVisit = false;
async function checkFirstVisit(settings: Settings): Promise<void> {
  if (settings.welcomed || settings.mode) return;
  // The browser checks start from an empty BrewHive many times over: they skip the welcome,
  // except the one that checks it (it sets __brewhiveWelcome). No one else's browser is automated.
  if (navigator.webdriver && !(window as { __brewhiveWelcome?: boolean }).__brewhiveWelcome) return;
  firstVisit = (await batches.list()).length + (await recipes.list()).length + (await cellar.list()).length === 0;
}

let startup: Promise<void> | null = null;
/** How long after storage says no before it's asked again. */
const RETRY_MS = 3000;

/**
 * Opens the database before any screen is drawn. The starter ingredients go in once per device (see
 * ensureStarterIngredients), and batches from before the OG had a timeline entry get one.
 */
const openBrewHive = () => loadSettings().then(checkFirstVisit).then(ensureStarterIngredients).then(ensureOgEntries).then(renameJugsToJars);

/** What to do when storage stays locked, and what not to: clearing it would erase the brew log. */
function stuckHelp(): string {
  const how = /Android/.test(navigator.userAgent)
    ? 'close your other BrewHive tabs, then force stop your browser (in Android’s Settings, under Apps) and open BrewHive again'
    : 'close your other BrewHive tabs and windows, or quit the browser completely and open BrewHive again';
  return `If it doesn’t, ${how}. Private browsing windows often block storage too, so use a normal window. Don’t clear the browser’s data or uninstall BrewHive: that would erase your brew log.`;
}

export function App() {
  const { path, query } = useRoute();
  const settings = useSettings();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [problem, setProblem] = useState<unknown>(null);
  const [welcoming, setWelcoming] = useState(false);

  // If storage doesn't answer, say so after a while rather than staying blank, and open as soon as it does.
  useEffect(() => {
    let gone = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const tryOpening = () => {
      const opening = (startup ??= openBrewHive());
      opening.then(
        () => {
          if (gone) return;
          setWelcoming(firstVisit);
          setState('ready');
          startSync();
        },
        () => {
          if (gone) return;
          startup = null;
          retry = setTimeout(tryOpening, RETRY_MS);
        },
      );
      withTimeout(opening, 'opening BrewHive').catch((error) => {
        if (gone) return;
        console.error(error);
        setProblem(error);
        setState('failed');
      });
    };
    tryOpening();
    return () => {
      gone = true;
      clearTimeout(retry);
    };
  }, []);

  useEffect(() => {
    if (state !== 'ready') return;
    applyTheme(settings.theme);
  }, [settings.theme, state]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  if (state === 'loading') return null;
  if (state === 'failed') {
    return (
      <ProblemScreen
        title="BrewHive couldn't open its data"
        message="BrewHive keeps everything in this browser's storage, and the browser isn't letting it in right now. Another BrewHive tab or window can hold on to it, even one paused in the background. BrewHive keeps trying, and opens by itself once it can."
        more={stuckHelp()}
        error={problem}
      />
    );
  }

  // A link to a recipe shows it first, even to someone new. The welcome comes once they go on from it.
  if (welcoming && !isShared(path))
    return (
      <Welcome
        link={isSyncPage(path) ? { code: syncCode(path) } : undefined}
        onDone={() => {
          firstVisit = false;
          setWelcoming(false);
          // On from a recipe they just added: they stay on it.
          if (!path.startsWith('/recipes/')) navigate('/');
        }}
      />
    );

  const isForm = path.endsWith('/new') || path.endsWith('/edit') || welcoming;
  const current = activeTab(path);

  return (
    <>
      <main className={isForm ? 'app app-no-tabs' : 'app'}>
        {isDemo() && path === '/' && <p className="demo-note">Preview with sample data. What you add stays in this browser only.</p>}
        <ErrorBoundary resetKey={path}>{pickScreen(path, query, welcoming)}</ErrorBoundary>
      </main>
      {!isForm && (
        <nav className="tabbar" aria-label="Main">
          <div className="tabbar-inner" data-tour="tabs">
            {TABS.map((tab) => (
              <Link key={tab.to} to={tab.to} data-tour={`tab-${tab.label.toLowerCase()}`} className={tab.to === current ? 'tab tab-on' : 'tab'} aria-current={tab.to === current ? 'page' : undefined}>
                <span className="tab-pill">
                  <Icon name={tab.icon} />
                </span>
                {tab.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
      <Coach />
      <Toaster />
    </>
  );
}
