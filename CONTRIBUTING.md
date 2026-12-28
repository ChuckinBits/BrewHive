# Contributing to BrewHive

Thanks for helping. Issues and pull requests are welcome. This page covers setting up, the
checks a pull request has to pass, and the tools in `scripts/`.

## Setting up

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm ci                              # the exact versions in package-lock.json
npx playwright install chromium     # once, for the browser checks
npm run dev                         # the app at http://localhost:5173
```

Two more commands help while you work: `npm run build` builds the app into `dist/`, and
`npm run preview` serves that build locally, with offline support switched on.

## How the code is organized

```
src/
  main.tsx          Starts the app and registers the offline service worker
  App.tsx           Picks the screen for the current address, draws the tab bar
  styles.css        All styles; colors are tokens with light and dark values
  db/
    types.ts        The data model (recipes, batches, events, cellar, pours, ingredients)
    idb.ts          Small wrapper around the browser's IndexedDB
    store.ts        The data API the screens use, plus live-updating hooks
    actions.ts      Changes that touch several records (stage changes, archiving)
    backup.ts       JSON backup and restore
    importBatch.ts  Saving an imported batch, and undoing it
    sample.ts       Sample data
    starterIngredients.ts  The ingredients a new library starts with
  lib/              Logic with no screen, each with unit tests beside it
    calc.ts         Brewing math (ABV, Brix, unit conversions)
    batch.ts        Numbers derived from a batch and its timeline (ABV, targets)
    stages.ts       Ingredient stages and the timeline sections
    bottling.ts     Bottle sizes and counts
    cellar.ts       Cellar filters and the archive prompt
    cost.ts         Ingredient costs and currencies
    library.ts      Ingredient library search and categories
    recipeFromBatch.ts  Saving a batch as a recipe
    versions.ts     Recipe versions: saving, comparing, restoring
    recipeShare.ts  Recipes that travel: the link, the file and adding one
    shortLink.ts    Short links: the encryption, public ones, and what's in one
    cloud.ts        Talking to BrewHive Cloud (the only place that does)
    qr.ts           Drawing QR codes
    draftSteps.ts   A recipe's steps drafted from a batch's timeline
    csv.ts          Reading CSV files
    importing.ts    Importing a batch from another app: what a file becomes
    importSplit.ts  Importing a batch that was split: its parts, and what goes to each
    meadcornerAccount.ts  Reading a whole MeadCorner account (JSON)
    meadcorner.ts   Reading a MeadCorner journal (CSV)
    suggest.ts      Name and style suggestions from icons
    format.ts       Dates, units and number formatting
    htmlCard.ts     The share card as HTML, for a website or an email
    pngText.ts      The recipe kept inside a card image
    router.tsx      Tiny hash router
    theme.ts        Applies the light / dark theme
    demo.ts         Demo mode switch for hosted previews
    version.ts      The app version
  icons/            Flavor icons and interface icons, all inline SVG
  components/       Shelf, carboy / book / bottle artwork, forms, sheets, chart, cost card
  screens/          Batches, Recipes, Cellar, Ingredients, More
public/
  sw.js             Service worker for offline use
  manifest.webmanifest, icons
server/             BrewHive Cloud: the server for short links and sync, for Cloudflare or your own machine
```

The app has only two runtime dependencies, React and React DOM. Volumes are stored in liters, temperatures in °C and gravity as SG; the screens convert to the units chosen in Settings, or on each batch.

Two parts have a page of their own: the [recipe format](docs/recipe-format.md), which is open to other
apps, and [how sync works](docs/sync.md).

## Before you open a pull request

Every pull request runs these in CI (`.github/workflows/ci.yml`). Run them first:

```sh
npm run typecheck        # TypeScript, with React's real types
npm test                 # unit tests (src and server/src)
npm run build:checks     # the app, built the way the checks expect
npm run checks           # browser checks against it (see checks/README.md)
```

`npm run build:checks` is `npm run build` with `VITE_AMAZON_HOST=*` (from `.env.checks`), so the
Amazon links show with no tag and the `amazon` check can see them. A plain `npm run build` has no
Amazon links, and that check fails against it.

If you change the landing page, the privacy or terms pages, or how the app sits at `/app/`, also
run the site checks:

```sh
VITE_AMAZON_HOST='*' npm run build:site     # as CI builds it
OLD_SW_FILE=scripts/fixtures/old-root-sw.js node scripts/check-site.cjs checks/.shots
```

New features and bug fixes get a browser check in `checks/`, added to an existing one where it fits
(see [checks/README.md](checks/README.md#adding-one)), and a line in the **Unreleased** section of
`CHANGELOG.md`.

The short link server is in `server/`. It has its own `package.json`, needed only to run it as
Cloudflare would; its types, unit tests and browser check run with the app's. See
[server/README.md](server/README.md).

If you change the server, or `Dockerfile`, `compose.yaml` or `docker/`, and have Docker, run
`node scripts/check-docker.cjs` too. It has its own ports and data, so it leaves a BrewHive you run
with Docker alone.

## Tools in scripts/

| Script | What it does |
| --- | --- |
| `build-site.mjs` (`npm run build:site`) | brewhive.app as published: the landing page at the root and the app at `/app/`, in `dist-site/` |
| `check-site.cjs` | Checks that site: the landing page, the app at `/app/` and the move from the old root service worker |
| `check-docker.cjs` | Checks the Docker setup for your own server: builds it, opens it over HTTPS, and starts it again |
| `build-preview.mjs` (`npm run build:preview`) | The whole app as one HTML file, for hosted previews |

### The one-file preview

`npm run build:preview` writes `dist-preview/brewhive-preview.html` (or
`npm run build:preview -- <folder>` to write it elsewhere): the app, its styles and its pictures in
a single file you can host anywhere that takes one HTML page. It's built with Vite, like the app,
but on purpose it isn't quite the app:

- It opens in demo mode (`<html data-demo="true">`, see `src/lib/demo.ts`).
- It registers no service worker, since most hosted viewers don't allow one.
- It has no Content-Security-Policy of its own; the page that hosts it sets one.
- It leaves out the bundled fonts to stay small, and loads Inter and Bricolage Grotesque from
  Google Fonts instead, falling back to system fonts where that's blocked. The real app never
  loads anything from elsewhere.

The `preview` browser check builds it and checks all of that.

## When Playwright can't download its browser

On a machine or network that can't reach Playwright's download server, `npx playwright install`
fails. If a Chromium for Playwright is already installed (some CI images and sandboxes have one,
often under `/opt/pw-browsers` or `~/.cache/ms-playwright`), point Playwright at it. Playwright
looks for its browser in a folder named for the build it expects (the error names it, such as
`chromium_headless_shell-1259`), so link the installed one under that name:

```sh
mkdir -p ~/.pw-browsers && cd ~/.pw-browsers
ln -s /opt/pw-browsers/chromium-1243 chromium-1259
ln -s /opt/pw-browsers/chromium_headless_shell-1243 chromium_headless_shell-1259
cd - && PLAYWRIGHT_BROWSERS_PATH=~/.pw-browsers npm run checks
```

A Chromium a version or two older than Playwright expects runs the checks fine. CI always uses the
browser Playwright downloads.

## Releases

Releases are cut by the maintainer: the version in `package.json`, `package-lock.json` and
`src/lib/version.ts`, and a dated `CHANGELOG.md` section with notes on updating. The README has no
version numbers, so it changes only when what it says does.
