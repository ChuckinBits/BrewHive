# BrewHive Cloud short links

The small server behind BrewHive's short links and QR codes. It keeps recipes that were encrypted on
someone's device, and gives one back to whoever asks for its id. It never gets the key, so whoever
runs it can't read them. Links made as **Link with a preview** or **Public recipe** are the exception: their recipes aren't
encrypted, and the server shows each one as a web page.

An encrypted link looks like `https://brewhive.app/r/#k7Qm2xV9tRz4LwB8sNcE1g`. What follows the `#` is a secret
the browser keeps to itself. The app works out two things from it: the id it asks this server for, and
the key that unlocks what comes back. [docs/recipe-format.md](../docs/recipe-format.md#short-links)
has the details. A public one looks like `https://cloud.brewhive.app/r/k7Qm2xV9`.

| Request | What it does |
| --- | --- |
| `POST /links` with `{ id, data, deleteHash }` | Keeps an encrypted recipe |
| `POST /public` with `{ id, recipe, deleteHash }` | Keeps a public one, if it really is a recipe |
| `GET /links/:id` | Gives either back: `{ data }`, and how many `likes` one in Public Recipes has |
| `DELETE /links/:id` with `Authorization: Bearer <delete code>` | Erases it. Its id can't be used again |
| `POST /links/:id/added` | Counts that someone added a public recipe to their own |
| `GET /links/:id/like` | How many like a recipe in Public Recipes: `{ likes }` |
| `POST` and `DELETE /links/:id/like` with `Authorization: Bearer <like code>` | Likes it, or takes that back. The code is 22 random characters the device made for that recipe |
| `GET /r/:id` | A public recipe as a page, with what chats need for a preview |
| `GET` and `POST /r/:id/report` | A form to report it, and sending that form |
| `GET /recipes` | Public Recipes, as a page: `q`, `type`, `sort=name` or `sort=liked`, `view=list` and `page` |
| `GET /recipes.json` | The same for the app: `{ recipes, more }` |
| `GET`, `POST` and `DELETE /list/:id` with `Authorization: Bearer <delete code>` | Whether a public recipe is in Public Recipes and how often it was viewed, added and liked, listing it, and taking it off |
| `GET` and `POST /look/:id/:code` | The private page for its reports and likes. Only the server can make its address |
| `GET /book/:icon/:color.png` | The picture chats show for a recipe with that icon and color |

A recipe can be up to 32 KB as it's kept. One visitor can make about 5 links a minute, and everyone
together 2,000 a day (`LINKS_A_DAY` in `src/links.ts`). Opening links has no limit of its own. Nothing
is logged, and no IP address is stored. Public Recipes takes 200 new recipes a day.

| File | What's in it |
| --- | --- |
| `src/links.ts` | The requests, with the web's own `Request` and `Response` |
| `src/page.ts` | The pages: a public recipe, reporting it, Public Recipes, and the private page for reports and likes |
| `src/filter.ts` | What a recipe needs to be in Public Recipes |
| `src/book.ts`, `src/covers.ts` | A recipe's book, with its icon and color, on its page and as a picture for chats |
| `src/store.ts` | The SQLite tables |
| `src/tell.ts` | Telling a Discord channel or Telegram chat about a report |
| `src/sync.ts`, `src/syncStore.ts`, `src/photoFiles.ts`, `src/codes.ts`, `src/accounts.ts` | Sync: its requests, its tables, photos in a folder, making codes, and pausing accounts. Off unless set up |
| `src/worker.ts`, `wrangler.jsonc` | Running it on Cloudflare Workers, with D1 and R2 |
| `src/node.ts`, `src/files.ts` | Running it on Node, with a SQLite file, and serving the app too |

After changing an icon or the book, run `npm run build:covers` in the repository's root to draw
`src/covers.ts` again. A test says when an icon is missing.

## On Cloudflare

The free plan is enough to start with.

1. In the Cloudflare dashboard, create a D1 database named `brewhive-links`. Leave it empty: the
   server makes its tables.
2. Put its Database ID in `wrangler.jsonc` in place of BrewHive's. It isn't a secret.
3. Under **Workers & Pages**, create an application from this repository on GitHub, with `server` as
   the root directory. Each merge to `main` then deploys it. Leave its build
   watch paths as they are, or watch `server/*` and `src/*`: the server reads recipes with the app's
   own code.
4. For public links, put an address of your own in place of `cloud.brewhive.app` in `wrangler.jsonc`.
   The domain has to be on Cloudflare's DNS in the same account, and deploying adds the address to it.
   Without one, take the `routes` line out: BrewHive's own address won't deploy from your account.
5. Set up [sync](#sync), or take its two lines out: `SYNC_DB` and `r2_buckets`.

From your own computer instead: `npm ci`, `npx wrangler login`, then `npm run deploy` in this folder.
With `database_id` taken out, that makes the database too.

## On your own machine

The quickest way to run everything, HTTPS included, is [with Docker](#with-docker). Without it, with Node.js 22.18 or newer, and nothing to install:

```sh
PORT=8787 DB_FILE=/var/lib/brewhive-links.db node server/src/node.ts
```

Put it behind a web server that does HTTPS and limits how fast one visitor can send requests, since
this way of running it has no limit for each visitor. Set
`ADDRESS` to the address people see, such as `https://links.example.com`, for chat previews. Then build
your copy of the app to use it, which puts public links at that address too:

```sh
VITE_CLOUD_URL=https://links.example.com VITE_SHORT_LINK_START=https://brew.example.com/# npm run build
```

`VITE_SHORT_LINK_START` is where your encrypted links open: your copy of the app, then `#`. For the
**Add to BrewHive** button on public pages to open your copy as well, give the server
`ADD_START=https://brew.example.com/#/r/` (on Cloudflare, a variable of that name).

### The app, links and sync together

One program can serve everything from one address, such as `https://brew.example.com`. In the
repository's root, build the app for that address, then start the server with the build's folder:

```sh
npm ci
VITE_CLOUD_URL=https://brew.example.com VITE_SHORT_LINK_START=https://brew.example.com/# npm run build
PORT=8787 DB_FILE=/var/lib/brewhive.db APP_DIR=dist ADDRESS=https://brew.example.com \
  ADD_START=https://brew.example.com/#/r/ SYNC_CODE='a code that is hard to guess' node server/src/node.ts
```

Put HTTPS in front of it: browsers only allow the encryption, offline use and installing over HTTPS (or on
`localhost`). With [Caddy](https://caddyserver.com) that's
`caddy reverse-proxy --from brew.example.com --to 127.0.0.1:8787`.
Then open the address, and turn on **Sync and backup** in More with your `SYNC_CODE`.

To update, pull the new version, build again and restart. Back up `DB_FILE` as you would any database
(stop the server first, or use SQLite's `.backup`). It holds the synced brew logs, encrypted, so you still need a
linked device or the recovery key to open them. Synced photos are files in a `brewhive-photos` folder next to it, or
wherever `PHOTO_DIR` says. Back that up too.

### With Docker

This runs the app, links and sync together, with [Caddy](https://caddyserver.com) in front for HTTPS. You need:

- a computer that stays on, with Git and [Docker](https://docs.docker.com/get-docker/) (Compose comes with it)
- a name that points to it, such as `brew.example.com`, with ports 80 and 443 reachable from the internet, so
  Caddy can get its certificate. To use a web server you already have, see below.

```sh
git clone https://github.com/ChuckinBits/BrewHive.git
cd BrewHive
cp .env.example .env
```

Open `.env` and fill in two lines: `ADDRESS`, such as `https://brew.example.com`, and `SYNC_CODE`, a long code of
your own. Then:

```sh
docker compose up -d --build
```

It builds BrewHive for your address, which takes a few minutes the first time, and starts it again by itself
whenever Docker starts. Open your address, and turn on **Sync and backup** in More with your `SYNC_CODE`. After
changing `.env`, run the same command again.

**Trying it first:** with `ADDRESS=http://localhost` it's at `http://localhost` on that computer only, since browsers
don't allow the encryption over plain HTTP from anywhere else.

**Updating:**

```sh
git pull
docker compose pull --ignore-buildable
docker compose build --pull
docker compose up -d
```

**Backing up:** everything is in the `data` folder. Stop it while you copy the folder, so the copy is whole:

```sh
docker compose stop
sudo cp -a data /somewhere/safe/brewhive
docker compose start
```

To put a copy back, or move to another computer, put it in place of `data` before starting. Keep `ADDRESS` the same:
links and linked devices go by it.

**With a web server you already have:** start only BrewHive with `docker compose up -d --build brewhive`, and send your
address to `127.0.0.1:8787`. It has to do HTTPS. If it's on another machine or in a container, or 8787 is taken, set
`APP_PORT` in `.env`.

Anyone who can open your address can use the app there and make short links, up to 2,000 a day in all. Sync needs your
code, and nothing slows down someone guessing it, so make it a long one. If something's wrong, `docker compose logs`
says what.

## Views and adds

While a recipe is in Public Recipes, the server counts how often it's opened, on its page or in the app, and
how often someone adds it. The `counts` table has those two totals for each recipe, and nothing about who or when.
Only whoever has the link's delete code can read them. Chat previews and other programs that say what they are
aren't counted, so the numbers are close, not exact. Deleting a link deletes its totals. An older database gets
the table by itself.

## Likes

People can like a recipe in Public Recipes from the app, with no account. Their device makes a random code
for each recipe it likes, and the server counts each code once. The `likes` table has the recipe, that code and
the day. The web page shows the likes, but can't take any: without cookies or scripts it can't know who already did.

One connection can give a recipe 10 likes in 30 days (`LIKES_EACH` in `src/links.ts`), as a phone network or a
club's Wi-Fi puts many people behind one address. For that the server keeps a scrambled code of the connection, made as it is
for reports (see below) but not matching those, and deletes it after 30 days. It needs `REPORT_WEBHOOK` too, and a
server that can tell visitors apart, so on your own machine there's no such limit.

This stops people liking a recipe twice without thinking, not someone set on cheating: a cleared browser or
another device is a new person, and a VPN is a new connection. So 30 likes of a recipe in a day send you one message, with
**Look at the likes**. It opens the recipe's private page, with how many likes came each day and from how many connections.
There you can remove a day's likes, or those from connections that gave 5 or more, put them back, and stop new ones. To
get to that page any other time, report the recipe yourself.

## Reports, and taking a link down

Every public recipe's page has a **Report this recipe** link. To hear about each report, give the server an address to tell as `REPORT_WEBHOOK`. On Cloudflare that's a
secret, under the Worker's **Settings**, **Variables and Secrets**. Keep it private, since anyone who has
it can post there. It can be one of these:

- **Discord:** a webhook for a private channel (its settings, **Integrations**, **Webhooks**).
- **Telegram:** `https://api.telegram.org/bot<token>/sendMessage?chat_id=<chat id>`. Message **@BotFather**
  and send `/newbot` for the token, then say something to your new bot. The chat id is the number after
  `"chat":{"id":` at `https://api.telegram.org/bot<token>/getUpdates`. To try it, open the first address
  in a browser with `&text=hello` at its end.

The message has the link, the reason, and **Look at the reports**. That opens a private page with what
people wrote, which is never in the message, and three buttons: **Put it back**, **Keep it off the list** and
**Delete the link**. Anyone with that page's address can use them, so keep the channel or chat private.

Three reports hide a recipe from Public Recipes until you've looked. Once you put it back, reports can't
hide it again. Each connection counts once for each recipe: the server keeps a code made from its IP
address and a secret, for 30 days, and never the address. The secret for those codes and for the private pages
is `REPORT_WEBHOOK` itself, so there's nothing more to set up, and changing it stops the old pages' addresses
working. Without it there are no private pages and reports don't hide anything. On your own
machine the server can't tell visitors apart, so there reports only reach you.

Reports are also in the database. On Cloudflare, use its **Console**:

```sql
SELECT * FROM reports ORDER BY rowid DESC LIMIT 50;
```

A public link can be taken down there too, by the 8 characters it ends with:

```sql
UPDATE links SET data = '', delete_hash = '' WHERE id = '<the 8 characters>';
```

Someone who reports an encrypted link has to give it to you (for BrewHive Cloud, by writing to support@brewhive.app), since nothing here says what's in one. Work out its
id, then blank it in the database, as deleting it would:

```sh
node -e "import('./src/lib/shortLink.ts').then(async (m) => console.log(await m.idOf(process.argv[1])))" <what follows the #>
```

```sql
UPDATE links SET data = '', delete_hash = '' WHERE id = '<the id>';
```

## Sync

The server can also keep encrypted brew logs in sync between devices. [docs/sync.md](../docs/sync.md) says
how, and what the server can see. Without the settings below, every `/sync` request is answered with a 404.

- **On your own machine:** start the server with `SYNC_CODE` set to a code of your own. Whoever has the code
  can start a synced log on your server, so make it hard to guess. The logs go in the same `DB_FILE`.
- **On Cloudflare:** bind a second, empty D1 database as `SYNC_DB`, with its own Database ID in `wrangler.jsonc`, or take that line out
  for no sync. Each account then needs a code. In
  the repository's root, `node server/src/codes.ts 5 365` makes five that last a year each, and prints the SQL to
  run in that database's **Console**. Keep the codes, since the database only has their hashes. A code turns sync on,
  or adds its days to an account that has it on already.
- **Photos on Cloudflare:** turn on R2 in the dashboard and make a bucket named `brewhive-photos`, with no public
  access. Deploying fails if the bucket isn't there. Take the `r2_buckets` line out to sync everything but photos.

An account can have 50,000 records and 50 MB. On your own machine it can have 20 devices and photos of up to 25 MB each, as many
as the disk has room for. On Cloudflare the limits are tighter, and in `src/worker.ts`: 6 devices, 10 newly linked in 30 days, 1 GB of
photos with 12 MB for one, and 3 GB of downloads a day. All accounts together can have 9 GB of photos, so storage alone
stays inside R2's free 10 GB.

What records were before they changed is kept for 32 days, up to 20 MB for each account, and so are deleted photos while
there's room. That's for **Earlier days** in the app. Old ones go in the server's daily tidying.

To see how much photos take, in the sync database's **Console** (the line with no account is everyone together, and photos
deleted in the last 32 days count):

```sql
SELECT account, photos, bytes / 1000000.0 AS mb, bytes / photos / 1000 AS kb_each FROM sync_space WHERE photos > 0;
```

### Pausing an account

Nobody can look inside an account, so go by how it's used, and by proof. In the repository's root, `node server/src/accounts.ts`
with one of these prints a line of SQL for the sync database's **Console**:

| Command | What it does |
| --- | --- |
| `unusual` | Lists accounts with more than 6 devices linked in 30 days, or over 5 GB downloaded in 7 days |
| `find` | Asks for an account number, or a recovery key that was made public, and looks the account up |
| `pause 3F9A-12C4` | Pauses it for 14 days. Add a number of days, or `for-good` |
| `resume 3F9A-12C4` | Ends the pause |
| `more-devices 3F9A-12C4` | Lets it link devices again, after too many in 30 days |
| `hold 3F9A-12C4` | Keeps everything in it, even what its owner deletes from then on. The app doesn't show it |
| `release 3F9A-12C4` | Ends the hold. If its owner deleted it meanwhile, it's gone within a day |
| `close 3F9A-12C4` | Deletes it for good within a day. It has to be paused, and not held |

- **A report alone:** do nothing to the account. Anyone can send one, and you can't check it.
- **Unusual numbers:** a pause is fine. It ends by itself, and its owner is told to write to you. Someone with a new phone and a new
  computer looks unusual too, so believe a plain answer.
- **Solid proof,** such as a legal order, or a public recovery key that opens illegal material: hold it first, then pause it. Don't open
  or copy the material yourself. Ask a lawyer what you have to report and keep before you use `hold` or `close`.

Pausing tells the owner that something's up. When that matters, hold the account and leave it at that. The app names
support@brewhive.app, in `src/lib/sync.ts`.

Never write down who got which code: BrewHive Cloud's privacy page promises it.

## Trying it

`npm test` in the repository's root runs its tests, and the `cloudlinks` browser check uses it with
the app. `npm ci` and `npm run dev` here runs it as Cloudflare would, on your computer.
