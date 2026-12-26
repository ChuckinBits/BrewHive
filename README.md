# BrewHive

*From first pitch to final pour.*

BrewHive is an open source, private-by-default visual brew log: every batch sits on a shelf in its own vessel and color, so tracking brews is fun to look at and easy to start. It is built for mead first, with room for cider and wine. Your data stays on your device: there is no account and no tracking, and nothing is sent anywhere unless you choose to share it.

**Use it at [brewhive.app](https://brewhive.app).** It runs in any modern browser and can be installed to your home screen or desktop from there.

<p align="center">
  <img src="site/img/shelf.webp" width="250" alt="The Batches screen: a shelf of carboys and fermenters, each with its stage and day." />
  <img src="site/img/batch.webp" width="250" alt="A batch page: its gravity readings, ABV so far, the next nutrient dose under Coming up, and the gravity graph." />
  <img src="site/img/cellar.webp" width="250" alt="The Cellar: bottles on a shelf, with ratings." />
</p>

The latest release is **v0.4.5**: a complete local brew log that installs as an app from the browser, with an ingredient library and stock, a shopping list, bottles and supplies, calculators (including the OG to aim for from a target ABV) and TOSNA nutrient schedules, stabilizing in one or two steps, importing a batch or your whole account from MeadCorner, ingredients that scale with the batch, reminders, photos, recipe versions, sharing recipes and batches as cards made for each place, recipes others can add to their own BrewHive by link or file, encrypted short links, QR codes and Public Recipes with BrewHive Cloud (optional and free), batch costs, statistics on your brewing, yeasts, batches and cellar, your equipment, and batches you can rack into several vessels or split into sub-batches. Simple mode keeps it to a plain brew log, a short lesson shows you around, and new batches start as what you mostly brew. Sync and encrypted backups work on a server of your own, which you can run with Docker, and are being tested on BrewHive Cloud, where they take a code for now. See the [roadmap](#roadmap) and the [changelog](CHANGELOG.md).

## What it does today

- **Batches.** Track each batch from Planned through Primary, Secondary, Aging and Bottled, then archive it. Log gravity readings, ingredients, nutrients, step feeding, backsweetening, stabilizing, carbonation, racking, tastings and notes on a timeline, divided by stage. An ingredient added more than once is one row with its total *(v0.3.21)*. See the ABV, a gravity chart and the points of sugar added. **Coming up** has the next thing to do, and **Stats** has the days in each stage and how fast it fermented *(v0.4.2)*.
- **Final gravity.** Moving a batch to Aging or bottling it asks for the final reading, which settles the ABV. No reading? Enter an estimated ABV instead.
- **Targets.** Aim for a final gravity or an ABV. Aiming for an ABV shows the gravity it finishes at, or how much more sugar it needs, and the batch page says when the target is reached.
- **Recipes.** Save ingredients by stage, steps and targets, then start a batch from a recipe with one tap. Save a batch as a recipe, and update the recipe as the batch evolves, with its steps drafted from the batch's timeline if you like (days and notes optional).
- **Recipe versions** *(v0.3.20)*. Changes to ingredients, steps, targets, batch size or age wait as unsaved changes until you save them: into the current version while nothing was brewed from it or shared, or as v2, v3 and on, with an optional name like "Sweeter". Every batch says which version it came from. See every version with its batches and ratings, compare two side by side, brew any of them, restore, make a copy, rename or delete. Simple mode keeps versions out of sight and saves them for you; Advanced can switch them off too.
- **Sharing** *(v0.3.19)*. Share a recipe or a batch as a link, or as a post set up for where it's going: Instagram, Facebook, Threads, X, Bluesky, Mastodon, Pinterest, stories and TikTok, Reddit, Discord, Nostr, forums, Messages, WhatsApp, Signal, Telegram or email. Each gets the right card shape (square, 4:5, 2:3 or 9:16), light or dark, drawn with its own vessel or book or a photo (or just one of your photos, with the recipe in the caption), with the ingredients by stage and the steps if you like, and the right text, which you can edit before it goes: a caption with hashtags, Markdown for Reddit, BBCode for forums, or the recipe as text. A batch shares its real results. Costs are never shared; notes and your rating only when you turn them on. Recipes can also say how long to age them *(v0.3.19)*.
- **Recipes that travel** *(v0.3.21)*. A shared recipe carries a link, a `.brewhive` file or the card image itself, any of which adds it to someone else's BrewHive: they see it first, choose which new ingredients to keep, and get it as its author wrote it, with **Make it mine** for a copy to change and an update when a newer version comes along. The recipe is inside the link itself, so there's no account and no server sees it. For a website or an email, Share makes the card as HTML, with a button that adds the recipe. The [format](docs/recipe-format.md) is open to other apps.
- **Short links and QR codes** *(v0.4.0)*. Turn on **BrewHive Cloud Sharing** in More, and Share gives a recipe a 46-character link and a QR code, for a bottle label or a message. It's free, and off until you turn it on. The recipe is encrypted on your device first, and the key stays in the part of the link browsers don't send, so BrewHive Cloud can't read what it keeps. Only a recipe you copy or share a link for is sent. Pick **Link with a preview** instead of **Private link**, and it's a shorter link, not encrypted, that opens as a page, with a preview in chats. **Public recipe** lists it in **Public Recipes** too, where anyone can search for recipes and add them to their own, with BrewHive Cloud Sharing on or off, and like the ones they enjoy. Every link you made is in More, and deleting one stops it working everywhere *(v0.4.3)*. You can [run the server yourself](server/README.md).
- **Ingredient library** *(v0.2)*. Your ingredients by category, with default units, a starter list of 100 mead-making ingredients, each with a note on what it does (honeys, fruit, sweeteners, spices, herbs, yeasts, nutrients, additives, tannins, malts and hops), and the recipes and batches that use each one. Pick from the list as you type when adding ingredients.
- **Costs** *(v0.2)*. Enter what you paid for an ingredient and see what each batch and recipe costs: the total, per 750 mL bottle and per gallon or liter.
- **Ingredient stock** *(v0.3.7)*. Log purchases and counts, and batches take off what they use as you log it on the timeline. See how much is on hand with Low and Out, a low-stock warning per ingredient, the average price of what you have (which batch costs use), and each ingredient's history. Batches show Have, Short or Out for what's still to add.
- **Shopping list** *(v0.3.8)*. Fills itself with what batches are short of and what's low or out, plus anything you add: ingredients, vessels, gear or anything else. Ticking off an ingredient adds the purchase to your stock, and gear or vessels go into your equipment. Copy it or print it for the store. On brewhive.app, what's needed has a link that searches Amazon for it, and so does a low or out ingredient *(v0.3.15)*; *Shopping links* under Shopping list in *Settings > Customize* turns them off.
- **Bottles and supplies** *(v0.3.9)*. Empty bottles, corks, caps and capsules in Equipment, with their counts, average price and history. Bottling takes them, the empties you keep from a pour come back, and their price goes into what a bottle costs. Bottling in several sizes works out the counts that fill the batch *(v0.3.10)*. Plan bottling shows what a batch would take and adds what's short to the shopping list.
- **Calculators** *(v0.3.11)*. ABV (or the OG to aim for from a target ABV), hydrometer temperature correction, refractometer readings (corrected for alcohol once fermenting), honey and sugar for a gravity, backsweetening, priming sugar and fortification. Open them from a batch and its numbers are filled in, with what they work out added to its ingredients or timeline. Tap an amount to see it in pounds, ounces, grams, cups and more.
- **Nutrient schedules** *(v0.3.11)*. TOSNA 3.0 with Fermaid-O, from the batch's sugar, volume and its yeast's nitrogen need: Go-Ferm at pitching and four doses, each with when it's due. The doses are in the batch's ingredients, with the next one under Coming up *(v0.4.2)*. The batch list shows Nutrients due, and logging a dose ticks it off.
- **Reminders** *(v0.3.12)*. Remind yourself to take a reading, rack, stabilize, bottle or taste a batch, or anything of your own, once, weekly or monthly. A bell on Batches says how many are due, and tapping it shows what's due and coming up *(v0.3.14)*. Done opens the right form, and logging it ticks the reminder off. After you log something, BrewHive suggests what usually comes next (turn that off in Settings).
- **Cards that fold** *(v0.3.12)*. Fold a batch's Details, Stats, Ingredients or Notes to a one-line summary.
- **Photos** *(v0.3.13)*. Take or choose photos of a batch and its timeline entries, a label photo for bottles in the cellar, a cover for each recipe, shown in the book's label, and a cover for each batch, shown on its vessel's label *(v0.3.19)*. Crop a photo as you add it, and keep it at Standard (1600 px), Sharp (2048 px, for small print) or Full size, comparing them zoomed in first. Position a cover or label photo in its label. Photos are saved without where they were taken.
- **Simple and Advanced** *(v0.3.14)*. Simple is a plain brew log: batches, recipes, the cellar, photos and reminders. Advanced has everything, and Customize switches features off one by one. Switching only hides things; nothing you entered is lost.
- **Lessons** *(v0.3.14)*. A welcome on a first visit, which asks what you mostly brew so new batches start as that *(v0.4.5)*, and short guided lessons that ring what to tap, with the sample batches to practise on. Lesson 1, Getting around, is in More.
- **Splitting batches** *(v0.3)*. Rack a batch into several vessels and keep it one batch, or split it into sub-batches that go their own way from there. What came before the split stays shared: change it on the original and every split follows.
- **Equipment** *(v0.3)*. Your vessels (carboys, buckets, jugs, kegs, barrels) with their capacity, and the rest of your gear with notes and prices. Pick a vessel when you start a batch; moving to Secondary asks which vessel it was racked into, and the timeline records each move. See which vessels are free, and how much headspace a batch has.
- **Cellar.** Bottling a batch adds it to the cellar, in as many bottle sizes as you filled. Log each bottle you drink, gift (and to whom) or enter in a competition (and how it did), and edit or remove pours. Stats shows how many of each, your favorites, who got what bottles, and your competition results *(v0.4.1)*.
- **Statistics** *(v0.4.4)*. Your brewing in numbers, for all time or by year: totals, averages, how much is mead, cider, wine or something else and the styles of each, records and what you ferment most. Compare your yeasts by rating, speed, ABV or attenuation, see who got the most bottles and who gave the most tasting feedback, and how often your public recipes are viewed, added and liked.
- **Shelf view.** Every collection can be shown as a list or as a shelf: carboys for batches, books for recipes and archived batches, and bottles for the cellar. Carboys bubble while a batch is in primary.
- **Icons and ratings.** Give anything up to five of 40 flavor icons, any color, and a 0 to 10 rating. Picking an icon suggests a name and a style for a mead, cider or wine, such as Perry for a pear *(cider and wine in v0.4.5)*. Mead, cider and wine each have styles to pick from, or type your own *(cider styles in v0.4.4)*.
- **Sync and backup** *(being tested)*. Keep one brew log on your phone and computer, photos included, encrypted on your device before it's sent, and go back to any of the last 30 days. It works on [your own server](server/README.md#the-app-links-and-sync-together). On brewhive.app it takes a code while it's being tested. It's in More, and off until you turn it on ([how it works](docs/sync.md)).
- **Backup.** Save everything to one JSON file and restore it on any device. With photos, the backup is a zip of that file and the photos *(v0.3.13)*. Before anything is restored you see what's in the file and what it would add, replace or delete.
- **Import from MeadCorner.** At the bottom of a new batch, bring in your whole account from MeadCorner's JSON export, or one batch from its journal's CSV: its readings (a smart hydrometer's too), step feeds, additions, tastings, notes, rackings and bottles. A preview shows what comes in, to change or leave out, before anything is saved. The file is read on your device, and photo links in it aren't fetched or kept *(v0.3.18)*. A batch that was racked into several vessels can come in already split, and you can say where bottles that are gone went *(v0.4.4)*.
- **Works offline.** After the first visit the app loads without a connection, and it can be installed to the home screen on iOS, Android and desktop.
- **Light and dark themes**, gallons or liters and °F or °C (per batch too), and your currency.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run dev
```

Then open the address it prints (usually `http://localhost:5173`).

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the app into the `dist` folder |
| `npm run preview` | Serves the built app locally, with offline support switched on |
| `npm test` | Runs the unit tests (brewing math, costs, ingredient library and more) |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run build:checks` | Builds the app the way the browser checks expect |
| `npm run checks` | Runs the browser checks against the built app (see [checks/README.md](checks/README.md)) |
| `npm run build:preview` | Builds the whole app as one HTML file for hosted previews (see [CONTRIBUTING.md](CONTRIBUTING.md)) |

## Put it online

BrewHive is a static site. `npm run build` produces a `dist` folder that any web server can host.

**GitHub Pages.** This repo includes a workflow that builds and publishes on every push to `main`; that's how [brewhive.app](https://brewhive.app) is served. Turn it on once under *Settings > Pages > Build and deployment > Source: GitHub Actions*. A custom domain is set on the same page (with GitHub Actions deployments no `CNAME` file is needed), and the domain's DNS points at GitHub Pages.

**Self-hosting.** Copy the contents of `dist` to any folder served over HTTPS (Caddy, nginx, Apache, a NAS). All paths are relative, so it works at a domain root or in a subfolder. HTTPS is required for offline support and installing to the home screen; `localhost` is the one exception.

**brewhive.app** is built with `npm run build:site` (into `dist-site`): the landing page, privacy and terms from `site/` at the root, and the app at `/app/`. Opening the root sends old links (`/#/…`), installed copies and anyone who already uses BrewHive in that browser straight to the app, and its service worker takes over from the one the app had there before. `node scripts/check-site.cjs` checks all of that. Self-hosting is unchanged: `npm run build` still puts the app at the root of `dist`.

**Short links.** A self-hosted copy makes and opens short links through BrewHive Cloud, like brewhive.app. To use a server of your own, build with `VITE_CLOUD_URL` and `VITE_SHORT_LINK_START` ([server/README.md](server/README.md)).

**Sync on your own server.** One Node program can serve the app, its short links and sync between your devices, with nothing else to install: see [the app, links and sync together](server/README.md#the-app-links-and-sync-together). Or run it all [with Docker](server/README.md#with-docker) *(v0.4.4)*, HTTPS included: put your address and a sync code in one file, then `docker compose up -d --build`.

**Amazon links.** A build has no Amazon links unless it's given a tag. brewhive.app's deploy sets `VITE_AMAZON_TAG` (BrewHive's Associates tag) and `VITE_AMAZON_HOST=brewhive.app`, and the links only show on that host: Amazon doesn't allow a tag on anyone else's site. To show links on your own copy, build with your own tag and host. `VITE_AMAZON_HOST='*'` shows links with no tag on any host, for previews.

## Privacy

- All data is stored in your browser's IndexedDB on your device.
- The app makes no network requests besides loading its own files, except when you use BrewHive Cloud: making, listing, opening or deleting a short link, looking through Public Recipes, and *Sync and backup* if you turn it on. Looking through Public Recipes sends only what you search for, and happens only when you open it. Liking one sends a random code made for that recipe. Making a link sends one recipe, encrypted on your device with a key the server never gets unless you pick *Link with a preview* or *Public recipe*, and making links is off until you turn on *BrewHive Cloud Sharing* in *More*. Sync sends your brew log and photos, encrypted on your device with a key the server never gets. The app's Content-Security-Policy allows only BrewHive Cloud's two addresses, `links.brewhive.workers.dev` and `cloud.brewhive.app`.
- On brewhive.app, the shopping list and low ingredients have links that search Amazon. A link carries only the search and BrewHive's tag: BrewHive sets no cookies and doesn't track what you tap, though Amazon sees the visit like any other. *Shopping links* under Shopping list in *More > Settings > Customize* turns them off. As an Amazon Associate I earn from qualifying purchases.
- Clearing your browser's site data erases your brew log, so save a backup file now and then (*More > Save a backup file*).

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

## Roadmap

| Version | Focus |
| --- | --- |
| **v0.1** (released) | Local PWA: recipes, batches, timeline, cellar, shelf views, icons, ratings, backup |
| **v0.2** (released, latest v0.2.9) | Ingredient library: categories, icons, 100 starter ingredients, costs and batch totals |
| **v0.3** (released, latest v0.3.21) | Equipment screen (vessels and gear, in v0.3.0), splitting batches across vessels (v0.3.1), ingredient inventory (v0.3.7), shopping list (v0.3.8), bottles and supplies (v0.3.9), calculators and nutrient schedules (v0.3.11), reminders (v0.3.12), photos (v0.3.13), Simple / Advanced mode and lessons (v0.3.14), importing from MeadCorner (v0.3.18), sharing recipes and batches (v0.3.19), recipe versions (v0.3.20), recipes shared by link or file (v0.3.21) |
| **v0.4** (in progress, latest v0.4.5) | BrewHive Cloud, or your own server: short links, QR codes and public recipes (v0.4.0), names on gifted bottles and cellar stats (v0.4.1), batch stats and a calmer batch page (v0.4.2), one choice for who can see a shared recipe, and every short link in More (v0.4.3), statistics, importing a whole MeadCorner account, cider styles, and Docker for your own server (v0.4.4), new brews that start as what you mostly brew, a Settings page and more icons (v0.4.5). Sync and encrypted backups work on your own server, and are being tested on BrewHive Cloud with a code |
| v0.5 | iOS and Android apps with Capacitor |
| v0.6 | Community recipes on Nostr, with zaps |
| Later | AI assistants through MCP: ask yours about your batches, or have it log for you. Smart hydrometers, BeerXML and more import formats, printable labels |

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, the checks to run before opening a pull request (`npm run typecheck`, `npm test`, `npm run build:checks` and `npm run checks`; they also run on every pull request) and the tools in `scripts/`.

## Support BrewHive

BrewHive is free, open source and has no ads. If you'd like to help keep development going, you can tip:

- in dollars or bitcoin on [Cash App ($ChuckinBits)](https://cash.app/$ChuckinBits);
- in bitcoin over Lightning on [Strike](https://strike.me/@chuckinbits), or from any Lightning wallet to `chuckinbits@strike.me`;
- by card or PayPal on [Ko-fi](https://ko-fi.com/chuckinbits);
- one-time or monthly through [GitHub Sponsors](https://github.com/sponsors/ChuckinBits).

Thank you either way.

## License

[MIT](LICENSE)
