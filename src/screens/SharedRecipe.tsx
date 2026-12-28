// A recipe someone shared: Import (a recipe file, a card image, or a link pasted in), and the preview that a link
// or a short link opens. Nothing is saved until you add it.

import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { batches, categoriesOf, ingredients, recipes, useFeature, useQuery, useSettings } from '../db/store.ts';
import { saveSharedRecipe, undoSharedRecipe, type SharedRecords } from '../db/importRecipe.ts';
import { BEVERAGE_TYPES, type Recipe } from '../db/types.ts';
import { ChangeList } from '../components/Versions.tsx';
import { LikeButton, LikeCount } from '../components/Likes.tsx';
import { Book } from '../components/Vessels.tsx';
import { Field, Stat, TopBar, toast } from '../components/ui.tsx';
import { DEFAULT_FLAVOR, getFlavor } from '../icons/FlavorIcon.tsx';
import { Icon } from '../icons/Icon.tsx';
import { abv, withFed } from '../lib/calc.ts';
import { fmtFed, fmtPercent, fmtSG, fmtVolume, fmtVolumeBoth, newId, plural } from '../lib/format.ts';
import { matchIngredient } from '../lib/importing.ts';
import {
  codeIn,
  decodeShared,
  encodeShared,
  leftOutWords,
  libraryFor,
  linkFor,
  newIngredients,
  readRecipeFile,
  recipeFromShared,
  sharedGroups,
  sharedSnapshot,
  standingOf,
  updateFromShared,
  type SharedRecipe,
} from '../lib/recipeShare.ts';
import { CloudError, countAdded, likesOf, linkUrl, openPublic, openPublicLink, openShortLink, publicLinkIn, reportUrl, shortLinkFor } from '../lib/cloud.ts';
import { goBack, navigate, useFrom, withFrom } from '../lib/router.tsx';
import { fmtAgeFor } from '../lib/share.ts';
import { PUBLIC_ID, secretIn } from '../lib/shortLink.ts';
import { ingredientStageLabel } from '../lib/stages.ts';
import { volumeUnitOf } from '../lib/units.ts';
import { currentNumber, currentOf, diffSnapshots, versionLabel, versionOf } from '../lib/versions.ts';

const messageOf = (e: unknown, otherwise: string) => (e instanceof Error ? e.message : otherwise);

export function ImportRecipeScreen() {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const open = (code: string, publicId?: string | null) => navigate(withFrom(`/r/${code}${publicId ? `?public=${publicId}` : ''}`, '/recipes/import'));
  const readFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    setError('');
    try {
      open(await encodeShared(await readRecipeFile(file)));
    } catch (e) {
      setError(messageOf(e, 'The file could not be read.'));
    }
  };
  const readLink = async () => {
    const secret = secretIn(link);
    if (secret) return navigate(withFrom(`/s/${secret}`, '/recipes/import'));
    const publicId = publicLinkIn(link);
    let code = codeIn(link);
    if (!code && !publicId) return setError(link.trim() ? 'That isn’t a BrewHive recipe link. They start with brewhive.app or cloud.brewhive.app, then a code.' : 'Paste a recipe link first.');
    setError('');
    try {
      code ??= await openPublicLink(publicId!);
      await decodeShared(code);
      open(code, publicId);
    } catch (e) {
      setError(e instanceof CloudError && e.why === 'missing' ? `${e.message} It may have been deleted, or part of it is missing.` : messageOf(e, 'The link could not be read.'));
    }
  };
  const drag = (on: boolean) => (e: DragEvent) => {
    e.preventDefault();
    setOver(on);
  };

  return (
    <>
      <TopBar title="Import a recipe" back="/recipes" />
      {error && (
        <p className="warning import-error" role="alert">
          {error}
        </p>
      )}
      <section className="card">
        <p className="muted">From someone’s link, recipe file or BrewHive card image. You see it before anything is saved.</p>
        {/* No accept: phones gray out .brewhive files when given one. */}
        <input name="recipe-file" ref={fileInput} type="file" className="visually-hidden" tabIndex={-1} aria-label="Recipe file or card image" onChange={(e) => void readFile(e.target.files?.[0])} />
        <div
          className={over ? 'recipe-drop recipe-drop-over' : 'recipe-drop'}
          onDragOver={drag(true)}
          onDragLeave={drag(false)}
          onDrop={(e) => {
            drag(false)(e);
            void readFile(e.dataTransfer.files[0]);
          }}
        >
          <span>Drop a recipe file or card image here</span>
          <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()}>
            <Icon name="upload" size={20} />
            Choose a file
          </button>
        </div>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void readLink();
          }}
        >
          <Field label="Or paste a link">
            <input type="text" name="recipe-link" value={link} placeholder="https://brewhive.app/…" autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setLink(e.target.value)} />
          </Field>
          <button type="submit" className="btn btn-block">
            Open the recipe
          </button>
        </form>
      </section>
      <p className="field-hint recipe-import-note">Everything is read on this device. A long link has the recipe inside it. A short link fetches it from BrewHive Cloud, which can’t read it if the link is encrypted.</p>
    </>
  );
}

