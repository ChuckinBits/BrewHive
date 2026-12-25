const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// The one-file preview (npm run build:preview, scripts/build-preview.mjs): built here, served on
// its own, it opens in demo mode with no service worker, works with the sample data, and loads
// nothing from elsewhere but Google Fonts. Unlike the other checks it doesn't use BREWHIVE_URL.
(async () => {
  const out = process.argv[2] || '/tmp';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brewhive-preview-check-'));
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-preview.mjs'), dir], { stdio: 'pipe' });
  const file = path.join(dir, 'brewhive-preview.html');
  ok(fs.existsSync(file), 'build:preview writes brewhive-preview.html');
  const html = fs.readFileSync(file, 'utf8');
  ok(html.startsWith('<!doctype html>') && html.includes('<meta charset="utf-8">'), 'one HTML document, in UTF-8');
  ok(!/<script[^>]+src=|<link[^>]+href="\.\//.test(html), 'with no files of its own beside it');
  ok(!html.includes('Content-Security-Policy'), "with no CSP of its own (the host's applies)");
  ok(!html.includes('.woff2'), 'and without the bundled fonts');

  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  await p.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const elsewhere = [];
  await p.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(url) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    elsewhere.push(u); return route.abort();
  });
  await p.goto(url);
  await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  ok(await p.evaluate(() => document.documentElement.dataset.demo === 'true'), 'it opens in demo mode');
  ok((await p.locator('.shelf-item').count()) > 0, 'the sample batches load on the shelf');
  ok(await p.locator('.demo-note').evaluateAll((ns) => ns.every((n) => getComputedStyle(n).display === 'none')), 'with no demo note showing');
  await p.goto(url + '#/more'); await p.waitForSelector('footer.about');
  ok(await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length === 0), 'it registers no service worker');
  // So does sync: a pretend computer to link, and a brew log to link to
  const card = p.getByRole('region', { name: 'Sync and backup' });
  await card.getByRole('button', { name: 'I have a code' }).click();
  await p.getByLabel('Cloud code').fill('anything'); await p.getByRole('button', { name: 'Continue' }).click();
  await p.getByLabel('Type its last 4 characters').fill((await p.locator('.sheet .sync-key').textContent()).trim().slice(-4));
  await p.getByRole('button', { name: 'I saved it, turn on' }).click();
  await card.getByText('Up to date').waitFor();
  await card.getByRole('button', { name: 'Link a device' }).click();
  await p.getByRole('dialog', { name: 'Link a device' }).waitFor({ state: 'detached', timeout: 20000 });
  await p.goto(url + '#/'); await p.locator('.shelf-item', { hasText: 'Made on the computer' }).waitFor();
  ok(true, 'sync can be turned on in the preview, and a pretend computer links and sends a batch');
  await p.goto(url + '#/more'); await card.getByRole('button', { name: 'Turn off' }).click(); await p.getByRole('button', { name: /^Turn off on this/ }).click();
  await card.getByRole('button', { name: 'I already use it on another device' }).click();
  await p.getByLabel('Code from your other device').fill('brew brew brew'); await p.getByRole('button', { name: 'Link', exact: true }).click();
  await p.getByRole('button', { name: 'Put them together' }).click();
  await card.getByText('Up to date').waitFor();
  await p.goto(url + '#/'); await p.locator('.shelf-item', { hasText: 'Harvest Cyser' }).first().waitFor();
  ok(true, 'and BREW BREW BREW links to a pretend brew log');
  await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click();
  await p.locator('.photo-strip img').first().waitFor();
  ok(true, 'with a photo from the pretend phone');
  await p.goto(url + '#/more');
  await card.getByRole('button', { name: 'Look at earlier days' }).click();
  await p.getByRole('dialog', { name: 'Earlier days' }).getByRole('listitem').filter({ hasText: /^Yesterday.*Orange Blossom deleted/ }).getByRole('button').click();
  await p.getByRole('button', { name: 'Bring back what was deleted' }).click();
  await p.goto(url + '#/'); await p.locator('.shelf-item', { hasText: 'Orange Blossom' }).first().waitFor();
  ok(true, 'and a batch deleted yesterday, which Earlier days brings back');
  await p.goto(url + '#/more');
  // Short links have a stand-in here, as the preview can't reach BrewHive Cloud
  await p.getByRole('switch', { name: /BrewHive Cloud Sharing/ }).click();
  await p.goto(url + '#/recipes'); await p.locator('.shelf-item').first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  await p.getByRole('button', { name: 'Copy short link' }).click();
  const link = await p.locator('.cloud-link').textContent();
  ok((await p.getByText('This preview keeps its links in this browser').count()) === 1, 'a short link can be made in the preview, which says it stays there');
  await p.goto(url + '#/recipes/import');
  await p.getByLabel('Or paste a link').fill(`https://${link}`); await p.getByRole('button', { name: 'Open the recipe' }).click();
  await p.getByText('This is your own recipe').waitFor();
  ok(true, 'and pasted into Import, it opens');
  await p.goto(url + '#/recipes'); await p.locator('.shelf-item').first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  await p.getByRole('radio', { name: 'Link with a preview' }).click(); await p.getByRole('button', { name: 'QR code' }).click();
  const open = await p.locator('.cloud-link').textContent();
  await p.goto(url + '#/recipes/import');
  await p.getByLabel('Or paste a link').fill(`https://${open}`); await p.getByRole('button', { name: 'Open the recipe' }).click();
  await p.getByText('This is your own recipe').waitFor();
  ok(/^cloud\.brewhive\.app\/r\/\w{8}$/.test(open), 'and so does a public one');
  await p.goto(url + '#/recipes/public'); await p.locator('.shelf a.shelf-item').first().waitFor();
  const shown = await p.locator('.shelf a.shelf-item').count();
  await p.goto(url + '#/recipes'); await p.locator('.shelf-item').first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  await p.getByRole('radio', { name: 'Public recipe' }).click(); await p.getByRole('button', { name: 'List it and copy the link' }).click();
  await p.getByText('It’s in Public Recipes, where anyone can find it').waitFor(); await p.waitForTimeout(300);
  await p.goto(url + '#/recipes/public'); await p.locator('.shelf a.shelf-item').nth(shown).waitFor();
  ok(shown === 4, 'Public Recipes has examples there, and lists yours');
  ok(elsewhere.every((u) => u.startsWith('https://fonts.googleapis.com/') || u.startsWith('https://fonts.gstatic.com/')), `it loads nothing from elsewhere but Google Fonts (${elsewhere.length} requests)`);
  await p.screenshot({ path: `${out}/preview.png` });
  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e.message); process.exit(1); });
