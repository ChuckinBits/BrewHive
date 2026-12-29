# Browser checks

Each `.cjs` file here drives the built app in headless Chromium, through a real flow (start a
batch, log an ingredient, move a stage, restore a backup…), and asserts what should happen.
A check prints `ok  …` for each thing it confirms and exits non-zero on the first that fails.

They run on every pull request (the `browser` job in `.github/workflows/ci.yml`).

## Running them

```sh
npm ci
npx playwright install chromium   # once
npm run build:checks               # the build with Amazon links on any host, as CI makes it
npm run checks                     # all of them, against `vite preview` on port 4173
npm run checks -- stagefwd v024grid   # just these
npm run checks -- --jobs=4         # more at once (default 2)
npm run checks -- --shard=2/4      # the second of four even shares, as CI runs them
npm run checks -- --save-times     # and note how long each one took
```

On a pull request, four machines each run one share at the same time. They're shared out by how long
each check takes, from `times.json`. A new check falls into a share by itself, counted as a typical
one. If the machines stop finishing at about the same time, run them all with `--save-times`. To add
a machine, add a number to the list in `.github/workflows/ci.yml`.

To check a server you already run, such as `npm run dev`, set `BREWHIVE_URL`:

```sh
BREWHIVE_URL=http://localhost:5173 npm run checks
```

Assertions that read the page wait for their condition (up to 5 seconds, or `CHECK_WAIT`
milliseconds), since the page can lag a moment behind a click or a save on a slow machine.
A failing check runs once more. If it passes then, it's reported as **flaky**: usually the
check read the page a moment too early, and it should wait for what it expects instead.
A step over 20 seconds is listed as **SLOW**, and as a warning on the pull request. Usually the check
reads something that isn't on the page: Playwright waits 30 seconds for it, and a `.catch` hides that.
To see that something is gone, use `count()` or `allTextContents()`, which don't wait.
Sample data is still being saved when the shelf appears, its bottles and supplies nearly last: a
check that uses those waits for the **Sample data added** toast.
Screenshots land in `checks/.shots/` (not committed); CI keeps them when a run fails.