/** On an iPhone or iPad, in the browser: a BrewHive on the Home Screen keeps its own recipes there. */
function inIosBrowser(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !(navigator as { standalone?: boolean }).standalone && !window.matchMedia('(display-mode: standalone)').matches;
}

interface Opened {
  shared: SharedRecipe;
  /** How many like it. Null when it isn't in Public Recipes, or that isn't known. */
  likes: number | null;
}

/** The recipe from a short link. Every way of there being none says the same: nothing tells them apart from here. */
async function fromShortLink(short: string): Promise<Opened> {
  if (PUBLIC_ID.test(short)) {
    const { code, likes } = await openPublic(short);
    return { shared: await decodeShared(code), likes };
  }
  const secret = secretIn(`#/s/${short}`);
  if (!secret) throw new CloudError('missing');
  return { shared: await decodeShared(await openShortLink(secret)), likes: null };
}

/** Why a short link didn't open, and whether trying again could help. */
function shortProblem(e: unknown): { title: string; text: string; again: boolean } {
  const why = e instanceof CloudError ? e.why : '';
  if (why === 'offline') return { title: 'You’re offline', text: 'A short link needs the internet to fetch its recipe. Once you add the recipe, it works offline.', again: true };
  if (why === 'missing') return { title: 'This link doesn’t open a recipe', text: 'It may have been deleted, or part of it is missing. Ask whoever sent it for a new one.', again: false };
  if (e instanceof CloudError) return { title: 'The recipe couldn’t be fetched', text: e.message, again: why !== 'insecure' };
  // It came, but couldn't be unlocked or read. Only a message of BrewHive's own says more.
  return { title: 'This recipe can’t be opened', text: e instanceof Error && /BrewHive/.test(e.message) ? e.message : 'It’s damaged. Ask whoever sent it for a new link.', again: false };
}

