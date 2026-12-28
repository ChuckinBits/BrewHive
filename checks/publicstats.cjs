const { chromium } = require('playwright');
const sharing = require('./lib/share.cjs');
const path = require('path');
const { pathToFileURL } = require('url');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// How often public recipes are viewed and added, and their likes: what counts, what doesn't, and what their owner sees in
// Statistics. The server is the real one (server/src), answering for its address here.
(async () => {
  const src = (f) => import(pathToFileURL(path.join(__dirname, '..', f)).href);
  const { handle } = await src('server/src/links.ts');
  const { sqliteStore } = await src('server/src/node.ts');
  const { cloudConfig } = await src('src/lib/cloudAddress.ts');
  const { address: cloud, publicAddress } = cloudConfig(process.env);
  const server = { store: sqliteStore(), addStart: BASE + '/#/r/' };
  const seen = [];
  let down = false;
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  const visitor = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
    for (const at of new Set([cloud, publicAddress])) await ctx.route(at + '/**', async (route) => {
      const r = route.request();
      seen.push({ what: `${r.method()} ${new URL(r.url()).pathname}`, body: r.postData(), code: r.headers().authorization });
      if (down) return route.abort();
      const response = await handle(new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.postData() || undefined }), server);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push('console: ' + m.text()));
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

  const p = await visitor();
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.getByText('Sample data added').waitFor();
  const row = p.getByRole('link', { name: /^Public recipes/ });
  const statistics = async () => { await p.goto(BASE + '/#/statistics'); await p.getByRole('heading', { name: 'Statistics', level: 1 }).waitFor(); await p.getByRole('heading', { name: 'Averages' }).waitFor(); };
  const stats = async () => (await p.locator('.stats dd, .stats .stat-value').allTextContents()).join('|');
  const recipe = p.locator('.card .library-row');
  await statistics();
  ok((await row.count()) === 0, 'with no public links, Statistics has no Public recipes');

  // A link with a preview isn't counted
  await p.goto(BASE + '/#/more'); await p.getByRole('region', { name: 'BrewHive Cloud Sharing' }).getByRole('button', { name: /BrewHive Cloud Sharing/ }).click().catch(() => {});
  await p.getByRole('switch', { name: 'BrewHive Cloud Sharing', exact: true }).click();
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click(); await p.locator('.hero-sub').waitFor();
  const recipePage = p.url();
  const s = sharing(p);
  const sheet = p.getByRole('dialog', { name: /^Share / });
  const share = async () => { await p.goto(recipePage); await p.getByRole('button', { name: 'Share recipe' }).first().click(); await s.tab('Link').click(); };
  const close = async () => { await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' }); };
  await share(); await sheet.getByRole('radio', { name: 'Link with a preview' }).click();
  await sheet.getByRole('button', { name: 'Copy short link' }).click(); await sheet.getByRole('img', { name: /^QR code for/ }).waitFor();
  const id = (await flat(p.locator('.cloud-link'))).slice(-8);
  await close();
  const w = await visitor();
  await w.goto(`${publicAddress}/r/${id}`);
  await statistics(); const before = seen.length;
  ok((await until(async () => (await row.count()) === 1)) && seen.length === before, 'with one, it does, and asks the server for nothing yet');
  await row.click();
  ok(await until(async () => (await p.getByText('None of your recipes are in Public Recipes.').count()) === 1), 'opened, a link that only has a preview has no counts');

  // Listed, then viewed and added
  await share(); await sheet.getByRole('radio', { name: 'Public recipe' }).click(); await sheet.getByRole('button', { name: /^List it/ }).click();
  await p.getByText('It’s in Public Recipes, where anyone can find it').waitFor(); await close();
  await p.goto(BASE + '/#/statistics/public');
  ok(await until(async () => /Bramble Melomel ?0 views ?Not added by anyone yet/.test(await flat(recipe))), 'listed, it starts from zero');
  await w.goto(`${publicAddress}/r/${id}`);
  await handle(new Request(`${publicAddress}/r/${id}`, { headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' } }), server);
  await w.getByRole('link', { name: 'Add to BrewHive' }).click();
  await w.getByRole('button', { name: 'Add to my recipes' }).click(); await w.getByRole('button', { name: 'Make it mine' }).waitFor();
  const adds = () => seen.filter((x) => x.what === `POST /links/${id}/added`);
  ok((await until(() => adds().length === 1)) && !adds()[0].body, 'adding it from its page says so to the server, with only which recipe it was');
  const app = await visitor();
  await app.goto(BASE + '/#/recipes/public'); await app.locator('.item-list a').click();
  down = true; // the count can't arrive
  await app.getByRole('button', { name: 'Add to my recipes' }).click(); await app.getByRole('button', { name: 'Make it mine' }).waitFor();
  ok(await until(() => adds().length === 2), 'with the server gone, a recipe is still added');
  down = false;
  const pasted = await visitor();
  await pasted.goto(BASE + '/#/recipes/import'); await pasted.getByLabel('Or paste a link').fill(`${publicAddress}/r/${id}`); await pasted.getByRole('button', { name: 'Open the recipe' }).click();
  await pasted.getByRole('button', { name: 'Add to my recipes' }).click(); await pasted.getByRole('button', { name: 'Make it mine' }).waitFor();
  ok(await until(() => adds().length === 3), 'one pasted into Import counts too');

  await statistics(); await row.click();
  ok(await until(async () => /Bramble Melomel ?3 views ?Added to BrewHive 2 times/.test(await flat(recipe))), 'its owner sees the views from the web and the app without the chat’s preview, and the adds that arrived');
  ok(/Listed ?1|1 ?Listed/.test(await flat(p.locator('.stats'))) && /3 ?Views|Views ?3/.test(await flat(p.locator('.stats'))) && /2 ?Times added|Times added ?2/.test(await flat(p.locator('.stats'))), 'with the totals');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
  await p.screenshot({ path: `${out}/publicstats.png`, fullPage: true });
  await recipe.click();
  ok(await until(() => p.url() === recipePage), 'and a tap goes to the recipe');

  // Likes: one for each device, taken back and given again, and sorted by
  const like = (at) => at.getByRole('button', { name: /^Like, / });
  const liked = async (at, n, on) => (await until(async () => (await like(at).getAttribute('aria-label')) === `Like, ${n} like${n === 1 ? '' : 's'}` && (await like(at).getAttribute('aria-pressed')) === String(on)));
  const sent = () => seen.filter((x) => /^(POST|DELETE) .*\/like$/.test(x.what));
  await app.goto(BASE + '/#/recipes/public'); await app.locator('.item-list a').click(); await like(app).waitFor();
  ok(sent().length === 0 && (await liked(app, 0, false)), 'a public recipe can be liked, and opening it sends no like');
  await like(app).click();
  ok((await liked(app, 1, true)) && /^Bearer [\w-]{22}$/.test(sent()[0].code) && !sent()[0].body, 'a tap likes it, sending only a code');
  await app.screenshot({ path: `${out}/publicstats-like.png` });
  await app.reload(); await like(app).waitFor();
  ok(await liked(app, 1, true), 'it still says so when the page is opened again');
  await like(app).click(); ok(await liked(app, 0, false), 'another tap takes it back');
  down = true; await like(app).click(); await app.getByText('can’t be reached').waitFor();
  ok(await liked(app, 0, false), 'with the server gone it isn’t liked, and says why');
  down = false; await like(app).click();
  ok((await liked(app, 1, true)) && new Set(sent().map((x) => x.code)).size === 1, 'liked again, with the code it had');
  await w.goto(`${publicAddress}/r/${id}`);
  ok(/1 like · Like it in BrewHive/.test(await flat(w.locator('main'))), 'its web page shows the likes, and points to the app');
  await w.getByRole('link', { name: 'Like it in BrewHive' }).click(); await like(w).waitFor(); await like(w).click();
  ok((await liked(w, 2, true)) && new Set(sent().map((x) => x.code)).size === 2, 'which opens where another person can like it');
  await app.goto(BASE + '/#/recipes/public'); await app.getByLabel('Sort').selectOption('liked');
  ok((await until(async () => (await app.locator('.item-list').getByRole('img', { name: '2 likes' }).count()) === 1)) && (await until(() => seen.some((x) => x.what === 'GET /recipes.json'))), 'the list shows them, and sorts by Most liked');
  await p.goto(`${BASE}/#/s/${id}`); await p.getByText('This is your own recipe').waitFor();
  ok((await p.locator('.topbar').getByRole('img', { name: '2 likes' }).count()) === 1 && (await like(p).count()) === 0, 'your own shows its likes, with no button');
  ok(/ · v\d/.test(await flat(p.locator('.hero-sub'))) && (await p.locator('.hero .version-tag').count()) === 0, 'and its version is on the line under the book');
  await statistics(); await row.click();
  ok(await until(async () => /2 likes/.test(await flat(recipe)) && /Likes ?2|2 ?Likes/.test(await flat(p.locator('.stats')))), 'and Statistics has them');

  // No server, off the list, deleted
  await p.goto(recipePage); down = true; await p.goto(BASE + '/#/statistics/public');
  ok(await until(async () => /can’t be reached/.test(await flat(p.getByRole('alert')))), 'with no server, it says that');
  down = false; await p.getByRole('button', { name: 'Try again' }).click();
  ok(await until(async () => (await recipe.count()) === 1), 'and tries again');
  await share(); await sheet.getByRole('radio', { name: 'Link with a preview' }).click(); await p.getByText('Taken off Public Recipes').waitFor(); await close();
  await w.goto(`${publicAddress}/r/${id}`); await p.goto(BASE + '/#/statistics/public');
  ok(await until(async () => /\d+ views ?Added to BrewHive 2 times · 2 likes · off the list now/.test(await flat(recipe))), 'off the list, it keeps its counts and gets no more');
  await server.store.remove(id); await statistics(); await row.click();
  ok(await until(async () => (await p.getByText('None of your recipes are in Public Recipes.').count()) === 1), 'and one that was deleted has none');
  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