If Playwright can't download its browser, see
[CONTRIBUTING.md](../CONTRIBUTING.md#when-playwright-cant-download-its-browser).

## What they cover

Most are named after the issue or release they were written for:

| Check | Covers |
| --- | --- |
| `smoke` | A tour of every screen with the sample data |
| `issue3` … `issue44` | The issue of that number |
| `pr11` | Ingredient units and stage hints (PR 11) |
| `v022`, `v023`, `v024grid` | The v0.2.2, v0.2.3 and v0.2.4 changes |
| `bottled`, `resweet`, `targetsweet` | Bottling, backsweetening, sweetness |
| `backsweetenreminder` | "Backsweeten or bottle": Done asks which, backsweetening ticks it off, splitting gives each sub-batch a copy |
| `giftnames` | Given to on a gifted pour: typing a name, tapping one used before, editing and clearing it, and only for gifts |
| `cellarstats` | Cellar stats: the counts by year, and the pages for bottles drank (favorites, latest), gifted (people, renaming and joining them, gifts with no name) and competitions (Competition and Result, awards), editing a pour from them |
| `statistics` | Statistics in More: totals, each kind with its styles, records and what ferments most; yeasts by rating and speed, one yeast, and its line on a batch and its ingredient; people, and renaming one across gifts and tastings; metric |
| `styles` | Styles: the cider list, Something else by button and by Enter on a batch, a recipe and bottles, a batch or recipe without a style showing its type, and bottles following their batch's type |
| `samplerestore` | Sample data: added once, Add hidden after; a deleted sample batch or recipe restored by itself, with its timeline; an emptied shelf; clearing and adding again |
| `startingtype` | What you mostly brew: asked on a first visit, set in Settings, worked out from your batches if you were never asked; what new batches, recipes and bottles start as; names and styles suggested by icons for cider and wine; Settings and its line in More |
| `publicstats` | Views and adds of public recipes: counted from the web page, the app and Import, not for chat previews or unlisted links, and shown to their owner in Statistics, with the server unreachable, off the list and deleted |
| `editsugar` | Sugar added with several sweeteners, and editing them: changing, adding, removing or clearing; the estimate by volume; saving a new sweetener to your ingredients |
| `stageat`, `stagefwd`, `ogfgprimary`, `logstages` | Timeline stages and logging ingredients |
| `unitsetting`, `unitsfollow`, `starters`, `catorder`, `picknote`, `nopitch` | Settings and the ingredient library |
| `listmemory` | Lists remembering their search and filters |
| `csp` | No Content-Security-Policy violations on any screen |
| `fonts` | Inter and Bricolage Grotesque load from the app itself |
| `backfilter` | Going back from a batch or a bottle keeps the filter picked on Batches or the Cellar |
| `equipmentfold` | Vessels, Bottles and supplies, and Other gear fold to a count and stay folded; Add still works once open |
| `coverflash` | A label with a photo never shows its icon first, on the shelves and the batch page; a changed, deleted or missing photo isn't shown |
| `tabjump` | Switching pages on a PC: the shelf is never drawn with the wrong columns, and pages line up with and without a scrollbar |
| `filterrow` | List filters stay on one line on phones |
| `badbackup` | A damaged backup restores its good records and skips the rest |
| `huntfixes` | Removing the latest stage change, bottling more than the batch holds, long names |
| `splitsugar` | Sugar added on a sub-batch: the gravity estimate starts from the reading before the split, not the OG |
| `splithistory` | What came before a split: folded on the splits, read-only there, opened for editing on the original with a tap, changed on the original and followed by each; splits from older versions put right; step feeding in a recipe saved from a batch |
| `rackstage` | Racking: moving on a stage from Primary or Secondary, and keeping the batch's volume (or using the amounts) when some is left behind |
| `importaccount` | Importing a whole MeadCorner account: the list, checking a batch, one you already have, bottles left or gone and where they went, Undo |
| `importbatch` | Importing a batch from a MeadCorner CSV: preview, choosing entries and ingredients, Undo; hydrometer readings, step feeds, and jugs that start as Racked |
| `importsplit` | Importing a batch that was split: its parts, sorting entries by vessel, the ones to check and their place in the timeline, latest first |
| `matchaddition` | An ingredient entry changed to Sugar added keeps its ingredient, amount and one line; Add and ingredient entries match one that's waiting instead of listing it twice; an import's combined totals change by the difference |
| `groupadditions` | An ingredient added more than once: one row with its total on a batch, its form, a recipe and a shared recipe, opening to log or edit each addition, one line when shared, and one change in Update recipe and versions |
| `cloudlinks` | BrewHive Cloud Sharing: off until switched on, making an encrypted short link and QR code from Share's Link tab, or as a post is copied or shared, what's sent, opening it as someone else or from Import, the list on a recipe or batch and all of them in More, deleting one, and what's said when a link is gone, the server says no or there's no internet. Link with a preview: the shorter link, its page and preview text, reporting it and deleting it. Public recipe: listing one and taking it off, never from a batch, what the filter says, finding it on the web page and in the app as books or a list, three reports hiding it, and the private page that puts it back. Uses the real server (`server/src`) with its database in memory |
| `batchstats` | Stats on a batch: days in each stage, start to bottles, how fermentation went, adding a missing stage change, a split batch, folding |
| `targetdate` | The days to the target gravity in a batch's Stats, with the date they land on, which stays put from day to day and shows plainly once passed |
| `targetog` | A target ABV with no OG: the OG suggested in the batch and recipe forms, the ABV calculator's From a target mode and its honey link |
| `restorepreview` | What's in a backup before it's restored: what's added, replaced, deleted or left, by name; the settings switch; saving a backup first; Cancel; a zip that unpacks to too much |
| `roundtrip` | Back up, erase, restore: every record and setting comes back as it was |
| `share` | Sharing a recipe or batch: its Link and Post tabs, the list of places and the ones used lately, What's included, card shapes and colors per place, the text formats, Save image and copying, a batch's results and photo, Age for |
| `sharerecipe` | Recipes that travel: the link and the file in Share's Link tab, opening one when new to BrewHive or not, Import and its messages, adding with new ingredients and Undo, updating to a newer version, Make it mine |
| `htmlcard` | The share card as HTML for a website and an email, and the recipe inside the card image: saved, switched off, imported back |
| `sharepolish` | The share sheet: a spinner while the card is drawn, the Steps switch, ingredients by stage, editable text with a count and Reset, and a long recipe's left-out steps in a short caption |
| `pausedpage` | Two BrewHive pages with one stopped halfway through a save: the other says why it can't open and opens by itself later, and a save already asked for finishes without its page |
| `firstsync` | How far the first sync is: turning it on, stopping partway and carrying on, and linking a device, never saying Up to date before it's over |
| `sync` | Sync and backup with several devices: in More for everyone, turning it on, the recovery key, linking by code and QR code, putting two brew logs together, changes both ways, waiting while it's in the background, another window that's stuck, offline, the same thing changed on two devices, removing a device, recovering, a new key, turning off, and erasing one device without emptying the others. Uses the real server with its database in memory |
| `synctesters` | Sync while it's being tested: what turning it on says and links to, the account number, the time left and adding a code, its row in More, a paused account and what it can still do, too many devices linked, and too many photos in a day |
| `syncphotos` | Photos between two devices: one added in the app, a long line of them while the rest syncs, nothing saved in the background, a backup made before they've all come, no space left, deleting, and a device from before photos synced |
| `earlierdays` | Going back to an earlier day on two devices: what each day says, bringing back a deleted batch with its photo, going back all the way, what was added since staying, an older server and no connection |
| `ownserver` | Your own server, run as `server/README.md` says: the app, short links and sync, with a photo, from one program, with nothing sent anywhere else |
| `preview` | The one-file preview (`npm run build:preview`): demo mode, sync and links with their stand-ins, no service worker, nothing loaded from elsewhere but fonts |

## Adding one

New features and bug fixes get a check, in the same style. Add to the check that already covers that
part of the app if there is one, rather than starting a new file, and don't repeat what another one
confirms. Taking something out needs no check of its own: update the ones that expected it.