/** `from` is the public link a code came with, from its page or pasted into Import. */
export function SharedRecipeScreen({ code = '', short, from, isNew }: { code?: string; short?: string; from?: string | null; isNew: boolean }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState('');
  const [problem, setProblem] = useState<ReturnType<typeof shortProblem> | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setOpened(null);
    setError('');
    setProblem(null);
    // Only the code itself: a chat may have taken a full stop or a bracket into the link with it.
    const inLink = async (): Promise<Opened> => ({ shared: await decodeShared(codeIn(`#/r/${code}`) ?? code), likes: null });
    (short !== undefined ? fromShortLink(short) : inLink()).then(
      (r) => {
        if (!live) return;
        setOpened(r);
        // The recipe came in the link itself, so it shows without waiting for its likes.
        if (short === undefined && from && PUBLIC_ID.test(from)) void likesOf(from).then((likes) => live && likes !== null && setOpened({ ...r, likes }));
      },
      (e) => live && (short !== undefined ? setProblem(shortProblem(e)) : setError(messageOf(e, 'This link could not be read.'))),
    );
    return () => {
      live = false;
    };
  }, [code, short, from, tries]);

  if (problem) {
    return (
      <>
        <TopBar title="Shared recipe" back="/recipes" />
        <section className="card short-problem" role="alert">
          <h2>{problem.title}</h2>
          <p>{problem.text}</p>
          {problem.again && (
            <button type="button" className="btn btn-primary" onClick={() => setTries(tries + 1)}>
              Try again
            </button>
          )}
        </section>
      </>
    );
  }
  if (error) {
    return (
      <>
        <TopBar title="Shared recipe" back="/recipes" />
        <p className="notice" role="alert">
          {error}
        </p>
      </>
    );
  }
  if (!opened) {
    return (
      <>
        <TopBar title="Shared recipe" back="/recipes" />
        {short !== undefined && (
          <p className="muted short-fetching" role="status">
            Fetching the recipe…
          </p>
        )}
      </>
    );
  }
  const secret = short === undefined ? null : secretIn(`#/s/${short}`);
  const publicId = short !== undefined && PUBLIC_ID.test(short) ? short : undefined;
  return <Preview key={short ?? code} shared={opened.shared} likes={opened.likes} shortLink={publicId ? linkUrl({ secret: publicId, public: true }) : secret ? shortLinkFor(secret) : undefined} publicId={publicId} countAs={publicId ?? (from && PUBLIC_ID.test(from) ? from : undefined)} isNew={isNew} />;
}

