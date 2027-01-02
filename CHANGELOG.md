# Changelog

All notable changes to BrewHive are listed here. Versions follow the roadmap:
minor versions are milestones (0.2 Ingredient library, 0.3 Equipment, 0.4
BrewHive Cloud and self-hosting, 0.5 phone apps, 0.6 community) and patch
versions are releases within a milestone.

## Unreleased

## v0.4.7 – 2027-01-01

### Fruit, yeast and Brix

- **Fruit added later:** log fruit or juice once a batch is under way, such as in secondary, and the entry
  shows what it does to the ABV: thinned by its juice, plus the alcohol from its sugar. The batch's ABV
  follows. It's an estimate: if you measure the gravity after mixing in the fruit and it has gone up,
  BrewHive uses your reading instead. In a stabilized batch it only thins and sweetens. Fruit you
  logged before stays as it was; open the entry to count it.
- **Adding fruit or juice,** a new calculator, works out the same before you add it.
- **A new must with fruit in it:** the honey calculator takes the sugar and juice of your fruit off the
  honey and water.
- **OG from your ingredients:** with no OG yet, a batch's form works one out from the honey, sugar, fruit
  and juice on its list.
- **Each fruit has its sugar,** in % of its weight (mostly USDA figures), and each juice its °Brix. Change
  them on the ingredient's page. Concentrates vary, so add the figure from the label.
- **Yeast tolerance:** each yeast has the alcohol it usually stops at. A batch says whether it can finish
  dry or where it should stop, the potential ABV stops there too, and a target past it names stronger
  yeasts.
- **Gravity readings in Brix,** from a hydrometer or a refractometer. A refractometer's is corrected for
  alcohol from your OG. It's saved as a gravity, with the Brix beside it.
- **The OG takes Brix too,** on a batch's form and on its timeline entry.
- Simple mode leaves out the fruit math; readings in Brix are there in both.

### Sync and backup

- **A page of its own,** opened from More: how it's doing, your devices, getting things back, and your
  account. More shows how sync is doing in one row.
- **Time left** is at the top of it, with its last day. In the last 30 days, the row in More shows it too.
- **Add a code** while sync is on: its days start when the ones you have end, so none are lost, and it
  covers all your linked devices. Before, a new code could only start a second, separate synced copy.
- **When your time runs out,** it says so and what happens to the synced copy, and a new code picks
  up where you left off.
- Backups in More is now called **Backup files,** as they're separate from sync and work without it.

### Calculators

- **In brewing order,** under four headings: planning a must, reading your gravity, along the way, and
  finishing and bottling. Calculators has its own icon now, in place of the test tube.
- **One Honey** in the honey and backsweetening calculators when you open them from More, since every honey
  counts the same. From a batch, your own honeys are still there to add to it.

**Updating from v0.4.6:** nothing to do. Your brew log, recipes and photos carry over as they are. Fruit you
logged before isn't counted in the ABV until you open its entry and turn that on. On your own server, update
the app and the server together; your synced data stays as it is. Sync is still being tested on brewhive.app
and takes a code there.

## v0.4.6 – 2026-12-27

### Getting started

- **Already have a brew log?** on the welcome screen, in place of "I already use BrewHive", which only
  worked with sync. Restore a BrewHive backup file, sync with another device, or import from MeadCorner
  (your whole account, or one batch).
- A backup or sync brings your settings along. MeadCorner uses what you picked on the welcome screen.
- **An empty Batches page** has the same three ways in, under Start a batch.
- In Simple, importing a batch that was split says it comes in as one, and how to bring in its parts.

### Wine and cider

- **Fermaid K and DAP:** the Nutrients calculator plans them in two doses, at 24 hours and at the
  1/3 sugar break, and takes off the nitrogen (YAN) your juice already has. Wine and cider start on
  it; mead stays on Fermaid O. **Log it** on a dose logs both.
- **Sulfite calculator:** the free SO₂ your pH needs, and the grams of K-meta or the Campden tablets
  to get there.
- **Acid calculator:** tartaric or malic acid to raise the acidity, potassium bicarbonate to lower it.
- **pH and acid:** a pH entry can also have your acid (TA) and free SO₂, and the calculators start
  from your last one.
- **Malolactic,** started or finished, on wine and cider. While it's going, Stabilized and the Sulfite
  calculator say to hold the sulfite, and once there's been one, to leave the sorbate out.
- **Pressed,** on wine, for the day it comes off the skins.
- **Daily reminders,** for punching down.
- **23 more starter ingredients,** like Fermax, wine grapes, sweet cider, pears, elderflower, cider and red
  wine yeasts, malolactic bacteria, kieselsol and oak chips. They're added to your list by themselves.
- **A wine in the sample data:** Backyard Merlot, six weeks in. If you have the sample data already,
  clear it and add it again to see it.
- Campden in Stabilized now gives the same sulfite as K-meta: 4 tablets for 5 gallons, where it said 5.

### Public recipes

