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
// BrewHive Cloud Sharing: off until switched on in More, then an encrypted short link and QR code from
// Share, opening it as someone else, the list on the recipe, deleting it, and what's said when a link
// is gone, there's no internet or the server says no. Then a link with a preview: the shorter link, its page as
// people and chats see it, reporting it, and deleting it. Then Public Recipes: listing, the filter,
// finding a recipe on the web and in the app, and what reports do. The server is the real one (server/src), answering
// for its addresses here, with its database in memory.
(async () => {
  const src = (f) => import(pathToFileURL(path.join(__dirname, '..', f)).href);
  const { handle } = await src('server/src/links.ts');
  const { sqliteStore } = await src('server/src/node.ts');
  const { cloudConfig } = await src('src/lib/cloudAddress.ts');
  const { address: cloud, publicAddress } = cloudConfig(process.env);
  const store = sqliteStore();
  const seen = [];
  let answer = null; // set to answer for the server
  const told = []; // what whoever runs the server hears
  let from = '203.0.113.1'; // the visitor's address
  const server = { store, secret: 'for the check', tell: async (message, look) => { told.push({ message, look }); } };
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  const visitor = async (welcome = false) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', acceptDownloads: true, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
    if (welcome) await ctx.addInitScript(() => { window.__brewhiveWelcome = true; });
    for (const at of new Set([cloud, publicAddress])) await ctx.route(at + '/**', async (route) => {
      const r = route.request();
      seen.push({ method: r.method(), url: r.url(), body: r.postData() || '' });
      if (answer) return answer(route);
      let response = await handle(new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.postData() || undefined }), server, from);
      // A redirect wouldn't come back through here, so it's followed for the page.
      if (response.status === 303) response = await handle(new Request(new URL(response.headers.get('location'), r.url())), server, from);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push('console: ' + m.text()));
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const has = (p, text) => until(async () => (await p.getByText(text).count()) > 0);
  const sent = () => seen.filter((s) => s.method === 'POST');

  const p = await visitor();
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  const openBramble = async () => { await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click(); await p.locator('.hero-sub').waitFor(); };
  const s = sharing(p);
  const share = async (what = 'Share recipe') => { await p.getByRole('button', { name: what }).first().click(); await s.tab('Link').click(); };
  const sheet = p.getByRole('dialog', { name: /^Share / });
  const closeShare = async () => { await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' }); };
  const copyShort = sheet.getByRole('button', { name: 'Copy short link' });
  const reach = (name) => sheet.getByRole('radio', { name });
  const picked = async () => ((await sheet.locator('[role=radio][aria-checked=true] strong').allTextContents()).join());
  const isPicked = (name) => until(async () => (await picked()) === name);
  const listed = async () => (await store.search({ words: [], sort: 'newest', page: 0 })).recipes.length;
  const qr = sheet.getByRole('img', { name: /^QR code for/ });
  const clip = () => p.evaluate(() => navigator.clipboard.readText());
  const text = () => p.locator('#share-text').inputValue();
  const more = async () => { await p.goto(BASE + '/#/more'); await p.getByRole('region', { name: 'BrewHive Cloud Sharing' }).waitFor(); };
  const card = p.getByRole('region', { name: 'BrewHive Cloud Sharing' });
  const toggle = p.getByRole('switch', { name: 'BrewHive Cloud Sharing', exact: true });

  // Public Recipes is open to everyone, and loads when it's opened
  await p.goto(BASE + '/#/recipes'); await p.getByRole('link', { name: 'Public recipes' }).waitFor(); await p.waitForTimeout(300);
  ok(seen.length === 0, 'with it off, Recipes has Public recipes, and asks the server for nothing');
  await p.getByRole('link', { name: 'Public recipes' }).click();
  ok(await until(async () => (await p.getByText('Nothing is listed yet').count()) === 1) && (await p.getByText(/turn on BrewHive Cloud Sharing in More, then share a recipe and pick Public recipe/).count()) === 1, 'opened, it says how to list one');
  ok(seen.length > 0 && seen.every((r) => r.method === 'GET' && new URL(r.url).pathname === '/recipes.json'), 'and only asks for the list');
  await p.screenshot({ path: `${out}/cloudlinks-public-off.png` });
  seen.length = 0;

  // Off to start: Share has nothing of it
  await openBramble(); await share();
  ok((await sheet.getByRole('button', { name: 'Copy link', exact: true }).count()) === 1 && (await copyShort.count()) + (await sheet.getByRole('radio').count()) === 0, 'off until turned on: Share copies the long link');
  ok(/For short links, QR codes and listing it in Public Recipes, turn on BrewHive Cloud Sharing in More/.test(await flat(sheet)), 'and says what turning it on adds, listing included');
  await p.evaluate(() => localStorage.removeItem('brewhive.card-folded.cloud-sharing'));
  await sheet.getByRole('button', { name: 'BrewHive Cloud Sharing' }).click();
  ok(await until(async () => (await toggle.count()) === 1), 'and a line there goes to its switch in More');
  await p.evaluate(() => localStorage.setItem('brewhive.card-folded.cloud-sharing', '0'));
  await more();
  ok((await toggle.getAttribute('aria-checked')) === 'false' && /Off ?Turn on to make free, encrypted short links and QR codes for your recipes\. You can also list a recipe in Public Recipes, and only the ones you choose are listed\. Without it on, you can still share with long links, pictures, captions and files\./.test(await flat(card)), 'More has the switch, off, and says what it does');
  await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/cloudlinks-more.png` });
  await toggle.click();
  ok(await until(async () => /On ?Links you copy.*Only a recipe you copy or share a link for is sent\. Everything else stays on this device/.test(await flat(card))), 'on, it says only recipes you copy or share a link for are sent');
  ok(await has(p, /short links don’t back it up/), 'and Backups says links aren’t a backup');
  await p.getByRole('button', { name: 'Simple' }).click();
  ok((await toggle.count()) === 1, 'it’s in Simple too');
  await p.getByRole('button', { name: 'Advanced' }).click();

  // Making one
  await openBramble(); await share();
  ok(/Ingredients and steps, without (notes or )?your name\./.test(await flat(s.row)), 'Share says what goes along');
  ok((await sheet.getByRole('radio').count()) === 3 && (await picked()) === 'Private link' && /Encrypted\. Anyone with the link can open it, but chats can’t show a preview\./.test(await flat(sheet)), 'and that it’s encrypted, with Private link picked to start');
  ok((await sheet.getByRole('button', { name: /long link/ }).count()) === 0, 'with no long link on offer');
  await p.waitForTimeout(300);
  ok(seen.length === 0, 'nothing is sent until you make one');
  await p.screenshot({ path: `${out}/cloudlinks-before.png` });
  await copyShort.click();
  await qr.waitFor();
  ok(await until(async () => /^https:\/\/brewhive\.app\/r\/#[\w-]{22}$/.test(await clip())), 'one tap makes a short link and copies it');
  const link = await clip();
  const secret = link.split('#')[1];
  ok((await flat(sheet.locator('.cloud-link'))) === link.slice(8), `then it shows the link, ${link.length} characters, with its QR code`);
  await p.screenshot({ path: `${out}/cloudlinks-made.png` });
  const post = sent()[0];
  ok(sent().length === 1 && !post.body.includes(secret) && !/Bramble|honey/i.test(post.body + Buffer.from(JSON.parse(post.body).data, 'base64url').toString('latin1')), 'what’s sent has neither the recipe in the clear nor the link that opens it');
  const [d] = await Promise.all([p.waitForEvent('download'), sheet.getByRole('button', { name: 'Save QR code' }).click()]);
  await d.saveAs(`${out}/cloudlinks-qr.png`);
  ok(d.suggestedFilename() === 'bramble-melomel-qr.png', 'Save QR code saves it as a picture');
  await copyShort.click(); await p.waitForTimeout(200);
  ok((await clip()) === link && sent().length === 1, 'copied again, it’s the same one');
  await s.to('Messages');
  ok(await until(async () => (await text()).includes(link)), 'Post has it in its text');

  // Other choices are a link of their own, which Post makes as it's copied
  await s.flip('Steps');
  ok(await until(async () => /https:\/\/brewhive\.app\/r\/#•{22}/.test(await text())) && !(await text()).includes('/app/#/r/') && /Its encrypted short link is made when you copy or share/.test(await flat(sheet)), 'with other choices, Post shows where the short link goes, and says when it’s made');
  await sheet.locator('.share-pending').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/cloudlinks-post.png` });
  await p.evaluate(() => { const box = document.querySelector('#share-text'); box.focus(); box.select(); });
  await p.keyboard.press('ControlOrMeta+c');
  ok(await until(async () => { const t = await clip(); return t.includes('/app/#/r/') && !t.includes('•'); }) && sent().length === 1, 'text copied by hand has the long link, so it always works');
  await p.evaluate(() => navigator.clipboard.writeText('before'));
  answer = (route) => route.abort();
  await sheet.getByRole('button', { name: 'Copy as text' }).click();
  ok(await until(async () => /can’t be reached/.test(await flat(sheet.getByRole('alert')))) && (await clip()) === 'before', 'if it can’t be made, Post says so and copies nothing');
  await sheet.getByRole('alert').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/cloudlinks-post-problem.png` });
  await sheet.getByRole('button', { name: 'Use the long link instead' }).click();
  ok(await until(async () => (await text()).includes('/app/#/r/')) && (await sheet.getByRole('alert').count()) === 0, 'and offers the long link');
  answer = null;
  await closeShare();

  // Someone new opens it
  const q = await visitor(true);
  await q.goto(BASE + `/#/s/${secret}`);
  ok(await until(async () => (await q.getByRole('heading', { name: 'Bramble Melomel' }).count()) === 1 && (await q.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'someone else opens it to the recipe, with their Cloud switch off');
  ok((await q.getByText('New here?').count()) === 1, 'before any welcome');
  await q.goto('about:blank'); await q.goto(BASE + `/#${secret}`);
  ok(await until(async () => (await q.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'the secret on its own, as the site’s service worker sends it, opens it too');
  const r = await visitor();
  await r.goto(BASE + '/#/recipes/import');
  await r.getByLabel('Or paste a link').fill(`Try this: ${link}. So good!`);
  await r.getByRole('button', { name: 'Open the recipe' }).click();
  await r.getByRole('button', { name: 'Add to my recipes' }).click();
  ok(await until(async () => (await r.getByRole('button', { name: 'Make it mine' }).count()) === 1), 'pasted into Import, it adds the recipe');
  ok((await r.getByText('BrewHive Cloud Sharing').count()) === 0, 'which has no links of its own');

  // The server says no
  await openBramble(); await share(); await s.flip('Steps');
  const tryMaking = async (re, m) => { await sheet.getByRole('button', { name: /^(Copy short link|Try again)$/ }).click(); ok(await until(async () => re.test(await flat(sheet.getByRole('alert')))), m); };
  const says = (status, error) => (route) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify({ error }) });
  answer = says(429, 'fast'); await tryMaking(/a lot of short links at once/, 'too many at once says to wait');
  answer = says(503, 'full'); await tryMaking(/all the short links it can today/, 'a full day says so, and that the long link still works');
  answer = (route) => route.abort(); await tryMaking(/can’t be reached/, 'and a server that can’t be reached');
  answer = null;
  await p.screenshot({ path: `${out}/cloudlinks-problem.png` });
  await sheet.getByRole('button', { name: 'Copy a long link' }).click();
  ok(await until(async () => (await clip()).startsWith('https://brewhive.app/app/#/r/')), 'only then is there a long link to copy');
  await s.to('Messages');
  const soFar = sent().length;
  await sheet.getByRole('button', { name: 'Copy as text' }).click();
  ok(await until(async () => /Add this recipe to BrewHive: https:\/\/brewhive\.app\/r\/#[\w-]{22}\n/.test(await clip())) && sent().length === soFar + 1, 'with the server back, Copy as text in Post makes the link and copies the text with it');
  await closeShare();

  // The list on the recipe
  const row = p.getByRole('button', { name: /BrewHive Cloud Sharing/ });
  ok(await until(async () => /2 short links/.test(await flat(row))), 'the recipe has a row with its 2 links');
  await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: `${out}/cloudlinks-row.png` });
  await row.click();
  const list = p.getByRole('dialog', { name: 'BrewHive Cloud Sharing' });
  ok((await list.locator('li').count()) === 2 && /v\d+, encrypted ?Made [A-Z][a-z]{2} \d+/.test(await flat(list.locator('li').first())), 'which lists them, with the version and the day');
  await p.screenshot({ path: `${out}/cloudlinks-list.png` });
  await list.getByRole('button', { name: 'QR code' }).last().click();
  ok(/brewhive\.app\/r\/#/.test(await flat(p.locator('.cloud-link'))) && (await flat(p.locator('.cloud-link'))).endsWith(secret), 'QR code shows a link again');
  await p.getByRole('dialog', { name: 'Short link', exact: true }).getByRole('button', { name: 'Close' }).click();

  // Switched off with links out there
  await more();
  const mine = card.getByRole('listitem');
  ok(await until(async () => (await mine.count()) === 1 && /^Bramble Melomel ?Recipe · 2 links ?Links$/.test(await flat(mine))), 'More lists the recipe with its links');
  await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/cloudlinks-more-links.png` });
  await mine.getByRole('link', { name: 'Bramble Melomel' }).click();
  ok(await until(async () => /#\/recipes\/[^/?]+$/.test(p.url()) && (await row.count()) === 1), 'its name goes to the recipe');
  await more(); await toggle.click();
  ok(await until(async () => /Off ?Your links keep working, and you can still see or delete them here\. Turn on to make new ones\./.test(await flat(card))), 'switched off, More says the links keep working');
  await card.getByRole('button', { name: 'Links for Bramble Melomel' }).click();
  const theirList = p.getByRole('dialog', { name: 'Bramble Melomel', exact: true });
  ok((await theirList.locator('li').count()) === 2 && (await theirList.getByRole('button', { name: 'Delete' }).count()) === 2, 'and they’re still there, each with Delete');
  await p.screenshot({ path: `${out}/cloudlinks-more-sheet.png` });
  await theirList.getByRole('button', { name: 'Open the recipe' }).click();
  ok(await until(async () => /#\/recipes\/[^/?]+$/.test(p.url()) && (await theirList.count()) === 0), 'with a way to the recipe');
  // Folded, one line says how it is, and it stays folded
  await more(); await card.getByRole('button', { name: 'BrewHive Cloud Sharing', expanded: true }).click();
  ok(await until(async () => /Off · 2 short links$/.test(await flat(card)) && (await toggle.count()) === 0), 'folded, the card says it’s off and how many links there are');
  await p.reload(); await more();
  ok((await toggle.count()) === 0, 'and stays folded');
  await card.getByRole('button', { name: 'BrewHive Cloud Sharing', expanded: false }).click();
  await openBramble();
  ok((await row.count()) === 0, 'and the recipe’s row is gone');
  await p.getByRole('button', { name: 'Delete', exact: true }).click();
  ok(await has(p, /Its 2 short links keep working, and can’t be deleted afterwards/), 'deleting the recipe warns that its links stay');
  await p.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await more(); await toggle.click();

  // Deleting one
  await openBramble(); await row.click();
  await list.getByRole('button', { name: 'Delete' }).last().click();
  const ask = p.getByRole('dialog', { name: 'Delete this short link?' });
  await p.screenshot({ path: `${out}/cloudlinks-delete.png` });
  answer = (route) => route.abort();
  await ask.getByRole('button', { name: 'Delete link' }).click();
  ok(await until(async () => /can’t be reached/.test(await flat(ask.getByRole('alert')))) && (await list.locator('li').count()) === 2, 'if it can’t be deleted now, it says so and stays in the list');
  answer = null;
  await ask.getByRole('button', { name: 'Delete link' }).click();
  ok(await until(async () => (await ask.count()) === 0 && (await list.locator('li').count()) === 1), 'deleted, it leaves the list');
  const gone = await visitor();
  await gone.goto(BASE + `/#/s/${secret}`);
  ok(await until(async () => /This link doesn’t open a recipe ?It may have been deleted, or part of it is missing/.test(await flat(gone.getByRole('alert')))), 'and stops working for everyone');
  await gone.screenshot({ path: `${out}/cloudlinks-gone.png` });
  const asked = seen.length;
  await gone.goto(BASE + `/#/s/${secret.slice(0, 15)}`);
  ok(await until(async () => /This link doesn’t open a recipe/.test(await flat(gone.getByRole('alert')))) && seen.length === asked, 'a link cut short says the same, without asking the server');
  ok(await until(async () => (await r.getByRole('button', { name: 'Make it mine' }).count()) === 1), 'whoever added the recipe keeps it');

  // No internet
  const left = await p.evaluate(async () => { const db = await new Promise((res) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => res(o.result); }); const all = await new Promise((res) => { const g = db.transaction('recipes').objectStore('recipes').getAll(); g.onsuccess = () => res(g.result); }); db.close(); return all.flatMap((x) => x.shortLinks || [])[0].secret; });
  await gone.goto(BASE + '/#/recipes'); await gone.context().setOffline(true);
  answer = (route) => route.abort();
  await gone.evaluate((s) => { location.hash = '#/s/' + s; }, left);
  ok(await until(async () => /You’re offline ?A short link needs the internet/.test(await flat(gone.getByRole('alert')))), 'offline, it says a short link needs the internet');
  await gone.screenshot({ path: `${out}/cloudlinks-offline.png` });
  await gone.context().setOffline(false); answer = null;
  await gone.getByRole('button', { name: 'Try again' }).click();
  ok(await until(async () => (await gone.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'and Try again fetches it once you’re back');

  // A batch has them too
  await p.goto(BASE + '/#/'); await p.locator('.shelf-item').first().click(); await p.locator('.hero').waitFor();
  await share(/^Share/); await s.to('Email');
  await sheet.getByRole('button', { name: 'Copy card for email' }).click();
  ok(await until(() => p.evaluate(async () => { const [item] = await navigator.clipboard.read(); return item.types.includes('text/html') && /href="https:\/\/brewhive\.app\/r\/#[\w-]{22}"/.test(await (await item.getType('text/html')).text()); })), 'a batch’s card for an email gets a short link as it’s copied');
  await closeShare();
  ok(await until(async () => /1 short link$/.test(await flat(row))), 'which is listed on the batch');
  const made = sent().length;
  await share(/^Share/);
  ok(await until(async () => (await qr.count()) === 1) && sent().length === made, 'and shared again as it was, it’s the same link');
  await closeShare();

  // Made public
  await openBramble(); await share(); await s.to('Discord');
  ok(await until(async () => /\(<https:\/\/brewhive\.app\/[^>]+>\)/.test(await text())), 'Discord’s text has no preview for a link that has none to show');
  await s.tab('Link').click();
  await reach('Link with a preview').click();
  ok((await picked()) === 'Link with a preview' && /Not encrypted, so chats can show its icon, name and ABV\. Only people with the link can find it\./.test(await flat(sheet)), 'Link with a preview says what changes');
  const before = seen.length;
  await p.screenshot({ path: `${out}/cloudlinks-public.png` });
  ok(seen.length === before && (await qr.count()) === 0, 'and sends nothing by itself');
  answer = (route) => route.abort(); await tryMaking(/can’t be reached/, 'if it can’t be made, it says so');
  answer = null;
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await until(async () => (await clip()).startsWith(publicAddress));
  const open = await clip();
  ok(open.startsWith(publicAddress + '/r/') && /\/r\/[A-Za-z2-9]{8}$/.test(open), `a link with a preview, ${open.length} characters`);
  await p.screenshot({ path: `${out}/cloudlinks-public-made.png` });
  await s.tab('Post').click();
  ok(await until(async () => (await text()).includes(`: ${open}\n`)), 'the text for Discord has it bare, so Discord shows its preview');
  await closeShare(); await share();
  ok((await isPicked('Link with a preview')) && (await flat(sheet.locator('.cloud-link'))) === open.slice(8), 'opened again, Share shows the newest link');
  await reach('Private link').click();
  ok(await until(async () => (await qr.count()) === 0 && (await copyShort.count()) === 1), 'and with Private link picked, that one isn’t shown');
  await closeShare();

  // Its page, for someone without BrewHive
  const w = await visitor();
  await w.goto(open);
  ok((await w.getByRole('heading', { name: 'Bramble Melomel' }).count()) === 1 && (await w.getByText('Clover honey').count()) > 0 && (await w.locator('ol li').count()) > 0, 'it opens as a page with the ingredients and steps');
  const meta = (name) => w.locator(`meta[property="og:${name}"]`).getAttribute('content');
  ok((await meta('title')) === 'Bramble Melomel' && /^\d+(\.\d)?% ABV · Mead · Melomel/.test(await meta('description')), 'and has the name and ABV for chat previews');
  // The page's book is the app's own drawing, and chats get a picture of it.
  const shapes = (svg) => svg.evaluate((el) => [...el.querySelectorAll('rect, circle, path')].filter((x) => !x.closest('defs')).map((x) => ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'd', 'fill', 'opacity'].map((a) => x.getAttribute(a) ?? '').join(' ')));
  const inApp = await shapes(p.locator('.hero svg.vessel').first());
  const onPage = await shapes(w.locator('.top svg').first());
  ok(onPage.length > 8 && inApp.join('|') === onPage.join('|'), 'its book is drawn as the app draws it, with the icon and color');
  const chat = await w.context().newPage();
  const picture = await chat.goto(await meta('image'));
  ok(/\/book\/blackberry\/[0-9a-f]{6}\.png$/.test(await meta('image')) && picture.status() === 200 && (await chat.locator('img').evaluate((i) => i.naturalWidth)) === 400, 'and chats get a picture of it');
  await chat.screenshot({ path: `${out}/cloudlinks-chat-picture.png` }); await chat.close();
  const wide = () => w.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok((await wide()) <= 0, 'nothing scrolls sideways on a phone');
  await w.screenshot({ path: `${out}/cloudlinks-page.png`, fullPage: true });
  await w.emulateMedia({ colorScheme: 'dark' }); await w.screenshot({ path: `${out}/cloudlinks-page-dark.png`, fullPage: true }); await w.emulateMedia({ colorScheme: 'light' });
  const add = await w.getByRole('link', { name: 'Add to BrewHive' }).getAttribute('href');
  await w.getByRole('link', { name: 'Report this recipe' }).click();
  await w.screenshot({ path: `${out}/cloudlinks-report.png`, fullPage: true });
  await w.getByLabel('It’s spam, or not a recipe').check(); await w.getByRole('button', { name: 'Send report' }).click();
  ok(await until(async () => (await w.getByRole('heading', { name: 'Thanks for telling us' }).count()) === 1), 'it can be reported from there');
  await w.goto(BASE + '/' + add.slice(add.indexOf('#')));
  ok(await until(async () => (await w.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'its button opens the recipe in BrewHive');
  await w.goto(BASE + '/#/recipes/import'); await w.getByLabel('Or paste a link').fill(`Look: ${open}`); await w.getByRole('button', { name: 'Open the recipe' }).click();
  ok(await until(async () => (await w.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'and so does pasting it into Import');

  // Deleting it
  await row.click();
  ok(/v\d+, shows a preview ?Made/.test(await flat(list.locator('li').first())), 'the list says it shows a preview');
  await list.getByRole('button', { name: 'Delete' }).first().click();
  ok(/Chats may keep showing a preview they already made/.test(await flat(ask)), 'deleting it says what chats may keep');
  await ask.getByRole('button', { name: 'Delete link' }).click();
  await until(async () => (await ask.count()) === 0);
  const after = await w.goto(open);
  ok(after.status() === 404 && (await w.getByText('This link doesn’t open a recipe').count()) === 1, 'and its page is gone');
  await w.goto(BASE + '/#/recipes/import'); await w.getByLabel('Or paste a link').fill(open); await w.getByRole('button', { name: 'Open the recipe' }).click();
  ok(await until(async () => /This link doesn’t open a recipe\. It may have been deleted/.test(await flat(w.getByRole('alert')))), 'Import says so too');

  // Public Recipes: listed only when it's picked and the button is tapped
  await openBramble(); await share();
  const listBtn = sheet.getByRole('button', { name: 'List it and copy the link' });
  const upToList = seen.length;
  await reach('Public recipe').click();
  ok((await picked()) === 'Public recipe' && (await listBtn.count()) === 1 && (await sheet.getByRole('button', { name: 'QR code' }).count()) === 0 && /Nothing is sent or listed until you tap List it\./.test(await flat(sheet)), 'Public recipe has a button that says it lists it');
  await p.waitForTimeout(300);
  ok(seen.length === upToList && (await listed()) === 0, 'and picking it sends and lists nothing');
  await p.screenshot({ path: `${out}/cloudlinks-listing.png` });
  answer = (route) => route.abort(); await listBtn.click();
  ok(await until(async () => /can’t be reached/.test(await flat(sheet.getByRole('alert'))) && (await sheet.getByRole('button', { name: 'Try again' }).count()) === 1), 'if its link can’t be made, it says why');
  answer = null; await sheet.getByRole('button', { name: 'Try again' }).click();
  ok((await until(async () => (await listed()) === 1)) && (await until(async () => (await qr.count()) === 1)) && (await until(async () => (await clip()).startsWith(publicAddress + '/r/'))), 'one tap makes its link, copies it and lists the recipe');
  ok(await until(async () => /It’s in Public Recipes, where anyone can find it\. Pick another option to take it off\./.test(await flat(sheet))) && (await p.getByText('Added to Public Recipes').count()) === 1, 'and Share says so');
  await p.screenshot({ path: `${out}/cloudlinks-listed-share.png` });
  const listedId = (await flat(p.locator('.cloud-link'))).slice(-8);
  await closeShare(); await share();
  ok(await isPicked('Public recipe'), 'opened again, it’s still a public recipe');
  answer = (route) => route.abort(); await reach('Private link').click();
  ok(await until(async () => /can’t be reached/.test(await flat(sheet.getByRole('alert')))) && (await picked()) === 'Public recipe' && (await listed()) === 1, 'if it can’t be taken off, it still says it’s listed');
  answer = null; await reach('Private link').click();
  ok((await until(async () => (await listed()) === 0)) && (await isPicked('Private link')) && (await until(async () => (await p.getByText('Taken off Public Recipes').count()) === 1)), 'picking Private link takes it off right away');
  await reach('Link with a preview').click();
  ok(await until(async () => (await flat(p.locator('.cloud-link'))).endsWith(listedId)) && (await isPicked('Link with a preview')), 'and its link stays, with a preview');
  await s.flip('Steps'); await s.flip('Steps'); await qr.waitFor(); await p.waitForTimeout(300);
  ok((await listed()) === 0 && (await picked()) === 'Link with a preview', 'and it stays off when its choices come back');
  await reach('Public recipe').click();
  answer = says(422, 'thin'); await listBtn.click();
  ok(await until(async () => /It needs a little more to be listed ?Add at least two ingredients with amounts, and a step/.test(await flat(sheet.getByRole('alert')))) && (await listBtn.count()) === 1 && /It isn’t listed\. Its link works\./.test(await flat(sheet)), 'one that can’t be listed says what to change, and that its link still works');
  await sheet.getByRole('alert').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/cloudlinks-refused.png` });
  answer = null;
  await closeShare();
  await row.click();
  const line = list.locator('.cloud-listing').first();
  ok(await until(async () => /Not in Public Recipes ?List it/.test(await flat(line))), 'the list of links says it isn’t listed');
  await line.getByRole('button', { name: 'List it' }).click();
  ok(await until(async () => /In Public Recipes ?Take off the list/.test(await flat(line))), 'and can list it');
  await p.screenshot({ path: `${out}/cloudlinks-listed.png` });
  await list.getByRole('button', { name: 'Close' }).click();

  // A batch has its own recipe to list, or no steps to list, so it isn't offered
  const batch = async (name) => { await p.goto(BASE + '/#/batches'); await p.locator('.shelf-item', { hasText: name }).first().click(); await p.getByRole('button', { name: 'Share batch' }).first().waitFor(); };
  await batch('Winter Spice'); await share('Share batch');
  ok((await sheet.getByRole('radio').locator('strong').allTextContents()).join() === 'Private link,Link with a preview', 'a batch has no Public recipe to pick');
  await reach('Link with a preview').click(); await copyShort.click(); await qr.waitFor(); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/cloudlinks-batch.png` });
  await closeShare(); await row.click();
  ok((await list.locator('li').count()) === 1 && /Shows a preview/.test(await flat(list)) && (await list.getByRole('button', { name: 'List it' }).count()) === 0, 'nor List it in its list of links');
  await list.getByRole('button', { name: 'Close' }).click();
  // One listed before this was so can still come off
  await batch('Bramble Melomel #2'); await share('Share batch');
  ok(/Ingredients and its recipe’s steps, without/.test(await flat(s.row)) && (await s.offers('Steps from its recipe')), 'a batch from a recipe says its steps are the recipe’s');
  await reach('Link with a preview').click(); await copyShort.click(); await qr.waitFor();
  const batchId = (await flat(p.locator('.cloud-link'))).slice(-8);
  const deleteCode = await p.evaluate((id) => new Promise((done, fail) => {
    const open = indexedDB.open('brewhive');
    open.onerror = fail;
    open.onsuccess = () => { const all = open.result.transaction('batches').objectStore('batches').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.flatMap((x) => x.shortLinks ?? []).find((l) => l.secret === id).deleteCode); }; };
  }), batchId);
  const before2 = await listed();
  const put = await handle(new Request(`${publicAddress}/list/${batchId}`, { method: 'POST', headers: { Authorization: `Bearer ${deleteCode}` } }), server);
  await closeShare(); await share('Share batch');
  ok(put.status === 200 && (await listed()) === before2 + 1 && (await isPicked('Public recipe')), 'a batch that was already listed says so');
  await reach('Link with a preview').click();
  ok((await until(async () => (await listed()) === before2)) && (await until(async () => (await sheet.getByRole('radio').count()) === 2)), 'and can be taken off');
  await closeShare();

  // More lists batches too, and a batch goes from there once its last link is deleted
  await more();
  const spice = card.getByRole('listitem').filter({ hasText: 'Winter Spice' });
  ok(await until(async () => /^Winter Spice ?Batch · 1 link ?Links$/.test(await flat(spice))), 'More lists a batch with its link');
  await spice.getByRole('button').click();
  await p.getByRole('dialog', { name: 'Winter Spice', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await ask.getByRole('button', { name: 'Delete link' }).click();
  ok(await until(async () => (await p.getByRole('dialog').count()) === 0 && (await spice.count()) === 0), 'and with its last link deleted, it leaves the list');

  // The page, with a few more on it
  const { encodeShared, decodeShared } = await src('src/lib/recipeShare.ts');
  const { sha256 } = await src('src/lib/shortLink.ts');
  const theirs = await decodeShared((await store.get(listedId)).data);
  const others = [['Orchard Cyser', 'apple', '#d9a441', 'mead', 'Sam'], ['Strawberry Session', 'strawberry', '#e2606a', 'mead'], ['Lemon Pyment', 'lemon', '#ecd35a', 'mead', 'Ash'], ['Backyard Cider', 'apple', '#7fa650', 'cider', 'A Brewer With A Rather Long Name']];
  for (const [i, [name, icon, color, type, by]] of others.entries()) {
    const id = 'abcdefg' + 'ABCD'[i];
    const auth = { Authorization: 'Bearer their-code' };
    await handle(new Request(publicAddress + '/public', { method: 'POST', body: JSON.stringify({ id, recipe: await encodeShared({ ...theirs, id: name, name, icon, extraIcons: [], color, type, by }), deleteHash: await sha256('their-code') }) }), server);
    const done = await handle(new Request(`${publicAddress}/list/${id}`, { method: 'POST', headers: auth }), server);
    if (done.status !== 200) throw new Error(`${name}: ${await done.text()}`);
  }
  await w.goto(publicAddress + '/recipes');
  ok((await w.locator('.books.list li').count()) === 5 && /^Backyard Cider/.test(await flat(w.locator('.books li').first())), 'the page starts as a list, newest first');
  ok((await wide()) <= 0, 'and fits a phone');
  await w.screenshot({ path: `${out}/cloudlinks-public-recipes-list.png`, fullPage: true });
  await w.getByRole('link', { name: 'Grid', exact: true }).click();
  ok((await w.locator('.books.grid li').count()) === 5 && (await wide()) <= 0, 'or as books');
  await w.screenshot({ path: `${out}/cloudlinks-public-recipes.png`, fullPage: true });
  await w.goto(publicAddress + '/recipes');
  ok((await w.locator('.books.grid li').count()) === 5, 'and opens that way the next time');
  await w.getByRole('link', { name: 'List', exact: true }).click(); await w.locator('.books.list').waitFor(); await w.goto(publicAddress + '/recipes');
  ok((await w.locator('.books.list li').count()) === 5, 'until List is picked again');
  await w.getByRole('searchbox').fill('lemon'); await w.getByRole('searchbox').press('Enter');
  ok(await until(async () => (await w.locator('.books.list li').count()) === 1), 'searching keeps the view');
  ok((await w.getByRole('navigation', { name: 'Kind' }).getByRole('link').allTextContents()).join() === 'All,Mead,Cider,Wine,Other', 'the kinds are the ones a batch can be');
  await w.goto(publicAddress + '/recipes'); await w.getByRole('link', { name: 'Cider', exact: true }).click();
  ok(await until(async () => (await w.locator('.books li').count()) === 1), 'a kind shows only those');
  await w.setViewportSize({ width: 1100, height: 800 }); await w.goto(publicAddress + '/recipes'); await w.screenshot({ path: `${out}/cloudlinks-public-recipes-wide.png` }); await w.setViewportSize({ width: 390, height: 844 });

  // In the app
  await p.goto(BASE + '/#/recipes'); await p.getByRole('link', { name: 'Public recipes' }).click();
  ok(await until(async () => (await p.locator('.item-list li').count()) === 5), 'the app starts with a list too');
  ok((await p.getByRole('group', { name: 'Kind' }).getByRole('button').allTextContents()).join() === 'All,Mead,Cider,Wine,Other', 'with the same kinds');
  await p.screenshot({ path: `${out}/cloudlinks-app-public.png` });
  const sort = p.getByLabel('Sort');
  const [find, order, first] = await Promise.all([p.getByRole('searchbox'), sort, p.locator('.item-list li').first()].map((l) => l.boundingBox()));
  ok(find.y === order.y && find.height === order.height && find.x + find.width < order.x && first.y < 200, 'sort is beside the search box, and the recipes start near the top');
  await p.setViewportSize({ width: 360, height: 640 });
  ok(await p.evaluate(() => {
    const box = document.querySelector('input.search');
    const pen = document.createElement('canvas').getContext('2d'); pen.font = getComputedStyle(box).font;
    const { paddingLeft, paddingRight } = getComputedStyle(box);
    return document.documentElement.scrollWidth <= innerWidth && pen.measureText(box.placeholder).width <= box.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  }), 'on a small phone they still fit, with the whole hint showing');
  await p.setViewportSize({ width: 320, height: 640 });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'and on the smallest nothing runs off the side');
  await p.setViewportSize({ width: 390, height: 844 });
  await sort.selectOption('name');
  ok(await until(async () => { const names = await p.locator('.item-list strong').allTextContents(); return names.length === 5 && names.join() === [...names].sort().join(); }), 'and it still sorts by name');
  await sort.selectOption('newest');
  await p.getByRole('button', { name: 'Shelf view' }).click();
  ok(await until(async () => (await p.locator('.shelf a.shelf-item').count()) === 5), 'or a shelf');
  await p.screenshot({ path: `${out}/cloudlinks-app-public-shelf.png` });
  await p.waitForTimeout(300); await p.reload();
  ok(await until(async () => (await p.locator('.shelf a.shelf-item').count()) === 5), 'which it remembers');
  await p.getByRole('button', { name: 'List view' }).click();
  ok(await until(async () => (await p.locator('.item-list li').count()) === 5 && /Lemon Pyment ?[^·]+ · by Ash ?13/.test(await flat(p.locator('.item-list li', { hasText: 'Lemon' })))), 'or as a list, with who shared it and the ABV');
  await p.screenshot({ path: `${out}/cloudlinks-app-public-list.png` });
  await p.getByRole('searchbox').fill('blackberr cyser');
  ok(await until(async () => (await p.locator('.item-list li').count()) === 1), 'searching looks at names and ingredients');
  await p.locator('.item-list a').click();
  await p.getByRole('button', { name: 'Add to my recipes' }).waitFor();
  ok(await p.locator('.shared-steps ol').isVisible(), 'its steps are showing');
  await p.screenshot({ path: `${out}/cloudlinks-app-opened.png`, fullPage: true });
  ok((await p.getByRole('link', { name: 'Report this recipe' }).getAttribute('href')) === `${publicAddress}/r/abcdefgA/report`, 'opening one shows the recipe before it’s added, with a way to report it');
  await p.getByRole('link', { name: 'Back' }).click();
  ok(await until(async () => (await p.getByRole('searchbox').inputValue().catch(() => '')) === 'blackberr cyser' && (await p.locator('.item-list li').count()) === 1), 'Back returns to the search');
  await p.getByRole('searchbox').fill('nothing like it');
  ok(await has(p, 'No recipes match'), 'and one that finds nothing says so');
  answer = (route) => route.abort(); await p.getByRole('searchbox').fill('');
  ok(await until(async () => /can’t be reached/.test(await flat(p.getByRole('alert')))), 'with no server, it says that');
  answer = null; await p.getByRole('button', { name: 'Try again' }).click();
  ok(await until(async () => (await p.locator('.item-list li').count()) === 5), 'and tries again');

  // Three reports, each from its own connection
  const say = async (address) => { from = address; await w.goto(`${publicAddress}/r/${listedId}/report`); await w.getByLabel('It’s spam, or not a recipe').check(); await w.getByLabel(/Anything that helps/).fill('An ad'); await w.getByRole('button', { name: 'Send report' }).click(); return flat(w.locator('h1')); };
  const off = await visitor();
  await off.goto(BASE + '/#/recipes'); await off.getByRole('link', { name: 'Public recipes' }).click();
  await off.locator('.item-list a', { hasText: 'Orchard Cyser' }).click(); await off.getByRole('button', { name: 'Add to my recipes' }).click();
  ok(await until(async () => (await off.getByRole('button', { name: 'Make it mine' }).count()) === 1), 'someone new, with no recipes and the switch off, finds one and adds it');
  await say('203.0.113.1');
  ok((await say('203.0.113.1')) === 'We already have a report from here', 'the same connection reports a recipe once');
  await say('203.0.113.2');
  ok((await store.search({ words: [], sort: 'newest', page: 0 })).recipes.length === 5, 'two reports change nothing');
  await say('203.0.113.3');
  ok((await store.search({ words: [], sort: 'newest', page: 0 })).recipes.length === 4 && /^Hidden from Public Recipes after 3 reports\nBramble Melomel\nspam 3/.test(told.at(-1).message), 'a third hides it, and says so to whoever runs the server');
  await openBramble(); await row.click();
  ok(await until(async () => /Hidden from Public Recipes after reports, until we’ve looked/.test(await flat(line))), 'its owner sees that');
  await p.screenshot({ path: `${out}/cloudlinks-hidden.png` });
  await w.goto(told.at(-1).look);
  ok(/Spam: “An ad”/.test(await flat(w.locator('main'))), 'the private page shows what people wrote');
  await w.screenshot({ path: `${out}/cloudlinks-look.png`, fullPage: true });
  await w.getByRole('button', { name: 'Put it back' }).click();
  ok(await until(async () => /You put it back/.test(await flat(w.locator('main')))) && (await store.search({ words: [], sort: 'newest', page: 0 })).recipes.length === 5, 'and puts it back');
  await w.getByRole('button', { name: 'Delete the link' }).click();
  ok(await until(async () => (await w.getByRole('heading', { name: 'Delete this link?' }).count()) === 1), 'or deletes it, after asking');
  await w.getByRole('button', { name: 'Delete the link' }).click();
  ok(await until(async () => (await w.getByRole('heading', { name: 'The link is deleted' }).count()) === 1) && (await w.goto(`${publicAddress}/r/${listedId}`)).status() === 404, 'then its page is gone');

  // Where there's a share menu, and it won't open once making the link has taken a while
  await p.evaluate(() => { window.shared = []; let tries = 0; navigator.canShare = () => true; navigator.share = async (x) => { if (!tries++) throw new DOMException('Too late', 'NotAllowedError'); window.shared.push(x.text); }; });
  await openBramble(); await share(); await s.flip('Notes'); await s.to('Messages');
  const upTo = sent().length;
  const shareBtn = sheet.getByRole('button', { name: 'Share to a chat' });
  await shareBtn.click();
  ok(await has(p, 'The short link is ready. Tap Share again.'), 'if the share menu won’t open after the wait, Share says to tap again');
  await shareBtn.click();
  ok(await until(() => p.evaluate(() => window.shared.length === 1 && /brewhive\.app\/r\/#[\w-]{22}\n/.test(window.shared[0]))) && sent().length === upTo + 1, 'and then shares the text with the link it made');
  ok(errors.length === 0, 'no errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