function Preview({ shared, likes, shortLink, publicId, countAs, isNew }: { shared: SharedRecipe; likes: number | null; shortLink?: string; publicId?: string; countAs?: string; isNew: boolean }) {
  const settings = useSettings();
  const versionsOn = useFeature('versions');
  const pasted = useFrom() != null;
  const data = useQuery(async () => ({ recipes: await recipes.list(), library: await ingredients.list() }));
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const snapshot = useMemo(() => sharedSnapshot(shared, [], newId), [shared]);
  if (!data) return <TopBar title={shared.name} back="/recipes" />;

  const standing = standingOf(shared, data.recipes);
  const left = leftOutWords(shared.leftOut);
  const missing = newIngredients(shared, data.library);
  const unit = shared.volumeUnit ?? volumeUnitOf(settings);
  const author = shared.by || 'Someone';
  const label = versionLabel({ number: shared.version, name: shared.versionName ?? '' });
  const icon = shared.icon ?? DEFAULT_FLAVOR;
  const color = shared.color ?? getFlavor(icon).color;
  const est = shared.targetAbv ?? (shared.targetOG !== undefined && shared.targetFG !== undefined ? abv(withFed(shared.targetOG, shared.fedPoints), shared.targetFG) : null);
  const yours = 'recipe' in standing ? standing.recipe : null;
  // Whether adding it is on offer, with the ingredients that would come too.
  const adding = !(standing.is === 'yours' || (standing.is === 'have' && standing.same));

  const save = async (update: Recipe | null) => {
    setSaving(true);
    setError('');
    try {
      const now = new Date().toISOString();
      const stamp = () => ({ id: newId(), createdAt: now, updatedAt: now, deletedAt: null });
      const added = libraryFor(missing.filter((l) => !skipped.has(l.name)), categoriesOf(settings), stamp);
      const library = [...data.library, ...added];
      const recipe = update ? { ...updateFromShared(update, shared, library, now, newId), updatedAt: now } : recipeFromShared(shared, library, stamp(), { icon, color }, newId);
      const records: SharedRecords = { recipe, added, before: update };
      await saveSharedRecipe(records);
      if (countAs && !update) void countAdded(countAs);
      const here = window.location.hash.slice(1);
      navigate(`/recipes/${recipe.id}`, { replace: true });
      toast(update ? `Updated to v${shared.version}` : 'Added to your recipes', {
        label: 'Undo',
        run: () => {
          // Back to the preview, unless a batch was already started from it.
          void batches.list().then(async (all) => {
            if (!update && all.some((b) => b.recipeId === recipe.id)) return toast('A batch uses this recipe now, so it stays');
            await undoSharedRecipe(records);
            navigate(update ? `/recipes/${recipe.id}` : /^\/[rs]\//.test(here) ? here : '/recipes', { replace: true });
            toast(update ? `Back to v${currentNumber(update)}` : 'Recipe taken back out');
          });
        },
      });
    } catch (e) {
      console.error(e);
      setSaving(false);
      setError('The recipe could not be saved. If the device is low on space, free some up and try again.');
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shortLink ?? linkFor(await encodeShared(shared)));
      toast('Link copied');
    } catch {
      toast('Copying isn’t allowed here.');
    }
  };
  const button = (text: string, main: boolean, run: () => void) => (
    <button type="button" className={main ? 'btn btn-primary btn-block' : 'btn btn-block'} disabled={saving} onClick={run}>
      {text}
    </button>
  );
  const openYours = button('Open it', true, () => navigate(`/recipes/${yours?.id}`, { replace: true }));
  const leave = (text: string) => button(text, false, () => goBack('/recipes'));

  return (
    <>
      <TopBar title={shared.name} back="/recipes">
        {countAs && likes !== null && (standing.is === 'yours' ? likes > 0 && <LikeCount likes={likes} /> : <LikeButton key={countAs} id={countAs} likes={likes} />)}
      </TopBar>
      <section className="hero">
        <Book icon={icon} extraIcons={shared.extraIcons} color={color} size={120} />
        <p className="hero-sub">
          {shared.by && (
            <>
              Shared by <strong>{shared.by}</strong> ·{' '}
            </>
          )}
          {shared.style || BEVERAGE_TYPES.find((t) => t.id === shared.type)?.label}
          {shared.batchSizeL !== undefined && ` · ${fmtVolumeBoth(shared.batchSizeL, unit, volumeUnitOf(settings))}`}
          {shared.ageFor && ` · Age ${fmtAgeFor(shared.ageFor)}`}
          {` · ${label}`}
        </p>
        {shared.basedOn && (
          <p className="hero-version">
            Based on {shared.basedOn.name}
            {shared.basedOn.by && ` by ${shared.basedOn.by}`}, v{shared.basedOn.version}
          </p>
        )}
      </section>

      {inIosBrowser() && !pasted && (
        <section className="version-banner" aria-label="BrewHive on your Home Screen">
          <p>
            <strong>BrewHive on your Home Screen?</strong> It keeps its own recipes, apart from this browser. Copy the link, then use Recipes › Import a recipe there.
          </p>
          <button type="button" className="btn btn-small" onClick={() => void copyLink()}>
            <Icon name="copy" size={18} />
            Copy link
          </button>
        </section>
      )}

      {standing.is === 'yours' && (
        <section className="version-banner" aria-label="Your recipe">
          <h2>This is your own recipe</h2>
          <p>This is {label}, as you shared it.</p>
        </section>
      )}
      {standing.is === 'have' && (
        <section className="version-banner" aria-label="Already yours">
          <h2>You already have this recipe</h2>
          <p>{standing.same ? `It’s in your recipes, with ${label}.` : `Your ${label} is a little different from this one: the steps may have been left out of one of them.`}</p>
        </section>
      )}
      {standing.is === 'newer' && (
        <section className="version-banner" aria-label="An earlier version">
          <h2>You have a newer one</h2>
          <p>
            This is {label}. You have {versionLabel(currentOf(standing.recipe))}.
          </p>
        </section>
      )}
      {standing.is === 'older' && (
        <section className="card" aria-label="An update">
          <h2>{shared.by ? `${author} updated this recipe` : 'This recipe was updated'}</h2>
          <p className="muted">
            You have v{currentNumber(standing.recipe)}. This is <strong>{label}</strong>.
          </p>
          <ChangeList changes={diffSnapshots(currentOf(standing.recipe).snapshot, snapshot, (l) => fmtVolume(l, unit))} />
          <p className="notice-inline shared-stays">
            Your rating, notes, cover photo and batches stay{versionsOn && versionOf(standing.recipe, currentNumber(standing.recipe)) ? `. v${currentNumber(standing.recipe)} stays in the versions list` : ''}.
          </p>
        </section>
      )}

      {shared.leftOut && (
        <section className="version-banner" aria-label="Part of this recipe is missing">
          <h2>Part of this recipe is missing</h2>
          <p>
            {left ? `It has ${left.has}, and BrewHive takes up to ${left.limit}. ${left.gone} ${left.gone === 'The last one' ? 'is' : 'are'} left out here.` : 'Its very long steps or notes are cut short here.'}
          </p>
        </section>
      )}

      {(shared.targetOG !== undefined || est != null) && (
        <div className="stats stats-3">
          <Stat label="Target OG" value={fmtSG(shared.targetOG ?? null)} extra={shared.fedPoints ? `${fmtFed(shared.fedPoints)} fed` : undefined} />
          {shared.targetAbv === undefined && <Stat label="Target FG" value={fmtSG(shared.targetFG ?? null)} />}
          <Stat label={shared.targetAbv !== undefined ? 'Target ABV' : 'Est. ABV'} value={fmtPercent(est)} />
          {shared.targetAbv !== undefined && <Stat label="Finishes ≈" value={shared.targetOG !== undefined ? fmtSG(withFed(shared.targetOG, shared.fedPoints) - shared.targetAbv / 131.25) : '–'} />}
        </div>
      )}

      {shared.ingredients.length > 0 && (
        <section className="card">
          <h2>Ingredients</h2>
          <ul className="shared-lines">
            {sharedGroups(shared.ingredients).map((g, i) => {
              // One added more than once shows once, with the total and how it goes in.
              const l = g.lines.find((x) => missing.includes(x)) ?? g.lines[0];
              const about = [g.amount, l.stage && l.stage !== 'primary' ? ingredientStageLabel(l.stage) : ''].filter(Boolean).join(' · ');
              return (
                <li key={i}>
                  <span className="shared-line-text">
                    {l.name}
                    {about && <span className="muted">{about}</span>}
                  </span>
                  {matchIngredient(l.name, data.library) ? (
                    <span className="shared-have">✓ in your ingredients</span>
                  ) : (
                    adding &&
                    missing.includes(l) && (
                      <label className="check-field shared-new">
                        <input
                          name="add-ingredient"
                          type="checkbox"
                          checked={!skipped.has(l.name)}
                          onChange={(e) => {
                            const next = new Set(skipped);
                            if (e.target.checked) next.delete(l.name);
                            else next.add(l.name);
                            setSkipped(next);
                          }}
                        />
                        <span>
                          Add<span className="visually-hidden"> {l.name}</span> to my ingredients
                        </span>
                      </label>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {shared.steps.length > 0 && (
        <details className="card shared-steps" open>
          <summary>
            <h2>Steps</h2>
            <span className="muted">{plural(shared.steps.length, 'step')}</span>
          </summary>
          <ol className="steps-list">
            {shared.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </details>
      )}

      {shared.notes && (
        <section className="card">
          <h2>Notes</h2>
          <p className="prose">{shared.notes}</p>
        </section>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="shared-actions">
        {standing.is === 'new' && button('Add to my recipes', true, () => void save(null))}
        {standing.is === 'older' && button(`Update to v${shared.version}`, true, () => void save(standing.recipe))}
        {yours && standing.is !== 'older' && openYours}
        {adding && standing.is !== 'new' && button('Keep both', false, () => void save(null))}
        {!isNew && leave(standing.is === 'new' ? 'Not now' : 'Cancel')}
      </div>
      {publicId && (
        <p className="field-hint shared-report">
          <a href={reportUrl(publicId)} target="_blank" rel="noreferrer">
            Report this recipe
          </a>
        </p>
      )}
      {isNew && <p className="field-hint shared-new-here">New here? BrewHive is a free, private brew log for mead, cider and wine. No account needed.</p>}
    </>
  );
}
