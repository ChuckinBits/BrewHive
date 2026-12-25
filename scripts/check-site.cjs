// Checks brewhive.app as built by scripts/build-site.mjs: the landing page at the root, the app at
// app/, and the move between them (old links, returning users, an old install opening offline).
// Serves dist-site/ itself.   node scripts/check-site.cjs [screenshot dir]
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', 'dist-site');
const PORT = 4180;
const BASE = `http://localhost:${PORT}`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const out = process.argv[2] || '/tmp';

const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); } };

// Set to serve the service worker the root had before the move (main's public/sw.js).
let OLD_SW = null;
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, BASE).pathname);
  if (p === '/sw.js' && OLD_SW) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(OLD_SW); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  if (!fs.existsSync(path.join(ROOT, 'index.html')) || !fs.existsSync(path.join(ROOT, 'app', 'index.html'))) throw new Error('No site to check: run `npm run build:site` first.');
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errors = [];
  const fresh = async (opts = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    return { ctx, p };
  };

  // A first visit: the landing page
  let { ctx, p } = await fresh();
  await p.goto(BASE + '/');
  ok(await until(async () => (await p.locator('h1').textContent().catch(() => '')) === 'From first pitch to final pour.'), 'a first visit shows the landing page');
  ok(/\/$/.test(p.url()), 'and stays at the root');
  // listmonk's own sign-up page carries its bot check, which a form posted from here can't.
  ok((await p.locator('.notify a', { hasText: 'Notify me' }).getAttribute('href')) === 'https://lists.brewhive.app/subscription/form', 'Notify me opens the sign-up page at lists.brewhive.app');
  ok((await p.getByText('As an Amazon Associate I earn from qualifying purchases.').count()) === 1, 'the footer carries the Amazon disclosure');
  await p.screenshot({ path: path.join(out, 'site-desktop.png'), fullPage: true });
  await p.setViewportSize({ width: 390, height: 844 });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'at phone width, nothing scrolls sideways');
  await p.screenshot({ path: path.join(out, 'site-phone.png'), fullPage: true });
  for (const page of ['privacy.html', 'terms.html']) {
    await p.goto(BASE + '/' + page);
    ok((await p.locator('h1').textContent()) === (page === 'privacy.html' ? 'Privacy' : 'Terms'), `${page} is there`);
    // The app links to these parts.
    ok((await p.locator('h2#sync').textContent()) === 'Sync and backup' && (await p.locator('a[href="mailto:support@brewhive.app"]').count()) > 0, 'and covers sync, with an address to write to');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing scrolls sideways on a phone');
    await p.screenshot({ path: path.join(out, `site-${page}.png`), fullPage: true });
  }

  // Open BrewHive: the app, at /app/
  await p.goto(BASE + '/'); await p.getByRole('link', { name: 'Open BrewHive' }).first().click();
  await p.waitForURL(/\/app\/$/);
  ok(await until(async () => (await p.locator('.tabbar').count()) === 1), 'Open BrewHive opens the app at /app/');
  await p.getByRole('button', { name: 'Load sample data' }).click().catch(() => {});
  await p.waitForTimeout(800);

  // Back at the root: someone who uses BrewHive goes straight to the app
  await p.goto(BASE + '/');
  ok(await until(async () => /\/app\/$/.test(p.url())), 'someone who already uses BrewHive goes from the root straight to the app');
  await p.goto(BASE + '/?site');
  ok(await until(async () => (await p.locator('h1').textContent().catch(() => '')) === 'From first pitch to final pour.') && /\?site$/.test(p.url()), '?site shows the landing page anyway');
  for (const hash of ['#site', '#support']) {
    await p.goto('about:blank');
    await p.goto(BASE + '/' + hash);
    await p.waitForTimeout(800);
    ok(new URL(p.url()).pathname === '/' && (await p.locator('h1').textContent().catch(() => '')) === 'From first pitch to final pour.', `${hash} shows the landing page too`);
  }
  await ctx.close();

  // An old link into the app keeps where it pointed
  ({ ctx, p } = await fresh());
  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => p.url() === BASE + '/app/#/cellar'), 'an old link (/#/cellar) opens the same screen under /app/');
  ok(await until(async () => (await p.locator('h1', { hasText: 'Cellar' }).count()) === 1), 'which is the Cellar');

  // A short link goes to the app with its key, which never reaches a server
  const asked = [];
  p.on('request', (r) => asked.push(r));
  await p.route('https://links.brewhive.workers.dev/**', (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"error":"missing"}' }));
  await p.goto(BASE + '/r/#k7Qm2xV9tRz4LwB8sNcE1g');
  ok(await until(async () => p.url() === BASE + '/app/#/s/k7Qm2xV9tRz4LwB8sNcE1g'), 'a short link (/r/#…) opens in the app');
  ok(await until(async () => (await p.getByRole('heading', { name: 'This link doesn’t open a recipe' }).count()) === 1), 'which looks for its recipe');
  ok(asked.some((r) => r.url().startsWith('https://links.brewhive.workers.dev/links/')) && asked.every((r) => !r.url().split('#')[0].includes('k7Qm2xV9') && !(r.headers().referer || '').includes('k7Qm2xV9')), 'without sending what follows the # anywhere');

  // The app's manifest keeps the identity the app had at the root
  const manifest = await (await p.request.get(BASE + '/app/manifest.webmanifest')).json();
  ok(manifest.id === '../' && manifest.scope === '../' && manifest.start_url === './', 'the app keeps the identity it had at the root (id and scope ../)');
  const rootManifest = await (await p.request.get(BASE + '/manifest.webmanifest')).json();
  ok(rootManifest.id === './' && rootManifest.start_url === './app/', 'the root manifest, the same app, starts at /app/');
  await ctx.close();

  // An install from before the move: the root service worker clears the old cache, and opening the
  // root offline goes to /app/, which works offline.
  ({ ctx, p } = await fresh());
  await p.goto(BASE + '/app/');
  ok(await until(async () => p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('./')))), "the app's service worker is at /app/");
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload(); await p.waitForTimeout(500);
  await p.goto(BASE + '/?site');
  await p.evaluate(async () => { const c = await caches.open('brewhive-v1'); await c.put('/old', new Response('old')); });
  await p.evaluate(async () => { await navigator.serviceWorker.register('./sw.js'); await navigator.serviceWorker.ready; });
  ok(await until(async () => !(await p.evaluate(() => caches.has('brewhive-v1')))), "the root service worker clears the old app's cache");
  ok(await p.evaluate(() => caches.has('brewhive-app-v1')), "and leaves the app's own");
  await ctx.setOffline(true);
  await p.goto(BASE + '/').catch(() => {});
  ok(await until(async () => /\/app\/$/.test(p.url()) && (await p.locator('.tabbar').count()) === 1), 'offline, the root opens the app at /app/');
  await p.goto('about:blank');
  await p.goto(BASE + '/r/#k7Qm2xV9tRz4LwB8sNcE1g').catch(() => {});
  ok(await until(async () => (await p.getByRole('heading', { name: 'You’re offline' }).count()) === 1), 'and a short link opens it too, to say it needs the internet');
  await ctx.setOffline(false);
  await ctx.close();

  // The switch itself: a browser with the old root service worker when the new site goes live
  const oldSw = process.env.OLD_SW_FILE && fs.existsSync(process.env.OLD_SW_FILE) ? fs.readFileSync(process.env.OLD_SW_FILE, 'utf8') : null;
  if (oldSw) {
    OLD_SW = oldSw;
    ({ ctx, p } = await fresh());
    await p.goto(BASE + '/?site');
    await p.evaluate(async () => { await navigator.serviceWorker.register('./sw.js'); await navigator.serviceWorker.ready; });
    ok(await until(async () => p.evaluate(() => caches.has('brewhive-v1'))), 'before: the old service worker runs at the root, with its cache');
    OLD_SW = null; // the new site goes live
    await p.goto(BASE + '/');
    ok(await until(async () => (await p.locator('h1').textContent().catch(() => '')) === 'From first pitch to final pour.'), 'after: the old service worker still lets the landing page through');
    await p.evaluate(async () => (await navigator.serviceWorker.getRegistration('./')).update());
    ok(await until(async () => !(await p.evaluate(() => caches.has('brewhive-v1'))), 8000), 'and the new root service worker replaces it, clearing the old cache');
    await p.goto(BASE + '/app/');
    ok(await until(async () => (await p.locator('.tabbar').count()) === 1), 'and the app opens at /app/');
    await ctx.close();
  }

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
  server.close();
})().catch((e) => { console.error(e.message); server.close(); process.exit(1); });