- **Like public recipes:** a heart on each recipe in Public Recipes, with how many like it. Tap
  again to take it back. **Most liked** is a new way to sort, in the app and on
  [the web page](https://cloud.brewhive.app/recipes), and Statistics shows the likes your own
  recipes got. There's no account: your device makes a random code for each recipe you like, so
  it counts once and nobody can see what else you liked.
- In the list of public recipes, the ABV is under the name, so long names have more room.
- A shared recipe's version is on the line under its book, so more of the recipe fits on the screen.
- **For your own server:** one connection can give a recipe 10 likes in 30 days, and 30 likes in a
  day send an alert. The private page shows where likes came from, and can leave some out, put them
  back or stop new ones.

### README

- **A shorter README,** with moving pictures of the shelf, a batch and the cellar. Hosting a copy of
  your own is now in [docs/hosting.md](docs/hosting.md), and how the code is organized is in
  [CONTRIBUTING.md](CONTRIBUTING.md#how-the-code-is-organized).

**Updating from v0.4.5:** nothing to do. Your brew log, recipes and photos carry over as they are,
and the new starter ingredients join your list by themselves. If you have the sample data, clear it
and add it again to see Backyard Merlot. On your own server, the tables for likes are made the first
time the new version runs. Sync is still being tested on brewhive.app and takes a code there.

## v0.4.5 – 2026-12-26

### What you mostly brew

- **BrewHive asks what you mostly brew on a first visit:** mead, cider, wine or Freestyle. New
  batches, recipes and bottles start as that, with its icon: a drop of honey, an apple, grapes
  or a blue drop called Splash. If you already use BrewHive, it goes by what most of your
  batches are. Change it in Settings.
- **Freestyle** is the new name for Other, for ginger beer, tepache and anything else.
- **Icons suggest a style for cider and wine too,** as they do for mead: a pear is a Perry,
  berries make a Fruit cider, and green grapes a White wine. A name or style you typed stays.
- **Five new icons:** Grain, for a braggot; Sugar in white or brown, for an applewine or a New
  England cider; Snowflake, for ice cider and ice wine; Bubbles in white, gold or pink, for
  sparkling wine; and Elderflower. Grapes also come in pink, for a rosé.
- Hops on a mead now suggest a Metheglin, as a braggot needs malt.
- Changing the type of a new batch changes its icon with it, until you've picked one.
- An empty shelf, recipe list or cellar shows the icon of what you mostly brew.

### Settings

- **Settings have a page of their own, at the top of More:** what you mostly brew, Simple or
  Advanced, units, the theme, photos, and the sample data and erasing. More is about a third
  shorter.
- The Getting around lesson shows you Settings, and what you mostly brew.

### Sample data

- **Sample data is added only once.** With it on your shelf, Add sample data is hidden, so you
  can't end up with several sets.
- **Restore sample data** shows once you've deleted a sample batch, recipe, bottle or piece of
  equipment, and brings back only what you deleted, a batch with its timeline.

### Getting around lesson

- The first step rings the four tabs it talks about.
- Shelf and List are one step: try both, keep the one you like and tap Next.
- On Recipes and Cellar nothing is ringed, so you can look at the page itself.

### Privacy page

- **It says where data is stored:** short links and synced copies in Cloudflare's Western North
  America region, and the mailing list with PikaPods in the United States. It also says how
  sending data there from Europe is covered.

### Fixed

- In Simple, a new batch no longer has an empty box under Volume.
- Back in a lesson works from every step. After a step that had you tap something, it jumped
  straight forward again.
- In a lesson, the arrow to something off screen no longer stays for the next step.
- The README, privacy page and terms say where Customize is now: under Settings, in More.

### For contributors

- **The browser checks finish sooner:** six of them waited 30 seconds or more for something that
  isn't on the page. The four machines that share them now each get about as much to do.
- A check that waits over 20 seconds on one step is named at the end of the run, and as a
  warning on the pull request.

**Updating from v0.4.4:** nothing to do. Your brew log, recipes and photos carry over as they
are, icons included. Batches, recipes and bottles marked Other now say Freestyle. BrewHive works
out what you mostly brew from your batches, and you can change it in Settings, now a page of its
own at the top of More. Sync is still being tested on brewhive.app and takes a code there.

## v0.4.4 – 2026-12-26

### Statistics

- **Statistics in More, below Calculators: your brewing in numbers**, for all time or one
  year. How many batches, how much you've brewed and how many bottles you've filled; averages, with
  photos per batch; how much of it is mead, cider, wine or something else, and the styles of
  each with a tap; and records, such as your strongest and fastest batch. A batch you split
  counts once.
- **Your yeasts, side by side:** by your ratings, speed, ABV or attenuation. One with a
  single batch to go by is kept apart. Each yeast has a page with its averages and
  batches, and a batch with two yeasts isn't counted, as there's no telling which did the
  work. A yeast's page in Ingredients links to it, and a batch's Stats says how it did next
  to your others with the same yeast.
- **People:** who you've gifted the most bottles, and who's given you the most tasting
  feedback. Tap someone for what they thought of each brew and the bottles they got.
  Renaming someone now changes their tastings too.
- **Most used to ferment:** honey, juice, grapes or whatever brings the most sugar to
  your batches, with how much you've used.
- **Public recipes: how often yours are viewed and added,** for each recipe you've listed.
  Counting starts with this update. BrewHive Cloud keeps only the totals, never who
  looked, and only your own devices can see them. Private links, and links with a preview
  that aren't listed, aren't counted. The
  [privacy page](https://brewhive.app/privacy.html) says how it works.
- **Given to and Taster suggest the same names,** so one person isn't listed twice.

### Importing from MeadCorner

- **Bring in your whole MeadCorner account at once,** from the one JSON file its account
  export makes: every batch with its volume, timeline, bottles, notes and reminders. Tick
  the batches you want, and tap one to check or change it. One you already have starts
  unticked, and Undo takes it all back out.
- **Say how many bottles you still have,** for each size in a batch, and where the
  others went if you remember: drank, gifted or entered in a competition. If they're all
  gone, one switch on the list says so.
- **Bottles that are gone still count as filled** in Statistics, and are in the Cellar under
  Empty. They have no date, so where they went counts under All time and not in a year. Tap
  one to add who got it, the competition, or a date. Editing the bottling later keeps the
  full count.
- **Split batches come in as splits.** When a batch was racked into several vessels and your
  notes name them (A2, B2, Jar 3), each becomes a batch of its own, with the entries that
  name it. An entry that names none goes by what else you logged that minute or day.
  Without names it's only offered.
- **Check a split against its timeline.** The entries BrewHive had to guess are listed right
  above the timeline. Tap one to see it there and change its part, then go back. The
  timeline marks where the batch was split, and which part each later entry goes to.
- Your own MeadCorner ingredients can join your list. The button at the bottom of a new
  batch is now called Import from MeadCorner.
- **Smart hydrometer readings come in** from a batch's CSV. They were all skipped. The
  first reading is the OG, unless you typed one in within a day of it, and after that the
  last reading of each day is kept, with its temperature.
- **Step feeds keep their gravities and what was fed,** so the ABV counts them. They came in
  as a note, or not at all.
- **Jugs and carboys no longer land in your Cellar.** A bottling into anything over 1.5 liters
  starts as Racked. A new Bottlings list in the preview lets you change any of them.
- Notes on a bottling go on its bottles too, ingredients counted in pieces have a plain
  count, and files with a year of hydrometer readings fit.
- The import preview lists the latest entries on top, like a batch's timeline.
- Taster names suggested for a new tasting always start with the latest, also when two were
  logged in the same minute.

### Styles

- **Cider has styles to pick from,** such as Modern, English, Fruit and Ice cider, each with a
  line on what it is, and Something else for your own.
- **Something else works.** Typing your own style and tapping Use this style did nothing, on
  batches, recipes, imports and bottles.
- **A cider or wine without a style no longer says Mead.** It says what it is.
- Bottles have a Type, taken from their batch, so a cider's bottles get the cider styles.

### Bottling

- **A bottling goes on the timeline on its Bottled on date.** It was always put on today,
  even with an earlier date picked. The final reading and carbonation logged with it go on
  that day too, and changing the date later moves them all.
- **To fix a bottling already on the wrong day,** tap it in the timeline and save.
- **Adding bottles to a batch marked as bottled earlier** starts at the day it was marked,
  not today.
- **The tip for a closer bottle size says what's left in whole mL,** also after you change a
  count. It could say 392.70399999999995 mL.
- **Auto-calculate no longer sets a size to -1 bottles** when the count you type fills the
  batch exactly, such as 4 quarts in a 1 gallon batch.

### Public Recipes

- **More room for the recipes.** Sort is beside the search box, and the text above it is
  gone.
- **It opens as a list,** and remembers if you pick the shelf instead. The web page at
  [cloud.brewhive.app/recipes](https://cloud.brewhive.app/recipes) opens as a list every
  time, as it uses no cookies.

### Lessons

- **No more Get started card on Batches.** If you say no to Show me around, or stop a lesson,
  BrewHive doesn't ask again. Lessons are in More whenever you want one.

### Your own server

- **Run BrewHive with Docker:** put your address and a sync code in one file, and one
  command starts the app, short links, sync and HTTPS. Your data is in one folder you can
  back up. [How to set it up](server/README.md#with-docker).
- **Not tried yet:** a real domain with a public certificate, a Raspberry Pi, or Docker on
  Windows or Mac. If you run it on one, an issue saying how it went helps.

### For contributors

- **A check for the Docker setup** runs on every pull request: `node
  scripts/check-docker.cjs` builds it, opens it over HTTPS, and makes sure links, sync and
  photos are still there after a restart.
- **The browser checks finish sooner on pull requests:** four machines share them, and
  the site checks run beside them. Every check still runs, and `npm run checks` on your
  own computer is as before, with `--shard=1/4` to run a share.
- **Screenshots from a failed check are kept** on GitHub, as they were meant to be.
- **The bottling check waits for all of the sample data,** so it no longer fails now and
  then on a busy computer.
- **Five more checks no longer fail now and then:** the sharing check waits for the
  card's picture to load, the short links check waits for More's card to fold, two
  bottling checks wait for your bottles to be listed, and the nutrient check allows for
  the clock moving on a minute.

**Updating from v0.4.3:** nothing to do. Your brew log, recipes and photos carry over as
they are, and Statistics is worked out from what you've already logged. Batches you imported
from MeadCorner before stay as they came in. To get what was missed, import one again and
delete the old copy, along with anything you added to it since. A bottling on the wrong day
moves once you tap it in the timeline and save. Sync is still being tested on brewhive.app and
takes a code there.

## v0.4.3 – 2026-12-25

### Sync and backup, for testers

- **Sync and backup is in More for everyone**, marked **Being tested**. On brewhive.app
  it takes a code for now. **I already use it on another device** is there too, so the
  app on an iPhone's Home Screen can be linked.
- **The [privacy page](https://brewhive.app/privacy.html) and
  [terms](https://brewhive.app/terms.html) cover sync:** what's stored and for how long,
  what we could and couldn't hand over if authorities ask, and what sync is for.
- **An account number** in the card, for when you write to us. It's random and says
  nothing about you.
- **Limits on BrewHive Cloud:** 6 linked devices, 10 newly linked in 30 days, 12 MB for
  one photo, and 3 GB of photo downloads a day. Past that, the rest of the photos come
  the next day, and everything else keeps syncing. Your own server keeps its old limits.
- **An account with unusual activity can be paused.** Your brew log stays on your devices
  and works as before, and the card says so and how to reach us. A report alone never
  pauses anyone.
- **For help or to report abuse,** write to support@brewhive.app. Encrypted short links
  are reported there now too, instead of in a public issue.

### Sharing

- **One choice for who can see a recipe you share by link:** **Private link**, **Link
  with a preview** or **Public recipe**, in place of the **Make public** and **List in
  Public Recipes** switches. Anyone with either kind of link can open it, and only a
  public recipe can be found without one. Links you've already made work as before.
- **Picking Public recipe lists nothing by itself:** **List it and copy the link** does.
  Picking another option takes it off the list.
- **A batch no longer offers to be listed in Public Recipes,** which failed when the
  batch had no steps. List its recipe instead. One you listed before can still come off.
- **Sharing a batch says whose steps go along:** **Steps from its recipe**, since a batch
  has none of its own.
- **All your short links are in More,** under **BrewHive Cloud Sharing**: every recipe and
  batch that has some, with a way to open it, its QR codes and **Delete**. They're there
  with sharing turned off too, so you can still delete one.
- **BrewHive Cloud Sharing and Sync and backup fold in More.** Folded, one line says how
  each is doing, and whether sync needs a look.
- **Listing needs BrewHive Cloud Sharing on,** and Share and More now say so.

**Updating from v0.4.2:** nothing to do. Your brew log, recipes and photos carry over as
they are, and links you've already made keep working. Sync stays off unless you turn it on.

## v0.4.2 – 2026-12-24

### Batch stats

- **See how long a batch spent in each stage.** The new **Stats** card on a batch
  has a bar with the days in Primary, Secondary and Aging, and the time from the
  start to bottles and in bottles since. It's worked out from your timeline, so
  older batches have it too. A split batch counts the time before the split.
- **How fermentation went:** days to the final gravity, the average and fastest
  rate, and when it was last racked. Attenuation, the rate now and the days to your
  target moved here from Details.
- **If a stage change is missing**, Stats says so instead of guessing, and **Add a
  stage change** fills it in.

### A calmer batch page

- **Coming up** sits under a batch's numbers, with its reminders and only the next
  nutrient dose, so what to do next is in one place. With nothing to do, it isn't there.
- **Nutrient doses are in Ingredients now**, instead of a card of their own that listed
  them a second time. **Fermaid O** opens to every dose, when it's due and **Add**, with
  **Change** and **Remove** for the schedule under them. Once they're all in, it folds to
  one row.
- **Rating** moved down, right above the timeline.

### Tidier screens

- **Fold the sections in Equipment.** Tap **Vessels**, **Bottles and supplies** or
  **Other gear** to close it, and again to open it. Closed, each says how many it
  has, and what's low or out. They stay the way you left them.
- **Coming next in More starts closed.** Tap it to see what's planned.

### Fixes

- **Going back keeps your filter.** Open a batch from **Bottled**, go back, and
  you're still on Bottled instead of Active. The Cellar's filters do the same. They
  start over when you reopen BrewHive.
- **A batch you delete stays deleted on your other devices** when one of its photos is
  a recipe's cover or a bottle's label. Sync used to bring it back.
- **A paused BrewHive page no longer keeps the others from opening** in nearly every
  case. A phone can pause a page in the background halfway through a save, and every
  other BrewHive page then said it "couldn't open its data" until the browser was
  force stopped. Saves now finish without the page, and sync saves a little at a
  time, only while BrewHive is in front.
- **If storage is still locked, BrewHive keeps trying** and opens by itself once it
  can. It also says what to do if it stays that way, and not to clear the browser's
  data, which would erase your brew log.
- **Batches and bottles no longer jump when you switch pages on a PC.** The shelf was
  drawn with 3 columns for a moment before it had the window's width. Pages also line
  up with each other now, with or without a scrollbar.
- **Labels with a photo no longer show their icon first.** Coming back to a page, the
  photo is there right away. The first time, the label is blank until it's read.

### Sync and encrypted backups, on your own server

- **Not open on BrewHive Cloud yet.** On brewhive.app it's still being tried out and
  needs a code. We'll say here when it opens. On your own server it works now: one
  program serves the app, short links and sync
  ([how](server/README.md#the-app-links-and-sync-together)).
- **Keep the same brew log on your phone and computer.** Turn on **Sync and
  backup** in More, save your recovery key, and link your other devices with a code
  or a QR code. Changes go both ways by themselves, and it still works offline.
- **Only you can read it.** Everything is encrypted on your device before it's
  sent. There's no email address or password. The recovery key gets your brew log
  back if you lose every device, and nobody can reset it for you.
- **Nothing is lost when two devices change the same batch or recipe.** Edits to
  different things are both kept. If the same thing changed on both, BrewHive uses
  the newer one and lets you pick the other.
- **See how far the first sync is**, in More and while a device is linking. If it stops
  partway, it says why and carries on from there by itself.
- **Joining two brew logs shows what happens first**, and offers a backup.
- **Remove a device** you've lost, make a new recovery key, or delete the synced
  copy. Erasing everything on one device leaves the others alone.
- **Photos sync too.** Each one is encrypted on your device like the rest. They
  go one at a time, after your batches and recipes, so a lot of them doesn't hold
  anything up. More shows how far they are, and how much space you've used.
- **Go back to an earlier day.** **Earlier days** lists what was changed or deleted on
  each of the last 30 days. Pick one to see what comes back and what goes back to how it
  was, then bring back only what was deleted, or do all of it. What you've added since
  stays. Deleted photos can come back too, unless their space was needed.
- [How sync works](docs/sync.md) has the details.

**Updating from v0.4.1:** nothing to do. Your brew log, recipes and photos carry over
as they are. Stats are worked out from the timelines you already have, and nutrient
schedules you've started are in Ingredients, with their doses still logged.

## v0.4.1 – 2026-12-23

### Gifted bottles and cellar stats

- **Say who you gifted a bottle to.** Pick **Gifted** in **Log a pour** and type a
  name in **Given to**, or tap someone you've gifted before. The bottle's pours
  then say "Gifted 1 bottle to Sam". For bottles you've already gifted, edit the
  pour. Names stay in your browser and your backups.
- **Cellar stats.** **Stats**, at the top of the Cellar, counts the bottles you
  drank, gifted and entered in competitions, for all time or by year. Each has its
  own page: your favorites and latest pours, who got what bottles, and every
  competition entry with its result. Tap a person to see their bottles or rename
  them, and tap a pour to edit it.
- **Competition and Result** when you log a bottle entered in a competition. A
  result like "2nd place" or "gold" counts as an award in the stats.

### Public Recipes

- **List in Public Recipes works as soon as you turn it on.** It used to wait
  until you copied the link or showed its QR code. Share says when the recipe
  is on the list, or why it can't be. Turning it off takes the recipe off right
  away, and its link keeps working.
- **Public Recipes is open to everyone**, under **Recipes**. Looking through it
  and adding recipes doesn't need BrewHive Cloud Sharing turned on any more.
  Nothing loads until you open it, and only your search is sent. Listing your own
  still needs the switch.
- **A shared recipe opens with its steps showing.** They used to start
  collapsed.

### Types of brew

- **Beer and kombucha aren't offered for now** when you add a batch, a recipe or
  an import, or as kinds in Public Recipes. Batches and recipes that already are
  beer or kombucha keep working, and keep their type and styles when you edit them.

**Updating from v0.4.0:** nothing to do. Your brew log, recipes and photos
carry over as they are, and the stats count the pours you've already logged.
To add a name to a bottle you've already gifted, or a result to a competition
entry, edit the pour. BrewHive Cloud Sharing stays the way you set it.

## v0.4.0 – 2026-12-23

### A simpler Share

- **Share has two tabs.** **Link** copies a link that adds the recipe to
  someone's BrewHive, with the recipe file beside it. **Post** makes the
  picture and text for wherever it's going. Share opens on the tab you used
  last.
- **One list of places** instead of a row of chips, with the ones you used
  lately on top. Messages, WhatsApp, Signal and Telegram made the same thing,
  so they're one place now.
- **What's included** has every choice behind one row that says what goes
  along: steps, notes, your rating and your name (it was **Shared by**), and in
  Post the picture and the recipe link.
- **Light or Dark** is under the picture in Post. It starts light whatever theme
  the app is in, so shared recipes look alike.
- **With BrewHive Cloud Sharing on, links are short ones**, made as you copy
  or share. A long link is only offered when a short one can't be made. With it
  off, Share copies the long link, as before.

### Additions matched to your ingredient list

- **Add asks if it's already on the timeline.** When the same ingredient was
  logged without being ticked off, **Use this one** ticks it off with that
  entry instead of logging it again. If it was listed twice, the extra line
  comes off.
- **Ingredient and Sugar added entries can tick off one that's waiting.**
  Logging 8 oz of honey with 8 oz still on the list picks that one, instead
  of listing it again. You can pick another, or add it as new.
- Fixed: changing an ingredient entry to **Sugar added** cleared the
  ingredient, and saving listed it a second time. It now brings the
  ingredient, quantity and unit along, and keeps its one line on the list.
- Fixed: an imported batch lists repeat additions as one total. Editing one
  of them replaced the total with its amount; now the total changes by the
  difference.

### Short links and QR codes

- **BrewHive Cloud Sharing (free) makes short links and QR codes** for your
  recipes and batches: 46 characters instead of several hundred, and a code
  small enough for a bottle label. Turn it on in **More**; it's off to start.
  Then **Copy short link** in Share makes one and copies it.
- **They're encrypted** unless you say otherwise. The recipe is locked on your
  device before it's sent, and the key is in the part of the link browsers
  don't send, so BrewHive Cloud can't read it. Only a recipe you copy or share
  a link for is sent, with what you chose in Share.
- **A link is a snapshot**, of that version and those choices, and works until
  you delete it. A recipe or batch with links has a row that lists them, to
  show the QR code again or delete one. Deleting it stops it everywhere,
  printed QR codes included. What deletes a link is kept on your device and in
  your backups.
- **Make public**, off to start, makes a link that isn't encrypted, for
  posting where everyone can read it: `cloud.brewhive.app/r/` and 8
  characters. It opens as a page with the whole recipe, so people without
  BrewHive and AI assistants can read it, and chats show a preview with its
  name and ABV. Both show its icon and color, on the book BrewHive draws for
  it. A button on the page adds it to BrewHive, and another reports
  it. Search engines are asked to leave these pages out.
- **Public Recipes** is a place to find recipes other people chose to share, at
  `cloud.brewhive.app/recipes` and under **Recipes** in the app. Search by name
  or ingredient, pick a kind, and see them as books or as a list. Opening one
  shows the whole recipe, and you choose whether to add it.
- **List in Public Recipes** puts a public link there. It's off to start, and
  each link in a recipe's list can be added or taken off later. A filter turns away
  web addresses, contact details, slurs, copies and recipes that are missing
  their ingredients or steps, and says what to change.
- **Reports count once per connection for each recipe.** Three take a recipe off the
  list until someone has looked. To tell connections apart the server keeps a
  scrambled code for up to 30 days, never the IP address.
- A shared recipe with four or five icons keeps them all. It used to arrive with
  three.
- Anyone can open a short link, with the switch on or off, or paste one into
  **Import a recipe**. It needs the internet the first time; once added, the
  recipe works offline.
- Long links, pictures and recipe files work as before, with no server.
- Whoever runs the server can hear about reported links on Discord or
  Telegram, and open a private page from there to read the reports, put the
  recipe back, keep it off the list or delete the link.
- The privacy page and terms say what BrewHive Cloud keeps, and how to report
  a link. Its server is in
  `server/`, to read or to run yourself.

### Simpler drafted steps

- **Steps drafted from a batch's timeline leave amounts to the ingredient
  list.** Only an addition that isn't on the recipe's list keeps its amount in
  the step.
- **Days are a choice now**: tick **Include days** in Save as recipe or Update
  recipe to start each step with its day. It's off to start, since later days
  vary from brew to brew, and "Day 1" is never written. An addition made on
  several days always says which, like "Add Fermaid O on days 2, 3, 4 and 7",
  so a nutrient schedule isn't lost.

### Roadmap

- **v0.4 is BrewHive Cloud, or your own server.** Short links, QR codes and
  public recipes are in this release; sync and encrypted backups follow in
  later v0.4 releases. The phone apps move to v0.5, community recipes stay in
  v0.6, and AI assistants through MCP are planned for later. **Coming next**
  in **More** lists them, with smart hydrometers, more import formats and
  printable labels.

**Updating from v0.3.21:** nothing to do. Your brew log, recipes and
photos carry over as they are, and BrewHive Cloud Sharing is off unless you
turn it on in **More**. Links and recipe files you've already shared keep
working, and public links you've already made aren't in Public Recipes unless
you list them. Steps already saved on your recipes don't change.

## v0.3.21 – 2026-12-22

### One row for repeated additions

- **An ingredient added more than once in a stage is one row with its
  total**, like "Fermaid O, 4 additions, 3.6 g", on batches and recipes. Tap
  it to see each addition, with its date, its **Add** button or its edit
  button. Amounts that convert add up (3 lb and 8 oz is 3.5 lb); weight and
  volume stay apart. The timeline still shows every entry.
- **Shared cards and text say how it goes in**: "3.6 g Fermaid O, in 4
  additions of 0.9 g", or "3.5 lb Clover honey, in 2 additions: 3 lb, then
  8 oz". Recipe links and files still carry each addition.
- Fixed: **Update recipe** and the changes between versions only looked at
  the last addition of an ingredient added more than once. A change to an
  earlier one wasn't listed, Compare repeated the row, and updating a recipe
  from a batch could give every addition the last one's amount.

### Splits share one history

- **What came before a split is changed in one place.** The OG, the start
  date, the timeline up to the split and the ingredients already added are
  read-only on the splits. Change them on the batch that was split and every
  split follows, each with its share of the ingredients.
- **A split's timeline starts at the split.** The shared history is folded
  under **Before the split**, below what was logged since. Tap it to open; it
  stays the way you leave it. Tap an entry in it to go to that entry on the
  original batch, open for editing.
- **Add entry** is on a batch that was split, for something you forgot to log
  before the split. An entry dated on the wrong side of the split says where
  it belongs.
- Fixed: splits kept the OG from the day of the split when it was corrected
  on the original, saving any change to a split added a second OG to its
  timeline, and removing that one made the next reading the OG. Splits you
  already have are put right when BrewHive opens: they take the original's OG.

### Step feeding in recipes

- **Recipes keep what was fed.** Saving or updating a recipe from a batch
  with step feeding says so under its Target OG, like "+25 pts fed", and
  counts it in the ABV and in where it finishes. Before, a batch fed from
  1.052 to 1.077 gave a recipe that finished at 0.976.
- **Step feeding adds** is a new optional field when editing a recipe. It
  counts as a change to the version, and goes with a recipe you share.
- A recipe you saved before from a batch with step feeding gets it with
  **Update recipe** on that batch.

### Sharing that carries the recipe

- **A shared recipe can be added to someone else's BrewHive.** Share puts a
  recipe link in the text. Opening it shows the recipe, and Add to my recipes
  saves it. The recipe is inside the link itself, so there's no account and
  no server sees it.
  - The **Recipe link** switch leaves it out. Instagram, Threads, Pinterest
    and stories never get one, as links can't be tapped there.
  - **Save recipe file** saves the same thing as a `.brewhive` file.
  - **Shared by** adds your name. It's off until you turn it on.
  - Costs, ratings and photos are never in it, and notes only when you turn
    them on.
  - A batch shares as a recipe too, with its real results in the notes.
  - A very long recipe says when its link is long enough that some apps may
    cut it short, or too long for a Discord message. Past 200 ingredients or
    steps, both you and the person who opens it see what's left out.
- **The card image carries the recipe too.** Save the image and send the file,
  and it can be imported like a recipe file. Many apps take it out when they
  send a picture (Instagram and most chats do), so the link is the sure way.
  With Recipe link off, it isn't in the image either.
- **A card for your website.** Share has a new place, Website: the recipe as a
  card in HTML, with its drawing and an Add to BrewHive button. Copy HTML to
  paste it into a page, or save it as a file. It has no scripts, and nothing
  loads from other sites.
- **A card for your email.** Email now copies the card itself, to paste into
  a message, with Copy as text and Save image beside it.
- **Import a recipe**, on Recipes, takes a pasted link, a recipe file or a
  BrewHive card image. You see it before anything is saved. Ingredients you
  don't have are ticked to be added to yours; untick any you don't want. Undo
  takes it all back out.
- **Recipes you add stay as their author wrote them** and say who shared them.
  Your rating, notes and cover photo are yours to change. **Make it mine**
  makes a copy you can edit, which says what it's based on and who by, also
  when you share it on.
- **Newer versions.** Opening a newer version of a recipe you added shows what
  changed. Update keeps your rating, notes, cover photo and batches, and the
  version you had; Keep both adds it as a separate recipe.
- A batch brewed from someone else's recipe saves as a new recipe of your own,
  based on theirs.
- The format is written down in
  [docs/recipe-format.md](docs/recipe-format.md), for other apps to use.

### Safer restoring

- **See what's in a backup before restoring it.** Picking a file shows when it
  was saved, what's in it, and what would be added, replaced or deleted on this
  device. **See every change** lists them by name. Nothing is saved until you
  tap Restore.
- It says in words what happens to the batches and recipes you have: a backup
  is added to them, and when the same one is in both, the newer copy is kept.
- When something of yours would be replaced or deleted, BrewHive says so and
  offers to save a backup of this device first.
- **Use this backup's settings too** is a switch now. Restoring used to replace
  your units, theme and mode without saying so.
- A zip made to unpack to far more than a backup should is stopped before it
  can freeze your device, and nothing is changed. Large backups with photos
  still restore.
- Everything but the photos is restored together or not at all, so running out
  of space can't leave half of it.

### Less on More

- **Import from another app** is gone from More. Import batch from CSV is at
  the bottom of a new batch, and Import a recipe is on Recipes.

**Updating from v0.3.20:** nothing to do. Your brew log, recipes and
photos carry over as they are. Batches you split before take the OG of the
batch they were split from, so their ABV can change if you had corrected
that OG after the split. A recipe you saved from a batch with step feeding
gets the fed points with **Update recipe** on that batch.

## v0.3.20 – 2026-12-21

### Recipe versions

- **Recipes have versions.** The recipe says which one it is, like
  "v2 · Sweeter", and tapping that opens the versions list. Versions are
  shown short, as v1, v2 and v3; screen readers say "Version 2".
- **Unsaved changes.** Changing the ingredients, steps, targets, batch
  size or age shows a banner with what changed. Several edits add up until
  you save:
  - **Save to v2** puts them into the current version, while no
    batch was brewed from it and it wasn't shared.
  - **Save as v3** makes a new one, with an optional short name.
    Once a version was brewed or shared, this is the only choice, and the
    banner says why. The batch a recipe was saved from doesn't count: it
    came first, so fixing up the recipe it gave (its steps, say) can still
    go into v1.
  - **See changes** lists them, and **Discard** goes back to the version.
  - The name, notes, rating, icon and cover photo save as before.
- **Starting a batch or sharing** with unsaved changes asks to save them
  first, so every batch and every share points to a real version. A batch
  shows the version it came from next to its recipe.
- **The versions list** shows every version, newest first, with what
  changed, the batches brewed from it and their ratings. Tap one to see
  how it differs from the current version, and to:
  - **Start a batch from it,** without changing the recipe.
  - **Share this version,** even while working on a newer one.
  - **Restore** it: a new version, a copy of it. Nothing is lost.
  - **Make a copy,** a recipe of its own, "Based on" the original.
  - **Rename** or **Delete** it. The current one can't be deleted, the
    numbers never change, and you're warned when batches were brewed from
    it or you shared it.
- **Compare two versions** side by side: only what differs, or
  everything, and how each one brewed.
- The first version is named **Original** once there's a second, unless
  you named it.
- **Quiet in Simple mode,** and in Advanced when **Recipe versions** is
  switched off under Customize: no banner or versions, edits save as
  before, and starting a batch saves a version for you when the recipe
  changed since its last batch. Switching versions on shows them all.
- Existing recipes start at version 1. The sample Bramble Melomel has two.

### Recipes from batches

- **Draft steps from the timeline:** Save as recipe and Update recipe can
  write the recipe's steps from what was done on the batch, in order and
  by day, such as "Days 2 and 4: Add Fermaid O, 1.5 g." Additions made
  the same day are one step. Notes are left out unless you tick
  **Include notes.** When updating, add them after the recipe's own steps
  or replace them.
- Update recipe's changes become unsaved changes on the recipe, ready to
  save as a version.

### Batches

- **The days to the target gravity now give a date too.** In a batch's
  Details, the "To 1.000" row (or your target gravity) reads like
  "About 3 days (Dec 23)". The days are counted from your last reading,
  so the date is where they land, and it stays the same from one day to
  the next until you take another reading.

**Updating from v0.3.19:** nothing to do. Your brew log, recipes and
photos carry over as they are. Each recipe you have starts at version 1,
just as it is now. In Simple mode nothing looks different; in Advanced,
**Recipe versions** can be switched off under More > Customize.

## v0.3.19 – 2026-12-19

### Sharing

- **Share a recipe or a batch,** set up for where it's going. The new
  share button at the top of a recipe or batch asks where to: Instagram,
  Facebook, Reddit, Messages, WhatsApp, Signal, Telegram, Discord,
  Threads, X, Bluesky, Mastodon, Pinterest, a story or TikTok, Nostr, a
  forum or email. Each gets the picture and text that suit it:
  - **Instagram, Facebook and Threads:** a tall 4:5 card with the steps,
    and a caption with hashtags copied to paste under it.
  - **X, Bluesky and Mastodon:** a square card, and a post that fits
    their length.
  - **Pinterest:** a 2:3 pin. **Story · TikTok:** full screen, 9:16.
  - **Reddit:** text formatted for a post (Reddit joins single lines, so
    plain text runs together there), with the square card to post too.
  - **Discord:** its own formatting. **Forum:** BBCode, for forums like
    Homebrew Talk. **Nostr:** a note with hashtags.
  - **Messages, WhatsApp, Signal, Telegram and email:** the card and the
    recipe as text, together.
  - **Custom:** any of the four shapes.
- The card is drawn with the recipe's book or the batch's own vessel, in
  its color, or with a photo in their place, in light or dark colors. The
  text takes the size that fits. On a phone, **Share** opens your share
  menu with it ready; on a computer, **Save image** downloads it and the
  text is copied, with a line saying the browser can't share pictures
  to other apps.
- Share remembers where you last shared, and starts there.
- A batch shares its real results: its OG and its gravity now or final
  one, the ABV, when it was started and bottled, and the recipe it came
  from, with that recipe's steps.
- Costs are never shared. Notes, the photo and your rating are only
  included when you turn them on.
- **A Steps switch on every card,** on at first. A square card now has
  the steps too: with ingredients on the left and steps on the right, or,
  for a longer recipe, everything running down the left column and on
  into the right. The switch takes the steps out of the text as well.
- **Ingredients by stage:** when some go in after Primary, the card and
  the text list them under Primary, Secondary, Aging and so on. When
  everything goes in at the start, it stays one list.
- **The text is shown, and can be changed, for every place,** not only
  Reddit and Nostr: the caption or text sits under the card, with a count
  where there's a length limit. Copy and Share use what you've written.
  Each place keeps its own changes while the sheet is open, and **Reset**
  brings back the text BrewHive made.
- **When a recipe is too long for the card,** it says so at the bottom:
  "+ 4 more steps in the caption", or just "+ 4 more steps" when the
  caption has no room for them. Captions now carry the steps: all of
  them when they fit, otherwise the ones the card leaves out, under
  "More steps:".
- **A spinner while the card is drawn,** over the last card, so you can
  tell it's working.
- **Share one of your photos instead of the card.** A **Picture** row
  under the preview offers the drawing and every photo of the batch,
  newest first (for a recipe: its cover, then photos of batches made from
  it). A photo you pick fills the whole image, with a band at the bottom
  for the name, what it is, the ABV and "Made with BrewHive", and the
  whole recipe goes in the caption. **On the card** puts it on the card
  instead, in place of the drawing. This replaces the Photo switch, which
  could only use the newest photo. Sharing a recipe offers its photos the
  same way, even with no cover.
- **Position a shared photo:** with a photo picked, **Position** opens
  the same screen as a recipe's cover, shaped like the picture (or the
  card's square). Drag it, pinch or slide to zoom, and **Done** draws the
  card again. The part the name band covers is shaded. The position is
  kept for each photo and shape while the share sheet is open, and isn't
  saved to the photo, so a cover keeps its own framing.

### Batch cover photos

- **Tap a batch's vessel to give it a cover photo,** as with a recipe's
  book: pick one of its photos, or take or choose a new one (added to its
  photos). It shows on the vessel's label on the batch page and the shelf,
  and on the book once the batch is archived. **Position** moves it in the
  label; **Remove cover** puts the flavor icon back and keeps the photo.
- **Save as recipe** brings the batch's cover along. **Update recipe**
  lists the cover as a change you can untick, and when the batch's cover
  was removed, offers to remove the recipe's too. The recipe uses the same
  photo, so it takes no more space and keeps the same position.
- **A photo taken for a recipe's cover is kept** when another cover
  replaces it, by the recipe's Cover photo or by Update recipe, and when
  the cover is removed. It stays in the recipe's Cover photo, marked
  "Taken for this recipe", to pick again, and in Share. **Delete photo**
  there deletes it, after asking. Before, it was deleted as soon as it was
  no longer the cover.
- Share offers a batch's cover first.

### Recipes

- **Age for:** a recipe can say how long it should age before it's
  ready, in weeks or months. It shows under the recipe's name and on its
  card. When a recipe has none, Share offers **Add how long to age it**,
  which opens the recipe's form at that field. The sample recipes have
  one.

### Reminders

- **"Backsweeten or bottle" is suggested for the next day** after
  stabilizing, not in 2 days, since about 24 hours is the usual wait for
  the sorbate to work.

### Fixes

- **Removing a recipe's cover photo** no longer shows "The screen
  couldn't be drawn". For a moment the book still had the old photo's
  picture with no photo left to place it by. A photo that changes or goes
  now never shows the last one's picture.

**Updating from v0.3.18:** nothing to do. Your brew log, recipes and
photos carry over as they are. Recipes and batches simply have new,
optional fields: how long to age a recipe, and a batch's cover photo.

## v0.3.18 – 2026-12-18

### Import a batch from MeadCorner

- **More > Import a batch** reads a batch journal exported from MeadCorner
  as CSV. New batch has it too, as an **Import batch from CSV** button under
  Start batch. The file is read on your device and nothing is sent anywhere.
- **A preview before anything is saved.** The name comes from the file name
  ("Blueberry melomel"), with an icon, color, type and style suggested from
  it, all changeable with the same icon picker as a new batch. The stage is
  guessed from the entries (Bottled if there's bottling, Aging if there's a
  final reading, otherwise Primary) and says why. Volume isn't in the file,
  so it can be filled in here.
- **What will be imported** counts the ingredient list and each kind of
  timeline entry, and updates as you change them.
- **Ingredients**: repeat additions of the same ingredient are added up
  into one line ("Fermaid O, 6.75 g, 3 additions"), matched to your
  ingredients by name for their category and price. Each line's stage comes
  from when it went in (Primary up to the final reading, Aging after it,
  Bottling on the bottling day) and can be changed. Delete a line with ×, or
  all of them with Delete all (Put them back undoes it). The ingredient
  entries stay on the timeline either way.
- **Show every entry** lists the entries by day, to untick any to leave
  out, with Unselect all / Select all.
- What comes in: the first gravity reading is the OG, the one marked final
  is the final reading, tastings keep their notes with ratings out of 5
  doubled to 0 to 10, temperatures and pH come in as readings, and notes
  keep their title as the first line. Bottling rows saved together make one
  Bottled entry and Cellar bottles in each size (sizes in ounces or liters
  are converted to mL), still, petillant or sparkling, with the ABV the
  readings give. Hydrometer logs are kept to one reading a day.
- **Imported ingredients aren't taken off your stock**: it's an old batch.
- **Photos aren't imported.** MeadCorner keeps them online, and BrewHive
  doesn't fetch from other apps or keep the links. Their captions come in as
  notes with an **Add photo** button, and the batch says how many weren't
  imported until they're added (or *Don't ask again*).
- Importing a file whose batch you already have (same name and start date)
  warns that it makes a second one. **Undo** on the confirmation takes the
  whole import back out.

### Several sweeteners when adding sugar

- **Sugar added** (backsweetening or step feeding) takes more than one
  sweetener: *+ Add another sweetener* adds a line, each with its own quick
  picks and amount, and each can be removed. Each is logged as its own
  Ingredient entry and batch ingredient line, so stock and costs stay per
  ingredient. The estimated gravity counts them all when it knows each
  sugar and its amount.
- **The estimate works with maple syrup and honey measured by volume**
  (fl oz, mL, cups), weighing them at 11 and 12 lb a gallon. It used to
  show nothing for maple syrup, which is measured in fl oz or mL. Sugars
  by the cup still show no estimate, as a cup's weight depends on how it's
  packed. Costs and stock still never mix weight and volume.

### Racking: moving on a stage, and keeping the volume

- **A Racked entry can move the batch on a stage.** From Primary it offers
  *Stay in Primary*, *Secondary* or *Aging*; from Secondary, *Stay in
  Secondary* or *Aging*. It stays where it is unless you pick one. Aging
  asks for the final gravity first when fermentation isn't done, as the
  stage buttons do. Racked into several vessels, the move comes before the
  offer of sub-batches, so they start in the new stage.
- **Racking with some loss asks about the volume** instead of lowering it.
  When the amounts in several vessels add up to less (or more) than the
  batch, *Batch volume* offers *Keep 2 gal* (picked) or *Use 1.8 gal*. Split
  into sub-batches, each gets its share of the volume you pick.

### The OG to aim for, from a target ABV

- **Calculators > ABV** has a second mode, **From a target**: type the ABV
  you want and, for a sweeter mead, the gravity you expect it to finish at
  (empty means dry, 1.000). It shows the OG to aim for, that OG in Brix and
  how sweet it finishes: 14% dry is 1.107, 14% finishing at 1.015 is 1.122.
  **How much honey for 1.107** opens the honey calculator on a new must of
  that gravity. Opened from a batch aiming for an ABV with no OG yet, it
  starts on the target with the batch's ABV filled in.
- **A target ABV with no OG yet suggests one.** In the batch form the
  target says "Start around 1.107 to reach 14% if it finishes dry (1.000)",
  with the OG for semi-sweet and sweet finishes too, and the empty OG field
  shows 1.107 with "Aim for about 1.107 for 14%." The recipe form does the
  same for Target OG. Nothing is filled in: the OG is still a reading.

### Fixed

- **Editing a Sugar added entry** now shows *What you added*, filled in with
  the sweeteners it was logged with, as when the entry was added. Change
  one and its Ingredient entry and batch ingredient line update with it;
  add one, including to an entry saved with only a gravity; remove or clear
  one and it comes off the timeline and the batch's ingredients, back into
  stock.
- **Saving a new ingredient from Sugar added or Stabilized** works: *Save
  "…" as a new ingredient* opened the New ingredient form, but its Save did
  nothing, so the ingredient wasn't added to your ingredients. It now saves
  it and picks it for the entry.
- **Done on "Backsweeten or bottle"**, the reminder suggested after
  stabilizing, asks which you're doing: *Backsweeten* opens Sugar added,
  *Bottle* opens bottling. It used to open bottling every time. Logging a
  backsweetening now ticks it off too, as bottling does.
- **Splitting a batch moves its reminders** to the new batches, a copy for
  each, so each vessel's reminder closes when you do that vessel. They used
  to stay on the split batch, where nothing could tick them off. Undo split
  brings them back, once each. Done on a reminder already left on a split
  batch just ticks it off.
- **The gravity estimate on Sugar added for a sub-batch** starts from the
  last reading before the split, as the batch page does. It started from the
  OG the sub-batch carried over, so backsweetening a gallon at 1.000 with
  9 oz of honey estimated about 1.067 instead of about 1.019. The ABV so far
  shown with a final reading, and whether there's a final reading yet when
  moving to Aging or Bottled, count the readings from before the split too.
- **Logging an ingredient on an Aging or Bottled batch** with *Add to batch
  ingredients* ticked now puts it in that stage: oak cubes added in Aging go
  in Aging ingredients, priming sugar after bottling in Bottling. It used to
  pick Primary for anything outside Secondary. The stage still comes from
  the entry's date, so a backdated entry goes where the batch was then. On a
  batch with no stage changes on its timeline, such as one entered after the
  fact, only an entry dated today follows its stage; backdated ones still
  start in Primary. Sugar and stabilizer lines added from Sugar added and
  Stabilized follow the same rule. The batch form's ingredient sheet,
  including for planned batches, is unchanged.

### For contributors

- **CONTRIBUTING.md**: setting up, the checks to run before a pull
  request, the tools in `scripts/`, and what to do when Playwright can't
  download its browser.
- **`npm run build:preview`** builds the whole app as one HTML file for
  hosted previews (`scripts/build-preview.mjs`): demo mode, no service
  worker, fonts from Google Fonts instead of bundled. It uses Vite, so it
  needs nothing beyond the usual dev dependencies. The new `preview`
  browser check covers it.
- **`npm run build:checks`** builds the app the way the browser checks
  expect (Amazon links on any host, from `.env.checks`), so the `amazon`
  check passes locally as it does in CI.

**Updating from v0.3.17:** nothing to do. Your brew log, ingredients and
stock carry over as they are. If you split a batch that had reminders,
they stayed on the split batch: Done there now just ticks them off, and
new splits give each sub-batch its own copy.

## v0.3.17 – 2026-12-16

### Stabilizing, backsweetening and step feeding

- **Stabilized, with chemicals, lists the stabilizers** as ingredients:
  picked from your library with any amount and unit. They come from
  stock and count in the batch's costs, like any ingredient. Each starts
  at the usual dose for the batch's volume (1 Campden tablet a gallon,
  about 0.3 g of K-meta a gallon, ½ tsp sorbate a gallon), shown under
  it, and can be changed, removed or added to.
- **All at once, or in two steps.** Two steps logs the sulfite now (Campden
  tablets or K-meta) and plans the sorbate for later, 24 hours by default,
  with a reminder: **Add the potassium sorbate**. Stabilizing again then
  offers the **Second step**, filled in with the planned amount, which can
  still change. The batch counts as stabilized once the second step is in,
  and the reminder is ticked off whenever it's logged.
- **Backsweetened and Step feeding take the honey or sugar** as an
  optional ingredient with its amount, which comes from stock and counts
  in costs. From the amount and the batch's volume, the gravity after is
  estimated ("About 1.012 from 8 oz in 1 gal") until it's measured.
- Stabilizing in Primary offers Move to Secondary too, beside Move to Aging
  and Keep it in Primary, for a batch that still needs to clear or take more
  additions.
- Removing a Stabilized or Sugar added entry offers to remove its
  ingredients too (ticked), off the batch's ingredients as well, so they're
  back in stock. Removing a first step removes its reminder for the second.

### Quick picks for stabilizers and sugars

- Tapping a stabilizer shows just **Campden tablets, Potassium
  metabisulfite and Potassium sorbate**, with how much of each you have,
  and **Other ingredient…** for the full list. In the first of two steps
  the sorbate is greyed as "usually step 2"; in the second it comes
  first. Picking one sets its usual dose for the batch and its unit.
- **Potassium metabisulfite is measured in grams**: about 0.3 g a
  gallon (1.7 g for 5 gallons), where a gallon's 0.05 tsp was too little
  to measure. A K-meta whose stock you keep in teaspoons still starts in
  teaspoons, so the stock adds up. New libraries start it in grams.
- A stabilizer you didn't have in your ingredients is added to them, as
  an additive, the first time it's logged, so stock and costs follow it.
- **Backsweetened and Step feeding** list the honey or sugar the batch
  was made with first, then the honeys and sugars you have in stock,
  then **Other ingredient…**.
- Without ingredient stock (Simple mode, or stock switched off), the
  lists leave out amounts, and in place of what's in stock show the
  honeys and sugars you used most recently, with the batch each went in.

### Doses in mg/L, and Nagardo

- **Any ingredient can be dosed in mg/L** on a batch or recipe: pick
  **mg/L** as the unit, enter the dose, and the **Total (g)** for the
  volume is worked out. Type a total instead and the dose follows. The
  total is what comes out of stock and counts in costs; the timeline and
  ingredient list say both, such as "20 mg/L (0.076 g)".
- Without a volume, the total waits: it's filled in on the line and its
  timeline entry once the batch has a volume.
- **Stabilized with Nagardo** adds Nagardo as an ingredient, starting at
  20 mg/L, logged like the chemical stabilizers.
- Splitting a batch keeps a dose as it is and shares out its total.

### Scaling ingredients to the volume

- **Changing a batch's volume offers to scale its ingredients**: from
  the recipe's size when starting a batch from a recipe ("The recipe is
  for 1 gal. Scale its ingredients to 3 gal?"), or from the batch's own
  when editing it. **Scale** or **Keep as is**, and **Undo** after.
- Weights and volumes scale in proportion, counted ones (tablets) round
  up to whole ones, doses in mg/L stay with their totals worked out
  again, and **yeast stays as it is**. Ingredients you added yourself
  scale too; ones already added to the timeline stay as they went in.
- Scaling again starts from the exact amounts, so going from 1 to 3 to
  2 gallons gives the same as going straight to 2. A note on an amount
  ("1 gal, topped up") stays with it.

### Equipment and prices

- **Equipment** now sits right under Ingredients in More.
- Each list on the Equipment screen has its own add button at the
  bottom: **Add vessel**, **Add bottles or supplies** and **Add gear**,
  in place of the row of three at the top.
- **Prices for several are the total by default**, as on a receipt,
  when adding gear or vessels, buying bottles and closures, and ticking
  off the shopping list. Pick **Each** for a price per item.
- Switching between Each and Total no longer changes a price you typed:
  it says what you meant. A price filled in from what was saved is still
  carried across, so it keeps meaning the same. Saved gear opens with
  its price each, as it's saved.
- **Adding bottles or supplies takes a price.** Once you say how many
  you have, a price appears (the total by default). With a price they're
  recorded as bought, so their costs count; without one, it's a count.

### Batches

- **Target reached** no longer asks "Time to stabilize?", and it has an
  **×** to dismiss it for the batch. It comes back if the target changes.

### Fixes

- Every form field now has a name, so browsers no longer warn "A form
  field element should have an id or name attribute" in their developer
  tools. A field takes its name from its label.

**Updating from v0.3.16:** nothing to do. Your brew log, ingredients and
stock carry over as they are. If your Potassium metabisulfite is set to
teaspoons in Ingredients, stabilizing still starts it in grams, unless
you keep its stock in teaspoons; edit it in Ingredients to make grams
its unit everywhere.

## v0.3.16 – 2026-12-10

### brewhive.app

- **brewhive.app has a home page.** The landing page shows what BrewHive
  does: a visual brew log, with the app's own vessels bubbling on a
  shelf, the features, screenshots and pricing. It has privacy and terms
  pages, a light and dark theme with a switch at the top, ways to tip,
  and a **Notify me** button for one email when BrewHive Cloud launches.
- **The app moved to brewhive.app/app/.** Your brew log comes with it:
  it's the same site, so nothing needs moving. Old links and bookmarks,
  and the app installed on your home screen, still open the app, offline
  too.
- BrewHive's tagline is now *From first pitch to final pour*.
- **A new icon:** a carboy of mead filled to the shoulder, with a honeycomb
  in it. A simpler version with heavier lines is used in browser tabs, and
  the home-screen icons are sized for each phone's own shape.

### More

- **About BrewHive** at the bottom of More opens the BrewHive website,
  with what's new, BrewHive Cloud and ways to support BrewHive. The
  brewhive.app link in the footer goes there too.
- Coming next now reads **Sync and encrypted backups**: with BrewHive
  Cloud, or on your own server.

**Updating from v0.3.15:** nothing to do. On Android and computers the
installed app picks up the new icon by itself, which can take a day or
so. On iPhone and iPad the home-screen icon keeps the old picture. Adding
BrewHive to the home screen again shows the new one, but it starts with
an empty brew log there: save a backup from the old one first and
restore it in the new one.

## v0.3.15 – 2026-12-09

### More

- **Backups first.** More now runs: Mode, then the screens (shopping
  list, ingredients and so on), then **Backups**, Units, Appearance and
  Photos. **Lessons** is folded at the bottom ("Lessons · 1 of 1 done"),
  and Add sample data, Clear the sample data and Erase everything sit
  together after it, away from the backups.
- Lesson 1 follows the new order down More, and ends back at Save a
  backup.

### Shopping

- **Find on Amazon.** On brewhive.app, each thing on the shopping list
  has an Amazon link that searches for it, and so does an ingredient
  that's low or out. They open in a new tab and are never printed or
  copied with the list. BrewHive doesn't track what you tap. *Shopping
  links*, under Shopping list in *More > Customize*, turns them off, and
  they go with the shopping list. As an Amazon Associate I earn from
  qualifying purchases. It costs you nothing extra.
- A copy of BrewHive hosted anywhere else has no Amazon links unless its
  owner builds it with a tag of their own (see the README).

### Fixes

- **Bottling a sub-batch gives the bottles its ABV.** Bottles from a
  batch split off another got an ABV worked out from the sub-batch's own
  entries only, missing the OG and the final reading from before the
  split: a backsweetened reading taken after it counted as the final
  gravity (11.2% bottled as 7.6%). The calculators and a sub-batch's edit
  form now count that history too. Bottles already in the cellar keep the
  ABV they were given: edit them to correct it.

**Updating from v0.3.14:** nothing to do. If you bottled a sub-batch
that was backsweetened after its split, check its bottles' ABV in the
Cellar and edit it if it's low.

## v0.3.14 – 2026-12-08

### Simple and Advanced

- **Simple or Advanced, in More.** Simple is batches, recipes, the
  cellar, photos and reminders: a brew log and nothing more. Advanced has
  everything. Switching only hides things: what you entered stays, and
  comes back as it was when you switch back. If you used BrewHive before,
  you're in Advanced, with everything as it was.
- **Customize**, under Advanced, switches features off one by one: costs
  and prices, ingredient stock, the shopping list, equipment and
  supplies, nutrient schedules, splitting batches, targets, the extra
  calculators and suggested reminders. Suggested reminders' switch moved
  here from its own section.
- **A welcome on a first visit** to an empty BrewHive asks Simple or
  Advanced, and offers to show you around. If you already have batches,
  recipes or bottles, there's no welcome: you're in Advanced.
- **Lessons.** Short guided lessons, in Get started at the top of
  Batches and under Lessons in More, taken in any order, as often as you
  like. A glowing ring shows what to tap, a tip above the tab bar says
  what it is and stays put as you scroll, and an arrow points the way when
  what to tap is above or below the screen (tap it to scroll there). A
  step you do moves on by itself; others have Next. Fold the tip down to
  one line with its arrow to see more of the screen. Lesson 1, Getting
  around: Batches, Shelf and List, Recipes, the Cellar, then More, where
  you set your units, currency and appearance, and find backups. Show me
  around, on the welcome, starts it with the sample batches.
- **Clear the sample data**, in Get started once the lessons are done
  and in More: the sample
  batches, recipes, bottles and supplies go, with anything you added to
  them. Your own batches and your ingredient library stay.
- The hosted preview now starts with the welcome instead of loading the
  sample data by itself.

### Reminders

- **The bell holds what's due.** Tapping the bell on Batches drops down
  what's due now, with Done and all, what's coming up, Add reminder and
  All reminders (the full Reminders page). The Due card at the top of
  Batches is gone, leaving more room for your batches.

**Updating from v0.3.13:** nothing to do. You won't see the welcome: with
batches already in BrewHive you're in Advanced, with everything as it was.
To try Simple, or switch features off, go to More. Lesson 1 is under
Lessons in More; more lessons are on the way.

## v0.3.13 – 2026-12-06

### Photos

- **Photos of a batch.** The camera on a batch adds photos: take one or
  choose several. The sheet shows the whole photo straight away, with the
  quality it will be kept at and its size ("Standard · 240 KB"). Crop
  cuts it down before it's saved: drag the box, its corners and edges,
  and keep it to a shape (Original, Square, 4:3, 3:4 or Free). The crop
  comes from the photo as taken, so a close crop keeps more detail.
  Compare shows it zoomed in to real size, where the qualities differ:
  Standard (1600 px), Sharp (2048 px, for small print) and Full (as
  taken), each made when you tap it, with its size, at the same spot.
  Pick one for all of them or for each. The batch shows its photos in a
  strip under its picture; tap one to see it full screen, step through
  them, add a caption or delete it.
  Photos are drawn again as they're saved, which leaves out where they
  were taken and turns a sideways photo the right way up.
- **Adding several photos** counts as it goes ("Adding 3 of 10…"). If
  the device runs out of space part-way, the photos already added stay,
  the rest stay in the sheet to try again, and a message says what to do.
- **Photos on timeline entries.** Add photo in an entry's form, such as
  the hydrometer with today's reading. The entry shows them on the
  timeline, and they're among the batch's photos, where full screen says
  which entry each is from. Delete one from the entry's form, or from
  full screen.
- **A label photo for bottles in the cellar.** Tap the bottle (or the
  camera) to take or choose one. It shows in the bottle's label on the
  shelf and the page, and in place of the icon in the list. It's also one
  of its batch's photos; Remove takes it off the label and keeps it there.
- **A cover photo for recipes.** Tap the book to pick one from the photos
  of batches made from it, or take or choose a new one. The cover shows
  in the book's label and the list. A batch photo used as a cover isn't
  copied, and deleting it from the batch keeps it as the cover.
- **Position a cover or label photo.** Position, in Cover photo or Label
  photo: drag the photo and pinch (or use the slider) to zoom, to choose
  what shows in the round label or the bottle's label, and in lists. Only
  the position is kept; the photo stays whole for full screen.
- Deleting a batch deletes its photos (a bottle's label and a recipe's
  cover stay); deleting a recipe or bottles lets go of photos taken only
  for them.
- **Take photo or Choose photos.** On an Android phone or tablet, adding
  photos asks which: Take photo opens the camera, and Choose photos the library
  (Android's photo picker doesn't offer the camera when several photos
  can be picked). An iPhone or iPad asks that itself, and a computer goes
  straight to its files.
- **New photos start at** the quality you picked last, or the one set in
  More, under Photos, which also says how much space photos use.
- **Backups with photos.** With photos, Save a backup file saves a zip:
  the same JSON backup as before, and the photos as JPEGs in a photos
  folder, which any zip tool opens. The button says how big it is and how
  many photos it holds, and past 50 MB a note says it may be slow to
  restore on a phone. Save a backup without photos saves the JSON alone,
  small and quick. Restore takes both zips and JSON backups, old ones
  included; photos come back exactly as they were.

**Updating from v0.3.12:** nothing to do. BrewHive makes room for photos
the first time it opens; your data stays as it is. Once you have photos,
Save a backup file saves a zip, which v0.3.12 and earlier can't restore:
to restore on a device still running an older version, update it first,
or use Save a backup without photos, which any version reads. BrewHive
asks the browser to keep its data, photos included, but a backup now and
then is still the safe way to keep them.

## v0.3.12 – 2026-12-02

### Batch page

- **Cards that fold.** Tap Nutrient schedule, Details, Ingredients or Notes
  on a batch to fold it to its title and a short summary (the next dose,
  the volume and start, how many ingredients, the first line of notes),
  and tap again to open it. A folded card stays folded on every batch
  until you open it; Nutrient schedule still says when a dose is due.

### Reminders

- **Reminders for a batch.** Add reminder on a batch: a reading, racking,
  stabilizing, bottling, a tasting or anything else, tomorrow, in 3 days,
  a week, two weeks, a month or when you pick, once, weekly or monthly,
  with a note. The batch shows them in a Reminders card.
- **A bell on Batches** opens Reminders, with how many are due.
- **Due, one line at the top of Batches**, only when something is due
  now: "2 due: Dose 2 for Orange Blossom Traditional, +1 more". Tap it for
  the list, with Done, what's coming up this week, and Add reminder; it's
  folded again each time Batches opens. The batch list shows Due (or 2
  due) on a batch with something due, and Nutrients due when that's all
  it is.
- **Done opens what it's for.** A reading opens the reading form, a
  tasting a tasting, Stabilize its entry, Bottle the bottling sheet, and
  Rack moves a batch in Primary to Secondary (or logs a racking later
  on). Saving it ticks the reminder off; logging the same thing the usual
  way does too. A monthly or weekly one moves on to its next time.
- **Mark done, Snooze (1 or 3 days), Edit and Delete** from a reminder's
  menu. Snooze is there for what's due today or tomorrow, and always
  moves a reminder later. Bottling or archiving a batch closes its open reminders.
- **Reminders of your own**, for no batch, such as Order more Fermaid O.
  More has a Reminders page with everything due and later.
- **Suggested reminders.** After you log something on a batch, a prompt
  above the tab bar suggests what usually comes next, to Add, Change or
  Skip: another reading in 3 days while it's still dropping, racking in a
  week once two readings match, checking it 4 weeks after racking, tasting
  what went in for flavor (oak in 2 weeks), backsweetening or bottling 2
  days after stabilizing, checking for refermentation after
  backsweetening, a monthly tasting once it's aging, and a bottle's fizz
  or a first taste after bottling. Never when that batch already has a
  reminder of the kind. Turn them off in More, under Reminders.
- **Remind me…** on any timeline entry starts a reminder from it.
- Reminders are in backups.

### Sample data

- **The sample has reminders.** Winter Spice has a monthly tasting that's
  due, so Due and the bell show when the sample loads; Orchard Cyser has
  Rack off the lees in six days; and Order more Fermaid O is one with no
  batch, due tomorrow.

**Updating from v0.3.11:** nothing to do. BrewHive makes room for
reminders the first time it opens; your data stays as it is. Suggested
reminders are on; turn them off in More, under Reminders. Folded cards
are remembered on this device only. The sample reminders appear only when
sample data is loaded.

## v0.3.11 – 2026-12-02

### Calculators

- **A Calculators page**, under More and on every batch. Each calculator
  is a tile with what it does; tap its title to open it, and again to
  close it (what you typed stays):
  - **ABV**: ABV, attenuation and the OG in Brix from any two gravities.
  - **Hydrometer temperature**: corrects a reading taken warm or cold to
    your hydrometer's calibration temperature, 60 °F or 68 °F.
  - **Refractometer**: Brix to gravity, and once fermentation has started,
    corrected for alcohol from the Brix you started at, with a
    correction factor.
  - **Honey and sugar**: how much honey or sugar for a new must of a
    volume and gravity (and about how much water), how much more to raise
    a must to a gravity, or how much water to lower it, and the gravity a
    given amount makes. Honey counts as 35 points per pound in a gallon,
    cane sugar 46, corn sugar 42 and maple syrup 30; your honeys and
    sugars from Ingredients are listed by name.
  - **Nutrients (TOSNA)**: Fermaid-O for the batch's volume and OG and the
    yeast's nitrogen need, in four equal doses at 24, 48 and 72 hours after
    pitching and at the 1/3 sugar break or day 7, with the YAN it aims for
    and Go-Ferm to rehydrate the yeast.
  - **Backsweetening**: honey or sugar to take a finished batch to Dry,
    Semi-sweet, Sweet or Dessert (or any gravity), with the volume after,
    and a reminder to stabilize first if the batch isn't.
  - **Priming sugar**: honey, corn sugar or table sugar to carbonate in
    the bottle, petillant or sparkling, from the volume and the warmest
    the batch has been since fermenting, with the amount for a 750 mL
    bottle.
  - **Fortification**: how much spirit (brandy at 40% to start) takes a
    batch to a stronger ABV, with the volume and ABV after.
- **Tap a result to change its unit.** In Honey and sugar, Backsweetening,
  Priming sugar and Fortification, amounts cycle through the units you
  might measure in: pounds, pounds and ounces, ounces, grams and
  kilograms, then cups or spoons for honey and sugars (as suits the
  amount); gallons, quarts and liters; fluid ounces, cups, milliliters
  and liters for a spirit. The unit you pick is remembered.
- **From a batch**, its OG and latest gravity are filled in, and a corrected
  reading can be added to its timeline as a gravity reading, noting how it
  was corrected. Honey or sugar it works out can be added to its
  ingredients, at the stage it's in.
- **Nutrient schedules on batches.** Add the TOSNA schedule to a batch and
  each dose goes in its ingredients, with Go-Ferm if you like. A Nutrient
  schedule card shows when each dose is due, counting from when you
  pitched; the last comes due when a gravity reading reaches the 1/3 sugar
  break, or on day 7. Log it puts a dose on the timeline as of now. The
  batch list shows **Nutrients due** on a batch with a dose due. Go-Ferm
  goes in the schedule too, due when the yeast is pitched.
- **A planned batch starts when it moves on.** Moving it to Primary (or
  any later stage) with the stage buttons, Move to Primary by the
  ingredients, or a stage entry on the timeline sets its start date to
  that day, and its OG entry moves with it. A nutrient schedule counts
  from then, and changing a batch's start date moves its schedule by as
  many days. Moving it back to Planned, with the Planned button or by removing
  the entry that started it, puts back the start date and pitch time it
  had planned.
- **Fortifying a batch** adds the spirit to its ingredients and can log the
  ABV after as an Estimated ABV entry, since its readings can't count the
  spirit.
- **Priming sugar while bottling.** Natural carbonation suggests how much
  honey, corn sugar or table sugar for the volume bottled, how fizzy, and
  the warmest the batch has been since fermenting, with Use to put it in
  the amount.
- **Yeasts have a nitrogen need**, low, medium or high, on their ingredient
  page; it sets how much Fermaid-O a schedule uses. Lalvin D47 and QA23
  start at low, from Lallemand's data; the rest at medium.

### Sample data

- **The sample shows nutrient schedules.** A new Orange Blossom Traditional
  is two days into a TOSNA schedule with D47, a low-nitrogen yeast: Go-Ferm
  and the first dose are in and the second is due, so the batch list shows
  Nutrients due. Strawberry Sunrise, still planned, has its schedule
  waiting for its start date. Go-Ferm gets a sample price.

### Fixes

- **Bottles that need no closure take none.** Picking bottles marked No
  closure needed (swing tops) while bottling or planning hid nothing and
  kept the corks picked. Now Closed with is hidden for them and no closure
  is used, while extras like capsules can still go on. Switching back to
  bottles that need one picks your usual closure again. A new extra starts
  at capsules.

**Updating from v0.3.10:** nothing to do. Yeasts you already have start at
a medium nitrogen need; Lalvin D47 and QA23 are low, so set those two on
their ingredient pages if you use them. The new sample batches appear only
when sample data is loaded.

## v0.3.10 – 2026-11-30

### Bottling

- **Removing a bottling asks about its bottles.** Remove a Bottled entry
  from the timeline and it offers to remove its bottles from the cellar
  too (ticked), which puts back the bottles, corks and capsules they took.
  Untick it to keep them in the cellar.
- **Bottle sizes and your bottles follow each other.** Picking bottles
  under From your bottles, on an active or an archived batch, fills in
  their size and unit, and Bottles filled fills in with what the batch's
  volume fills (you can always change it). Change the size or unit
  yourself and it picks your bottles of that size, or None if you have
  none, and asks whether to track them. Ticked, they're added to your
  bottles and supplies, so the empties can come back after a pour.
- **Plan bottling works like bottling.** Its sizes are the same as Bottle
  this batch, custom sizes included: From your bottles first, then Bottles
  filled, Size and Unit, with the same total. A size you have none of can
  be tracked, and goes on the shopping list as new bottles.
- **Auto-calculate bottles.** With it ticked, the count you enter stays and
  the other sizes' counts fill the batch as closely as they can without
  going over, changing as little as they can. Add 2 × 375 mL to a 1 gal
  batch of 750s and they go from 5 to 4. Another size starts at 0. A
  count that's more than the batch holds is an error until you untick
  Auto-calculate. When another size would get clearly closer, a tip says
  so, with a button to use it.
- **None can be picked straight away.** From your bottles let you pick
  None only after picking something else first.
- **Every bottle unit in Equipment.** Adding bottles offers the same units
  as bottling: mL, fluid ounce, cup, pint, quart and liter.

### Fixes

- **Back goes where you came from**, everywhere: from a batch opened on a
  bottle back to the bottle, from a batch's recipe or vessel back to the
  batch, and so on, the way your phone's back gesture already did. Saving
  an edit goes back to the page it was opened from, so Back afterwards
  doesn't land on the same page or the form again. A page opened first,
  from a bookmark or a link, goes back to its usual place.
- Edit bottling waits until it's filled in before showing its fields, so a
  count typed straight away isn't overwritten.

**Updating from v0.3.9:** nothing to do. Bottlings you've already logged
open with Auto-calculate bottles unticked, so their counts stay as they
are.

## v0.3.9 – 2026-11-29

### Bottles and supplies

- **Empty bottles, corks, caps and capsules** in Equipment, under Bottles
  and supplies. Bottles have a size (and can need no closure, like flip-tops);
  closures have a kind. **Add common bottles and supplies** adds 750 and
  375 ml wine bottles, 12 and 16 oz flip-tops, #8 and #9 corks, crown caps
  and shrink capsules.
- **Each one's page** shows how many you have, the average price and the
  last price paid, a low warning, and its history. **+ Add** them bought
  (the average updates) or free or saved (they join at the average);
  **− Remove** broken, given away or other; **Count** what you have.
  Tap an entry to change or remove it.
- **Bottling takes them.** Each size you bottle picks **From your
  bottles** and **Closed with**, starting at the matching bottles and the
  cork you used last, plus any number of extras (such as capsules; never
  what it's closed with). Short of any shows how many, counting what the
  sizes above take, without stopping you.
- **Packaging in costs.** What bottles and closures cost when bottled (at
  their average, kept with the bottles) shows on the batch as Packaging, a
  bottle, with each part, and goes into the cost per bottle.
- **Keep the empties.** A pour of bottles that were bottled from yours
  offers **Keep the empty bottle**: ticked for Drank, unticked for Gifted and
  Competition. Kept bottles go back with your empties.
- **Shopping list.** Bottles and supplies that are low or out show on it by
  themselves, and buying them adds them back. **Plan bottling**, on a batch
  at any stage before it's bottled, works out what it would take in one or
  more sizes against what you have, with the same volume guide as bottling
  ("Total: 3.75 L of 3.79 L"), and adds what's short to the list.
- A planned batch no longer offers **Bottle this batch**.
- **Log bottling** on an archived batch that has no bottling on its
  timeline: the same sheet, on the day it was bottled. The batch stays
  archived (and comes back out as bottled), bottles can go into the cellar
  or not, and nothing comes out of your bottles unless you pick them.
- **Edit a bottling** by tapping its Bottled entry: it opens filled in with
  the sizes, counts, date, storage, and the bottles and closures it took, not
  today's defaults. Changes go to its bottles in the cellar (bottles already
  poured stay poured), what it took from your bottles and closures, and the
  entry.

### Fixes

- Back from the shopping list goes to the batch or ingredient you opened it
  from, not to More, and Back from an ingredient or bottle opened from the
  list goes to the list.
- Adding a Stage change entry to an archived batch (filling in its history)
  no longer brings it out of the archive, and the entry is titled with the
  stage it moved from ("Moved to Aging"), not "Unarchived".
- Sample data adds bottles and supplies when you have none. Backups include
  their history.

**Updating from v0.3.8:** nothing to do. Bottles and supplies stay out of
the way until you add some in Equipment. Bottlings you've already made can
be opened and edited from their Bottled entry.

## v0.3.8 – 2026-11-29

### Shopping list

- **A shopping list** in More. It fills itself from your stock: what planned
  and active batches are short of (added up across batches, with how much
  and for which), then what's low or out. Add your own items as an
  **Ingredient** (the same picker as a batch's, with its category chips),
  **Gear** (a vessel by its type, capacity and name, offering the names you
  already use for that type and size to add more under; or other gear,
  picked from yours or typed, with how many) or
  **Other**, each with a note.
- **Buying from it.** Ticking off one it added opens **Bought …?**, starting
  at what's short or what you last bought, and adds the purchase to your
  stock, so it comes off the list. **Tick off without adding** skips the
  purchase. Your own ingredients ask the same when ticked. Gear asks how
  many and the price (each or the total, for several) and, with **Add it to your equipment** (ticked to start), adds them:
  more of gear you have adds to its count, vessels are each added as their
  own with that type and capacity, numbered on from that name ("5 gal carboy
  2", or just the name for one new one), and new gear is added as new. Other
  just ticks off. **Clear ticked items** removes ticked items.
- **Hide** one it added until it changes (a batch needs more, or low turns
  to out). Hidden items can be shown and unhidden.
- **Badges** beside Shopping list in More: red for what batches need or
  what's out, and a smaller yellow one behind it for what's low.
- **Copy list** puts it on the clipboard as text, and **Print** gives a
  clean page with boxes to tick in pen and blank lines for extras (or Save
  as PDF).
- **Links to it** from a batch that's short ("2 ingredients short"), and on
  an ingredient's page ("On your shopping list", or **+ Add to shopping
  list**).
- Sample data adds Campden tablets as an ingredient of your own. Backups
  include the list.
- More's Coming next lists photos in place of equipment and inventory,
  which are here.

**Updating from v0.3.7:** nothing to do. The shopping list starts empty
apart from what your tracked ingredients need. Ingredients you don't track
never show up on it by themselves.

## v0.3.7 – 2026-11-28

### Ingredient stock

- **Track how much you have.** On an ingredient's page, **+ Add purchase**
  or **Count stock** starts tracking it. Purchases add to what's on hand,
  a count sets it, and logging the ingredient on a batch's timeline takes
  off what the batch used. Uses from before tracking started don't count.
- **Average price.** What you paid is averaged over what's on hand, so a
  second bag bought at a new price blends with the first. Each use is costed
  at the average as of its date, and batch costs use it. The sheet shows the
  new amount and average before you save.
- **One price.** Once an ingredient is bought with a price, its stock is
  its price: its page shows the average in place of the Cost fields (an
  older Cost is kept underneath, for if the purchases are removed). Adding
  it to a batch offers **Use the price from your stock**, with what it
  comes to; untick it to type what you paid for that batch, which is then
  what the batch costs. With your own price, **Take it out of your stock**
  can be unticked for something bought just for that batch: logging it then
  leaves your stock alone.
- **Short of stock.** Adding or logging more than is on hand shows how
  much you're short. It's a heads-up, not a stop: stock stays at 0 until
  you add a purchase.
- **Costs on the timeline.** An ingredient entry, and logging one of a
  batch's ingredients, say about what it costs, at the stock average when
  it has one.
- **Low and out.** Set **Warn me under** an amount to see Low; nothing left
  shows Out.
- **History.** Purchases, counts and the batches that used it, newest first,
  each with what was left. Tap a purchase or count to change or remove it.
- **The list.** Once any ingredient is tracked, Ingredients shows how much
  is on hand, with Low and Out, and filters by In stock, Low and Out.
  Untracked ones say Not tracked.
- **Batches.** Ingredients not logged yet show Have, Short (and by how much)
  or Out, for tracked ingredients.
- **From a batch.** Picking an ingredient in a batch, recipe or timeline
  entry shows how much is on hand and an **Edit** button that opens its
  page on top: add a purchase, count stock, or change its price and details
  without leaving what you were filling in. A rename follows, and so does a
  new default unit until an amount is typed.
- Sample data tracks Clover honey, Fermaid O, Lalvin 71B and Oak cubes.
- Backups include stock.

### Ingredients

- **Remove unused ingredients.** A button beside Restore starter ingredients
  clears the starter ingredients you've never used or changed: not in a
  recipe, batch or timeline entry, and with no price, stock, note or other
  edit. Ingredients you added yourself always stay. It says how many first,
  and Restore starter ingredients brings them back.

### Fixes

- With one sheet open over another, Escape closes only the top one, and the
  page behind stays put until the last one closes.

**Updating from v0.3.6:** nothing to do. Stock stays out of sight until you
add a purchase or a count to an ingredient, and your prices and batch costs
stay as they were until then. Once an ingredient is bought with a price, the
average of its purchases becomes its price.

## v0.3.6 – 2026-11-28

### Icons

- **Icon colors.** Some icons come in colors: apples (green, red, yellow,
  pink), grapes, cherries (red, dark, Rainier), pears, plums, raspberries
  (red, golden, black), kiwis (green, yellow, red), chocolate (dark, milk,
  white, green), chilies (red, green, yellow, orange, black) and roses.
  Traditional comes in pale, gold, amber and bochet, and its color also sets
  the mead's color; a bochet suggests the Bochet style. Each icon has its own color, so a cider can
  show a red, a green and a yellow apple.
- **Up to five icons.** A batch, recipe or bottle can show five icons. With
  four or five, the main stays in the middle at its size and the others go
  to the corners: 2nd upper left, 3rd upper right, 4th lower left, 5th lower
  right. One to three look as before.
- **A simpler icon picker.** The picked icons are chips at the top. Tapping
  an icon or a color changes the selected one, "+ Add 2nd icon" adds
  another, and × removes one. Tapping icons no longer adds or removes them.
- **Pomegranate** is cut open to show its seeds, crown on top, the
  **lime**'s leaf grows from its stem, and the **guava** has a gently
  raised top.

**Updating from v0.3.5:** nothing to do. Your icons keep their look. An
icon that now comes in colors shows its color's name in the picker, so an
apple is a "Green apple".

## v0.3.5 – 2026-11-28

### Batches

- **Yeast pitched moves a plan to Primary.** Logging a yeast on a Planned
  batch, dated today or earlier, asks whether to move it to Primary. The
  stage change is dated when the yeast went in, and the batch's start date
  becomes that day. A pitch dated in the future doesn't ask, since the batch
  is still a plan, and changing its date to today or earlier later does.
- **Log Primary ingredients while Planned.** A planned batch's Primary
  ingredients have Add buttons, so the honey, water and nutrients can go on
  the timeline before the yeast is pitched.
- **Planned start.** A planned batch's Details say "Planned start" rather
  than "Started".
- **Long ingredient amounts** such as "15 lb, frozen, then thawed" wrap
  instead of running into the name, and the Ingredients card's Edit and
  Hide Add sit side by side.

### Icons

- **Five new flavor icons:** guava, lime, kiwi, apricot, and a spice mix of
  star anise, clove and allspice.
- **A to Z.** The icon picker lists Traditional first, then every other
  flavor alphabetically.

### Sample data

- **Every vessel type.** Winter Spice ages in an oak barrel, a new Lemon
  Hydromel is kegged and force carbonated (petillant), and Strawberry
  Sunrise is planned as a 5 gallon batch in a conical fermenter, with its
  yeast ready to pitch.
- **Gear with icons**, and a set of six airlocks to show counts and prices.
- **An archived batch and a split.** Bramble Melomel #1 is archived (a book
  on the shelf), linked to its bottles in the cellar. A new 6 gallon
  Heirloom Cider, the first cider in the samples, fermented in the conical
  and was split after primary: 5 gallons stay plain in the carboy, and a
  gallon goes on oak to try it, each a sub-batch with its own timeline.
- **A competition pour:** two bottles of Bramble Melomel #1 went to the
  county fair.
- **Up to date entries.** Yeast and nutrients are Ingredient entries, the
  way they're logged now, and every batch logs what went in. There's also a
  pH reading, a note, and a backsweetening after stabilizing.

**Updating from v0.3.4:** nothing to do. Sample data you added before keeps
its old contents; to see the new set, erase all data in More and add it
again (only if the sample is all you have there).

## v0.3.4 – 2026-11-27

### Carbonation

- **Carbonated entry.** A new timeline entry for when a batch is carbonated:
  Natural (primed with sugar, in bottles or a keg) or Forced (CO₂ in a keg),
  and how fizzy, Petillant or Sparkling. Natural can note what it was primed
  with and how much; Forced can note the pressure. It's dated on its own, so
  a batch can be racked, aged and carbonated later.
- **Carbonation when bottling.** Bottling asks whether the bottles are
  still, naturally carbonated in the bottle, or filled from a force
  carbonated keg, and adds the Carbonated entry for you. A batch that's
  already carbonated keeps its carbonation.
- **Bubbles.** A carbonated batch and its bottles show fine streams of
  bubbles rising, gentler and slower when petillant, and the batch's vessel
  loses its airlock (it's sealed).
  Its Details say how it was carbonated, and the cellar shows Still,
  Petillant or Sparkling, which you can change when editing bottles.
  Removing the Carbonated entry makes the batch still again.

### Timeline

- **Sugar added.** Step feeding and backsweetening are one entry now,
  Sugar added. Tick "This will ferment (step feed)" for a step feeding, or
  leave it unticked to backsweeten. It starts ticked while the batch is
  fermenting and unticked from Aging on. The timeline still says Step
  feeding or Backsweetened, and your older entries are unchanged. Sugar
  that ferments, added after fermentation finished, offers to move the
  batch back to Secondary, whichever way it was logged.
- **Safer examples.** Pasteurization's examples are now 140 °F (60 °C) for
  22 minutes.

**Updating from v0.3.3:** nothing to do. Your step feedings and
backsweetenings stay as they are. Bottles already in your cellar are
still; edit them to mark them petillant or sparkling.

## v0.3.3 – 2026-11-26

### Equipment

- **A picture for each vessel.** A batch is drawn in the vessel it's in, on
  the shelf and on its page: a carboy, a bucket with its lid, a jar, a keg,
  an oak barrel, or a conical fermenter on legs. Each is see-through, shows
  the batch inside, and wears an airlock. Other vessels stay a carboy.
- **Vessel icons.** Each vessel type has its own icon on the Equipment
  screen.
- **Gear icon picker.** Gear has an Icon field with 21 to choose from:
  hydrometer, refractometer, thermometer, pH meter, scale, wine thief,
  siphon, tubing, airlock, funnel, and more. It picks one from the name as
  you type (Auto-siphon gets the siphon) until you choose your own.

**Updating from v0.3.2:** nothing to do. Your gear gets an icon when you
next edit it; until then it keeps the plain flask.

## v0.3.2 – 2026-11-26

### Equipment

- **Alike vessels on one line.** Vessels of the same type and size are
  grouped, such as "1 gal carboy · 8 vessels · 4 of 8 free". Tap the line to
  see each one and the batch in it. A vessel with no twin stays on its own
  line.
- **What it cost.** The Equipment screen totals what your vessels and other
  gear cost, and both together, and says how many have no price.
- **Add several alike at once.** Add vessel has a **How many** box: eight
  1 gal carboys in one go, each its own vessel, numbered "1 gal carboy 1" to
  "8" (or after your own name). Adding more later carries on the numbers.
- **Gear you have several of.** Add gear has a **How many** box too, but
  gear stays one line with its count, such as "Airlock × 10", priced each.
  The totals count every one, and editing changes the count.
- **Price each or in total.** When there's more than one, an **Each /
  Total** switch sits beside the price. Bought eight carboys for $119.92?
  Pick Total and type that: it works out $14.99 each for you. Switching
  carries the number across.
- **Sort your vessels** by Type (carboys, buckets, jars…, smallest first),
  Size (smallest first, whatever the type), Name, or Free first (the lines
  with the most free vessels at the top). Your choice is remembered.
- **Jug is now Jar.** Vessels saved as jugs become jars. Names you typed stay
  as they are.

**Updating from v0.3.1:** nothing to do. Vessels you saved as jugs are now
jars; their names stay as you typed them.

## v0.3.1 – 2026-11-26

### Equipment

- **A batch in several vessels.** Racking can go into more than one vessel:
  pick the first, then **Add another vessel**. Each gets an amount, filled
  in the order you picked them (2 gal into two 1 gal jugs is 1 + 1), and you
  can change the amounts. If they add up to less than the batch, say lees
  left behind, the batch's volume becomes what went in. The batch page lists
  each vessel with its own headspace, and the timeline says "Racked into Jug
  B and Jug C". Removing that entry puts the batch, and its volume, back.

### Splitting batches

- **Split a batch into sub-batches.** After racking into several vessels,
  BrewHive asks whether to make sub-batches. Keep it one batch, or split it so
  each vessel becomes a batch of its own, named "Bramble Melomel #2 A", "… B"
  (rename them as you like).
- **Each sub-batch keeps the history.** Its timeline starts with the batch's
  entries up to the split (tap one to open the batch it belongs to), so its
  OG, readings and ABV carry on. From there it has its own readings, stages,
  tastings and rating. Ingredients, and so costs, are divided by volume.
- **The batch is marked Split.** It shows which sub-batches it became, leaves
  the Active list (find it under All), and keeps its history.
- **Undo split** is offered until something is logged on a sub-batch: they
  go, and the batch carries on in their vessels.
- Racking into several vessels now says when one would get nothing ("Nothing
  goes in 5 gal carboy"), as filling in order can leave the last empty.

**Updating from v0.3.0:** nothing to do. Batches keep the vessel you gave
them, and you can add more when you next rack.

## v0.3.0 – 2026-11-26

### Equipment

- **An Equipment screen** under More, with two lists. **Vessels**:
  carboys, buckets, jugs, kegs, barrels and tanks, each with a capacity,
  what it cost and notes. Leave a vessel unnamed and it's called by its size
  and type, such as "5 gal carboy". **Other gear**: hydrometers, siphons, pH
  meters, whatever you'd like a list of, with notes and prices.
- **See what's in each vessel.** The list shows which batch each vessel
  holds, or that it's free, and how many are free. A batch leaves its vessel
  when it's bottled or archived.
- **Batches have a vessel.** Pick one when you start a batch, or change it
  on the batch's form. Picking one that's too small, or that already holds
  another batch, warns you. The batch page shows the vessel and the headspace
  left in it, such as "0.5 gal headspace (10%)".
- **Racking moves the batch.** Moving a batch to Secondary asks which vessel
  it was racked into, and a Racked entry from Add entry asks the same. The
  timeline says where it went ("Racked into Jug B"), the old vessel is free
  again, and removing the entry puts the batch back where it was.
- Without vessels, nothing changes: the vessel fields and questions only
  appear once you've added one. Backups include your equipment.

**Updating from v0.2.9:** nothing to do. Add your vessels under More →
Equipment, then pick one on each batch that's still fermenting or aging.

## v0.2.9 – 2026-11-26

### Ratings

- **No more accidental ratings.** On batch, recipe and bottle pages the
  rating is shown, not edited in place: a finger landing on the old slider
  while scrolling changed it. Tap **Rate** (or **Change**) to open a sheet
  with the slider, and nothing is saved until **Save**. The tasting and pour
  forms keep their slider, since those save together with the rest of the
  form.
- **Editing the Batch rating entry changes the batch rating.** If it's the
  entry the batch's current rating came from (the latest one), changing it on
  the timeline changes the batch rating too. An older entry, or one a tasting
  has since replaced, only changes the timeline, and the form says which.
  Removing a Batch rating entry never clears the batch rating.
- **Recipes carry the batch rating.** Saving a batch as a recipe gives the
  recipe the batch's rating. Rate the batch again later and **Update recipe**
  lists the change ("Rating 7 → 8.5") and applies it. A batch started from a
  recipe starts unrated, and updating the recipe from an unrated batch keeps
  the recipe's rating.
- **Pick what Update recipe changes.** Every change in the Update recipe
  sheet has a checkbox, all ticked to start. Untick any you want to leave as
  the recipe has it, such as a rating or one ingredient, and the button says
  how many changes it will make. What you leave out is offered again next
  time.

**Updating from v0.2.8:** nothing to do. Recipes you saved before keep their
rating; the next Update recipe from a rated batch offers its rating.

## v0.2.8 – 2026-11-25

### Batch page

- **ABV is the highlighted number.** The accent color moves from Potential
  to ABV (or ABV so far), the number you actually have.
- **Potential shows only while fermenting.** In Primary and Secondary it
  still shows where the batch is heading and any target. From Aging on the
  batch is done, and its place goes to Now (below). Backsweetening that you
  expect to ferment moves the batch back to Secondary, and Potential comes
  back with it.
- **How sweet it is.** While fermenting, the Gravity tile says how sweet the
  mead would be if it stopped there (Dry, Semi-sweet, Sweet or Dessert), for
  stopping early at the sweetness you want. From Aging on, the fourth tile is
  **Now**: the gravity in the batch now and its sweetness. After
  backsweetening it differs from the FG, which stays where fermentation
  ended. Backsweetened entries, the final reading, and readings after
  stabilizing or backsweetening show their sweetness on the timeline too.
- **Stabilizing ends fermentation.** Adding a Stabilized entry in Primary or
  Secondary offers to move the batch to Aging and log the final reading, or
  to keep it where it is.
- **Sugar goes in at once on the chart.** A step feeding, or backsweetening
  that will ferment, is drawn straight up on its day instead of as a slow
  climb from the reading before. Only fermentation slopes.

### Fixes

- **Unticking "This will ferment" brings the FG back.** Ticking it on
  backsweetening after the final reading took the Final mark off that reading
  for good, so unticking left the FG at the backsweetened gravity. The mark
  now stays: while sugar that will ferment follows it, the reading just
  doesn't count as final, and unticking or deleting that entry makes it count
  again. A reading that already lost its mark this way needs "Final gravity"
  ticked again once.
- **No more blank screens.** If the browser's storage doesn't answer,
  BrewHive now says so after 10 seconds, with the browser's reason and what
  usually fixes it: another BrewHive tab, even one paused in the background,
  can hold on to the storage, so close the others or restart the browser.
  Before, the page just stayed blank. A screen that fails to draw shows the
  error and a Reload button instead of blanking the whole app, and Erase
  everything says so if it can't finish.

**Updating from v0.2.7:** nothing to do. If a batch's FG jumped to its
backsweetened gravity after you ticked and unticked "This will ferment", open
its final reading and tick "Final gravity" again.

## v0.2.7 – 2026-11-24

### Behind the scenes

- **Vite 8.** The app is built with Vite 8 (Rolldown and Oxc) and its React
  plugin v6. Builds take a fraction of a second, and the app's code is a
  little smaller. The build targets Chrome and Edge 111, Firefox 114 and
  Safari 16.4 or newer, Vite's default. Nothing you'd see changes: the
  styles already needed iOS 16.2 or newer for their full look.
- **TypeScript 7.** Type checks run on TypeScript 7, the native compiler,
  and finish several times faster. It no longer picks up Node's types on its
  own, so the config names them for the tests.

**Updating from v0.2.6:** nothing to do. Existing data carries over and the
app looks and works the same.

## v0.2.6 – 2026-11-24

### Fixes

- **Restoring a backup keeps your ingredient edits.** Restoring onto a new
  device, or after Erase everything, quietly undid changes to the starter
  ingredients: prices you'd set were dropped, starters you'd deleted came
  back, and metric default units went back to US. The fresh starters made at
  install looked newer than your backup and won. An untouched starter now
  always gives way to the backup.
- **Dates in your time zone.** A backup file was named for the UTC date, a
  day ahead on an American evening, and so was a recipe's "Updated from …
  on" date. Both use your local date now.
- **Removing the latest stage change moves the batch back.** Removing, say,
  the "Moved to Secondary" entry takes the batch back to the stage before,
  so its stage matches its timeline; the confirmation says where it goes.
  Removing an earlier stage change only removes it from the history.
- **Bottling more than the batch holds** gets a note ("That's more than this
  batch holds"), so a mistyped count is easy to catch. It doesn't stop you.
- **Long names show in full.** A batch's, recipe's or bottle's name at the
  top of its page wraps to up to three lines instead of being cut off.

### Look

- **The app's fonts are bundled.** Inter (text) and Bricolage Grotesque
  (headings) now ship with the app, so every device shows them, offline too.
  Before, they only appeared where they happened to be installed, and most
  phones fell back to their own system font.
- **Filters stay on one line.** With Inter, the Batches filters (Active,
  Bottled, Archived, All) were a little too wide and All wrapped to a second
  line on phones up to 390 px. They're slightly more compact now and fit from
  375 px; on narrower phones the row scrolls sideways instead of wrapping.

### Safety

- **Backups are checked before restoring.** Each record is checked for the
  fields BrewHive needs; one that can't be used is skipped and counted
  ("Skipped 3 records that couldn't be read"), and loose ends such as a
  number saved as text are tidied. Settings that don't make sense keep this
  device's value. A damaged or hand-edited backup can no longer break a page.
- **Content-Security-Policy.** The built app only allows its own files, so
  nothing that slipped into a page could load a script or send data
  anywhere.

### Behind the scenes

- Pull requests are checked (types, unit tests and a build) before merging,
  and the deploy checks types too.
- A "Update lockfile" workflow writes package-lock.json, so every build
  installs exactly the package versions that were tested.
- The workflows use the Node 24 versions of GitHub's actions, CI fails if
  the built page is missing its Content-Security-Policy, and Dependabot
  proposes package and action updates weekly (minor and patch updates
  grouped, each major version on its own).
- **Browser checks in the repo.** The 46 checks that drive the app in a
  headless browser now live in `checks/`, run with `npm run checks`, and run
  on every pull request.
- The batch page's code is split into one file per sheet
  (`src/screens/batch/`), and dead code and unused styles are removed. No
  change in behavior.
- The browser checks wait for what they expect instead of reading the page
  the instant after a save, so slower machines don't make them flaky.

**Updating from v0.2.5:** existing data carries over. If you restored a
backup onto a new device with an earlier version and your ingredient prices
or units went missing, restore the same backup again: this version brings
them back.

## v0.2.5 – 2026-11-24

### Ingredients card

- **Log any earlier stage.** Ingredients not yet logged can be tapped in
  the batch's current stage or any earlier one, so a Bottled batch can
  still log a Secondary ingredient. Later stages stay locked.
- **Asks when.** Tapping an ingredient opens a small sheet with When:
  primary ingredients (nutrients too) start at the batch start date,
  everything else at now.
- **Move to the next stage.** The next stage's ingredients show a
  "Move to Secondary" (Aging, Bottled) button. It moves the batch and adds
  the stage change to the timeline, as the stage buttons do, asking for the
  final reading or bottles where they would.
- **Hide Add.** Under Edit on the Ingredients card, "Hide Add" hides the
  + Add buttons on every batch, for keeping the list without logging it on
  the timeline. "Show Add" brings them back. Hide Add and the "Tap an
  ingredient" hint only show while something is left to log.

### Cost

- **Shorter "not counted" line.** Ingredients left out of the cost are
  grouped by why: "No cost: Cinnamon sticks, Oak cubes." in place of
  "Not counted: Cinnamon sticks (no cost), Oak cubes (no cost)." Lines for
  "No amount" and "Cost in other units" follow when they apply.

**Updating from v0.2.4:** existing data carries over. Ingredients already
logged keep their dates; Hide Add starts off.

## v0.2.4 – 2026-11-23

### Add entry

- **Icons instead of a list** ([#57]). What happened? is a grid of icon
  buttons, most used first: Gravity, Ingredient, Tasting, Note, Stage
  change and so on. Estimated ABV moved into Gravity: "No reading? Enter an
  estimated ABV", as when finishing a batch.
- **Fining, Nutrients and Yeast pitched are Ingredient entries.** Pick the
  ingredient and the entry takes its title and icon from the ingredient's
  category: "Fining: Gelatin finings 2 tsp", "Nutrients: Fermaid O 2 g",
  "Yeast pitched: Lalvin 71B 1 packet". Other ingredients read "Added …"
  with their category's icon. Older entries of those three types keep
  showing as they are.

### Timeline

- **Stage changes on the timeline only move forward.** Add entry → Stage
  change starts on the stage after the timeline's latest (Secondary when it
  only has Primary entries, Aging after Secondary, and so on). It moves the
  batch only when that's later than its current stage; filling in a past
  brew's history leaves a Bottled batch in Bottled. The stage buttons at the
  top still move a batch back.
- **A Stage for ingredients added from the timeline** ([#61]). An
  Ingredient entry with "Add to batch ingredients" ticked has a Stage field.
  It starts on Secondary when the batch was in Secondary on the entry's
  date, and on Primary otherwise, so a past brew's honey no longer lands in
  Bottling. Pick another stage to override it.
- **OG and FG in Primary** ([#63]). A batch created in Secondary, Aging
  or Bottled, with no stage changes on its timeline, shows everything up to
  its FG (its OG, without one) under Primary, and later entries in the stage
  it's in. Additions and readings dated on the start date no longer split
  Primary with a Bottled section.
- **Winter Spice sample** records its move to Secondary, so its timeline
  reads Primary, Secondary, Aging. Load the sample data again to see it.

**Updating from v0.2.3:** existing data carries over. Fining, Nutrients and
Yeast pitched entries already saved keep their titles and icons.

## v0.2.3 – 2026-11-22

### Ingredients

- **Fractions in quantities** ([#52]). Type 1/2, 1 1/2 or ½ for an amount;
  it's priced and scaled like 0.5 or 1.5.
- **Price paid** ([#55]). Batch Edit's ingredient sheet asks what you paid
  and for how much, starting from the price saved with the line or your
  ingredients' price. "Also update the price in your ingredients" saves it
  to your list too; it's ticked when your list has no price yet.
- **Edit ingredients** ([#53]). The Edit button on a batch's Ingredients
  card opens Batch Edit at the Ingredients section.
- **Primary ingredients log at the start date** ([#56]). Tapping a primary
  ingredient to log it dates the entry when the batch was started, since
  that's when it went in. Nutrients, which are usually staggered, and later
  stages still log now.

### Timeline

- **Stage change starts on the next stage.** Picking Stage change in Add
  entry shows "Move to", set to the stage after the batch's current one.
- **Pasteurization temperature and time** ([#54]). Stabilized with
  Pasteurization asks the temperature (in your °F/°C setting) and how many
  minutes, both optional, and reads "Pasteurization · 160 °F for 15 min".

**Updating from v0.2.2:** existing data carries over. Prices already saved
with a batch's ingredients show as its price paid.

## v0.2.2 – 2026-11-21

### Fermentation

- **Fermentation progress in Details** ([#49]): attenuation (how much of
  the sugar has fermented), the fermentation rate in points per day between
  the last two readings, and about how many days to the target FG (1.000
  without one) at that rate. The rate and days show while fermenting.
- **Sweetness** ([#49]). Typing the gravity after backsweetening shows how
  sweet it is: Dry, Semi-sweet, Sweet or Dessert, by the BJCP mead ranges.
  The Target field on batches and recipes shows it too, for the target FG
  or the FG an ABV target finishes at.
- **Backsweetening off the chart** ([#49]). A backsweetening reading is
  charted only when ticked "This will ferment".

### Timeline

- **Stage change entries** ([#49]). Add entry has Stage change: pick the
  stage and when. The newest stage change moves the batch to it (moving to
  Aging or Bottled asks for the final reading); an earlier one only records
  when it happened, for logging a past brew.
- **Relocate** ([#49]). The "Moved to" entry for where a batch is kept is
  now Relocate, shown as "Relocated to Basement", so it isn't mistaken for
  a stage change.

**Updating from v0.2.1:** existing data carries over; nothing changes in how
it's saved.

## v0.2.1 – 2026-11-21

### Batches

- **The OG on the timeline** ([#44]). A batch's OG is an "Original gravity"
  entry marked OG, dated its start date. Editing its value changes the OG;
  move its date if you took it after starting. Removing it clears the OG.
  Batches that already have an OG get the entry.
- **Final reading for new batches in Secondary** ([#44]), as for Aging and
  Bottled, but optional. The final reading has a When (date and time), and
  can't be before the start date. When the OG and a different final gravity
  fall on the same day, a note suggests setting the start date to when the
  batch really started.
- With a final reading, the ABV tile says ABV, not ABV so far, in any stage.

### Bottling

- **Bottled without the cellar** ([#46]). Bottle this batch has "Mark as
  bottled without adding to the cellar": the batch moves to Bottled with a
  Bottled timeline entry (and the final reading, if entered), and no
  bottles. Closing the sheet still leaves the stage as it was.
- **Bottled opens bottling** ([#46]). Tapping Bottled on a bottled batch, or
  its Bottled timeline entry, opens Add bottles. Bottles added to an entry
  that had none are recorded on it; later bottlings get their own entry.
  "Edit timeline entry" there changes the entry's date or removes it.

### Units

- **Volume & weight: US or Metric** ([#41]). The Volume setting under
  More → Units is now Volume & weight, with US (gallons, pounds, ounces) or
  Metric (liters, kilograms, grams).
- **Starter ingredients follow your units** ([#41]). Switching between US
  and Metric moves the starter ingredients' default units to match: lb and
  kg, oz and g, gal and L, fl oz and mL. Ingredients you've changed, and
  your own, keep their units. Starters take their units from that setting
  rather than the browser's region, and opening an ingredient and saving it
  without changes no longer counts as changing it.

**Updating from v0.2.0:** existing data carries over. The units setting is
now saved as `units: "us"` or `"metric"` (it was `volumeUnit: "gal"` or
`"L"`); older settings and backups are converted when they load or restore.
Batches and recipes still record their own volume as gal or L. Batches with
an OG get their Original gravity entry the first time the app opens.

## v0.2.0 – 2026-11-21

The ingredient library: your ingredients by category, picked from as you
type, with costs for every batch and recipe.

### Your ingredients

- **Ingredient library** ([#31]). More → Ingredients lists your ingredients
  by category, with a search box and category chips. Each has a default
  unit, notes, and the recipes and batches that use it. The search, chip and
  scroll position stay put when you open an ingredient and come back.
- **100 starter ingredients** ([#38]), each with a short note on what it is
  and what it does in a brew: honeys including meadowfoam, 16 fruits,
  juices, sugar and sugar substitutes, spices (including coffee, cacao nibs
  and chili peppers), herbs and flowers, 12 yeasts (wine, ale, kveik and
  bread yeast), nutrients, acids and stabilizers including Nagardo, fining
  agents, tannins (wine tannin, oak, tea), malts and hops. None have prices.
  "Restore starter ingredients" brings back any you deleted, leaving your
  own ingredients and prices alone.
- **Categories** ([#31]): Honey, Fruit, Juice & concentrate, Sweeteners,
  Spices, Herbs & flowers, Yeast, Nutrients, Additives, Fining & clarifiers,
  Tannins, Grains & malt, Hops and Other. Rename them, add your own, or
  remove one (its ingredients move to Other). Sort A–Z (Other stays last)
  or drag the ≡ handle (or use its arrow keys); the order is used for the
  chips and the sections of the list.
- **Category icons** ([#36]). Each category has a line icon, shown in the
  list with the category name in the accent color. In Categories, tap an
  icon to pick another (17 in all) or None. Categories you add start with
  none.

### Adding ingredients

- **Pick from the list** ([#32]). Adding an ingredient to a recipe, a batch
  or the timeline shows your list as you type, with category chips. Picking
  one fills in its default unit and shows its note under the field. A name
  that isn't on the list can be used once, or saved with "Save as a new
  ingredient", which opens the New ingredient form (category, default unit,
  cost) on top of what you're writing and picks it when saved.
- **Timeline ingredient entries** ([#35]) use the same form, with When in
  place of Stage. An entry and the batch ingredient it logged stay in step:
  editing the entry offers "Also update batch ingredients", and editing the
  ingredient in Batch Edit offers "Also update the timeline entry", both
  ticked. Removing a batch ingredient keeps its timeline entry.

### Costs

- **What a batch costs** ([#33]). Give an ingredient what you paid ("24.99
  for 12 lb") and batches and recipes show their ingredient cost: the total,
  per 750 mL bottle and per gallon or liter. A batch keeps the prices it was
  made with; recipes use today's. Choose the currency under More.
- **Details first.** On a batch, cost is part of Details, which moves above
  Ingredients as the overview of the batch. Recipes show cost under their
  ingredients.

### Sample data and erasing

- **Sample data uses the library.** Its recipes and batches use the starter
  ingredients (plus spring water and oranges), and everything they use gets
  a price unless you've already priced it, so recipes, batches and the
  ingredient list show the same costs.
- **Erase everything** also erases ingredients, then puts the starter
  ingredients back, like a fresh install.

### Fixed

- An amount with a unit but no quantity showed as just "lb".
- A 1 gallon sample batch cost a cent more per gallon than in total.

### Roadmap

- Milestones renumbered: v0.2 Ingredient library, v0.3 Equipment, v0.4 phone
  apps, v0.5 sync, v0.6 community.

**Updating from v0.1.2:** existing data carries over, and the app adds the
ingredient library on first start. Ingredients already in your recipes and
batches are matched to it by name, so they show under "Used in" and get a
cost once you price them.

## v0.1.2 – 2026-11-19

### Fermentation and the final gravity

- **The stage decides when fermentation is done** ([#26]). The "Fermentation
  is complete" checkbox and the Final gravity field are gone. Primary and
  Secondary are fermenting ("ABV so far"); Aging and Bottled are done ("ABV").
- **The final gravity is a timeline reading** ([#26]). Moving a batch from
  Primary or Secondary to Aging, or bottling it, asks for the final reading.
  Any gravity reading can also be ticked as the final gravity, and then those
  moves don't ask. A batch has one final gravity: ticking a newer reading
  replaces it. The final reading shows a Final badge and settles the ABV, so
  later readings don't change it.
- **Estimated ABV** ([#26]). With no final reading, an estimated ABV can be
  entered instead. It starts at the ABV so far, goes on the timeline as an
  "Estimated ABV" entry and shows with ≈. Deleting the entry, or logging a
  later reading, removes it.
- **Fermenting again** ([#26]). A step feeding or a backsweetening ticked
  "This will ferment" after the final reading warns that it will remove the
  Final tag. While Aging or Bottled, a ticked backsweetening offers to move the
  batch back to Secondary.
- **Fixed: backsweetening raised the ABV** ([#24]). Backsweetening that isn't
  set to ferment never adds to the ABV. Step feeding and ticked backsweetening
  only raise it once a later gravity reading shows them fermenting.

### Targets

- **Aim for an FG or an ABV** ([#27]). The Target field on batches and
  recipes has an FG / ABV switch. Aiming for an FG works as before: the target
  ABV rises with step feeding. Aiming for an ABV keeps it fixed and shows the
  FG it finishes at instead (OG 1.080 + 40 points fed, aiming for 14%,
  finishes around 1.013). Batches and recipes keep the choice when saved from
  one another.
- **Very dry finishes** ([#27]). Finishing between 0.990 and 1.000 counts as
  reachable ("drier than most meads get"). Below 0.990, it gives the range of
  sugar still needed, from finishing at 0.990 to finishing at 1.000
  ("needs 17–27 pts").
- **Potential follows a target below 1.000** ([#27]). With a target FG of
  0.995, Potential is worked out to 0.995 ("Potential 13.8% at 0.995")
  instead of showing a target higher than the potential.
- **Target reached** ([#27]). While fermenting, the batch page says so once
  the ABV gets to the target: a cue to stabilize.

### Other

- **No automatic Yeast pitched entry** ([#23]). Starting a batch no longer
  adds one; add it yourself from Add entry. Non-alcoholic brews never need it.

**Updating from v0.1.1:** existing data carries over. Final gravities entered
in the old field are no longer used; on batches that had one, log it as a
gravity reading and tick "Final gravity reading".

## v0.1.1 – 2026-11-18

### Batches

- **Archive batches** ([#17]). An Archive button moves a batch out of Active
  and Bottled into its own Archived filter, where it shows as a book. Unarchive
  returns it to the status it had.
- **Bottle in several sizes** ([#20]). Each line has a count, size and unit
  (mL, fluid ounce, US cup, pint and quart, liter, or a named container). The
  count defaults to the batch volume over the bottle size (1 gal at 750 mL
  gives 5). Each size becomes its own cellar entry, and one Bottled entry
  lists them all.
- **Per-record units** ([#14]). Batches, recipes and temperature entries can
  use gal or L and °F or °C, whatever the default. When they differ from the
  default, both values show: "20 °C (68 °F)".
- **Styles by type** ([#15]). Mead, beer and wine each have their own styles;
  cider and kombucha have no Style field; Other takes free text.
- **Icon suggestions** ([#15]). Picking an icon fills in the name and style
  while the name is empty: Maple gives "Maple Acerglyn".
- **Up to 3 icons and a custom color** ([#16]). The main icon sits in front
  with the others peeking out behind it, everywhere icons appear. The last
  color swatch opens the device's color picker.
- **Save a batch as a recipe** ([#12]), and update the recipe as the batch
  evolves, with a list of what will change.
- **Ingredients by stage** ([#10]): Primary, Secondary, Aging or Bottling.
  Ingredients for the current stage can be logged on the timeline with one
  tap, and the timeline is divided by stage.
- **Tasting and rating** ([#8]). Tastings can set the batch rating and name
  a taster; setting the batch rating logs an entry, one per day.
- **More timeline entries** ([#6]): Ingredient, stabilizing methods
  (including Nagardo), and ratings shown as a number in a star.
- **Step feeding and backsweetening count in the ABV** ([#3]).
- **Editable timeline and potential ABV** ([#1]). Any timeline entry can be
  edited or removed, a "Moved to" entry records where the batch went, and
  potential ABV shows as soon as there's an OG.

### Cellar

- **Edit and remove pours** ([#18]). Bottles left always follows.
- **Ask to archive after the last bottle** ([#19]). Pouring the last bottle
  of a bottled batch offers to archive it.
- **Cellar filters** ([#19]): In cellar (the default), Empty and All.

## v0.1.0

First release: a local-first mead and brew log that works offline as an
installable web app. Batches with a timeline, gravity chart and ABV; recipes;
a cellar with pours; shelf and list views; backup and restore; light and dark
themes; sample data.

[#1]: https://github.com/ChuckinBits/BrewHive/issues/1
[#3]: https://github.com/ChuckinBits/BrewHive/issues/3
[#6]: https://github.com/ChuckinBits/BrewHive/issues/6
[#8]: https://github.com/ChuckinBits/BrewHive/issues/8
[#10]: https://github.com/ChuckinBits/BrewHive/issues/10
[#12]: https://github.com/ChuckinBits/BrewHive/issues/12
[#14]: https://github.com/ChuckinBits/BrewHive/issues/14
[#15]: https://github.com/ChuckinBits/BrewHive/issues/15
[#16]: https://github.com/ChuckinBits/BrewHive/issues/16
[#17]: https://github.com/ChuckinBits/BrewHive/issues/17
[#18]: https://github.com/ChuckinBits/BrewHive/issues/18
[#19]: https://github.com/ChuckinBits/BrewHive/issues/19
[#20]: https://github.com/ChuckinBits/BrewHive/issues/20
[#23]: https://github.com/ChuckinBits/BrewHive/issues/23
[#24]: https://github.com/ChuckinBits/BrewHive/issues/24
[#26]: https://github.com/ChuckinBits/BrewHive/issues/26
[#27]: https://github.com/ChuckinBits/BrewHive/issues/27
[#31]: https://github.com/ChuckinBits/BrewHive/issues/31
[#32]: https://github.com/ChuckinBits/BrewHive/issues/32
[#33]: https://github.com/ChuckinBits/BrewHive/issues/33
[#35]: https://github.com/ChuckinBits/BrewHive/issues/35
[#36]: https://github.com/ChuckinBits/BrewHive/issues/36
[#38]: https://github.com/ChuckinBits/BrewHive/issues/38
[#41]: https://github.com/ChuckinBits/BrewHive/issues/41
[#44]: https://github.com/ChuckinBits/BrewHive/issues/44
[#46]: https://github.com/ChuckinBits/BrewHive/issues/46
[#49]: https://github.com/ChuckinBits/BrewHive/issues/49
[#52]: https://github.com/ChuckinBits/BrewHive/issues/52
[#53]: https://github.com/ChuckinBits/BrewHive/issues/53
[#54]: https://github.com/ChuckinBits/BrewHive/issues/54
[#55]: https://github.com/ChuckinBits/BrewHive/issues/55
[#56]: https://github.com/ChuckinBits/BrewHive/issues/56
[#57]: https://github.com/ChuckinBits/BrewHive/issues/57
[#61]: https://github.com/ChuckinBits/BrewHive/issues/61
[#63]: https://github.com/ChuckinBits/BrewHive/issues/63
