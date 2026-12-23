# BrewHive Cloud short links

The small server behind BrewHive's short links and QR codes. It keeps recipes that were encrypted on
someone's device, and gives one back to whoever asks for its id. It never gets the key, so whoever
runs it can't read what it keeps.

A link looks like `https://brewhive.app/r/#k7Qm2xV9tRz4LwB8sNcE1g`. What follows the `#` is a secret
the browser keeps to itself. The app works out two things from it: the id it asks this server for, and
the key that unlocks what comes back. [docs/recipe-format.md](../docs/recipe-format.md#short-links)
has the details.

| Request | What it does |
| --- | --- |
| `POST /links` with `{ id, data, deleteHash }` | Keeps an encrypted recipe |
| `GET /links/:id` | Gives it back: `{ data }` |
| `DELETE /links/:id` with `Authorization: Bearer <delete code>` | Erases it. Its id can't be used again |

A recipe can be up to 32 KB encrypted. One visitor can make about 5 links a minute, and everyone
together 2,000 a day (`LINKS_A_DAY` in `src/links.ts`). Opening links has no limit of its own. Nothing
is logged, and no IP address is stored.

| File | What's in it |
| --- | --- |
| `src/links.ts` | The requests, with the web's own `Request` and `Response` |
| `src/store.ts` | The two SQLite tables |
| `src/worker.ts`, `wrangler.jsonc` | Running it on Cloudflare Workers, with D1 |
| `src/node.ts` | Running it on Node, with a SQLite file |

## On Cloudflare

The free plan is enough to start with.

1. In the Cloudflare dashboard, create a D1 database named `brewhive-links`. Leave it empty: the
   server makes its tables.
2. Put its Database ID in `wrangler.jsonc` in place of BrewHive's. It isn't a secret.
3. Under **Workers & Pages**, create an application from this repository on GitHub, with `server` as
   the root directory. Each merge to `main` then deploys it. Under the Worker's build settings, watch
   only `server/*` so other changes don't.

From your own computer instead: `npm ci`, `npx wrangler login`, then `npm run deploy` in this folder.
With `database_id` taken out, that makes the database too.

## On your own machine

With Node.js 22.18 or newer, and nothing to install:

```sh
PORT=8787 DB_FILE=/var/lib/brewhive-links.db node server/src/node.ts
```

Put it behind a web server that does HTTPS and limits how fast one visitor can send requests, since
this way of running it has no limit for each visitor. Then build your copy of the app to use it:

```sh
VITE_CLOUD_URL=https://links.example.com VITE_SHORT_LINK_START=https://brew.example.com/# npm run build
```

`VITE_SHORT_LINK_START` is where your links open: your copy of the app, then `#`.

## Taking a link down

Someone who reports a link has to give it to you, since nothing here says what's in one. Work out its
id, then blank it in the database, as deleting it would:

```sh
node -e "import('./src/lib/shortLink.ts').then(async (m) => console.log(await m.idOf(process.argv[1])))" <what follows the #>
```

```sql
UPDATE links SET data = '', delete_hash = '' WHERE id = '<the id>';
```

## Trying it

`npm test` in the repository's root runs its tests, and the `cloudlinks` browser check uses it with
the app. `npm ci` and `npm run dev` here runs it as Cloudflare would, on your computer.
