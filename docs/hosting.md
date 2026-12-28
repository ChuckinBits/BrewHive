# Hosting BrewHive

BrewHive is a static site. `npm run build` produces a `dist` folder that any web server can host.

**GitHub Pages.** This repo includes a workflow that builds and publishes on every push to `main`; that's how [brewhive.app](https://brewhive.app) is served. Turn it on once under *Settings > Pages > Build and deployment > Source: GitHub Actions*. A custom domain is set on the same page (with GitHub Actions deployments no `CNAME` file is needed), and the domain's DNS points at GitHub Pages.

**Self-hosting.** Copy the contents of `dist` to any folder served over HTTPS (Caddy, nginx, Apache, a NAS). All paths are relative, so it works at a domain root or in a subfolder. HTTPS is required for offline support and installing to the home screen; `localhost` is the one exception.

**brewhive.app** is built with `npm run build:site` (into `dist-site`): the landing page, privacy and terms from `site/` at the root, and the app at `/app/`. Opening the root sends old links (`/#/…`), installed copies and anyone who already uses BrewHive in that browser straight to the app, and its service worker takes over from the one the app had there before. `node scripts/check-site.cjs` checks all of that. Self-hosting is unchanged: `npm run build` still puts the app at the root of `dist`.

**Short links.** A self-hosted copy makes and opens short links through BrewHive Cloud, like brewhive.app. To use a server of your own, build with `VITE_CLOUD_URL` and `VITE_SHORT_LINK_START` ([server/README.md](../server/README.md)).

**Sync on your own server.** One Node program can serve the app, its short links and sync between your devices, with nothing else to install: see [the app, links and sync together](../server/README.md#the-app-links-and-sync-together). Or run it all [with Docker](../server/README.md#with-docker), HTTPS included: put your address and a sync code in one file, then `docker compose up -d --build`.

**Amazon links.** A build has no Amazon links unless it's given a tag. brewhive.app's deploy sets `VITE_AMAZON_TAG` (BrewHive's Associates tag) and `VITE_AMAZON_HOST=brewhive.app`, and the links only show on that host: Amazon doesn't allow a tag on anyone else's site. To show links on your own copy, build with your own tag and host. `VITE_AMAZON_HOST='*'` shows links with no tag on any host, for previews.

## What the app connects to

The app makes no network requests besides loading its own files, except when you use BrewHive Cloud: making, listing, opening or deleting a short link, looking through Public Recipes, and *Sync and backup* if you turn it on. Looking through Public Recipes sends only what you search for, and happens only when you open it. Liking one sends a random code made for that recipe. Making a link sends one recipe, encrypted on your device with a key the server never gets unless you pick *Link with a preview* or *Public recipe*, and making links is off until you turn on *BrewHive Cloud Sharing* in *More*. Sync sends your brew log and photos, encrypted on your device with a key the server never gets. The app's Content-Security-Policy allows only BrewHive Cloud's two addresses, `links.brewhive.workers.dev` and `cloud.brewhive.app`.
