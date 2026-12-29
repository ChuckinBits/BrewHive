const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs'); const net = require('net'); const os = require('os'); const path = require('path');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
// Your own server, as server/README.md says to run it: the app is built for its address, and one Node
// program serves the app, keeps its short links and syncs two devices. Nothing goes to BrewHive Cloud.
// Unlike the other checks it doesn't use BREWHIVE_URL.
let server;
(async () => {
  const out = process.argv[2] || '/tmp';
  const root = path.join(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brewhive-own-check-'));
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: free } = s.address(); s.close(() => r(free)); }); });
  const url = `http://localhost:${port}`;
  const app = path.join(dir, 'dist');
  execFileSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', app], { cwd: root, stdio: 'pipe', env: { ...process.env, VITE_CLOUD_URL: url, VITE_SHORT_LINK_START: `${url}/#` } });
  server = spawn(process.execPath, [path.join(root, 'server', 'src', 'node.ts')], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT: String(port), HOST: 'localhost', DB_FILE: path.join(dir, 'brewhive.db'), APP_DIR: app, ADDRESS: url, SYNC_CODE: 'my own code' } });
  ok(await until(async () => (await fetch(url).catch(() => null))?.ok), 'one program serves the app');

  const b = await chromium.launch();
  const errors = []; const elsewhere = new Set();
  const device = async () => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage(); p.setDefaultTimeout(10000);
    await p.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => { if (/^http/.test(r.url()) && !r.url().startsWith(url)) elsewhere.add(r.url()); });
    p.card = p.getByRole('region', { name: 'Sync and backup' });
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const p = await device();
  const pick = `${dir}/photo.jpg`;
  await p.goto(`${url}/#/batches/new`); await p.getByLabel('Name', { exact: true }).fill('House Batch'); await p.getByRole('button', { name: 'Start batch' }).click(); await until(() => !/new$/.test(p.url()));
  fs.writeFileSync(pick, Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; c.getContext('2d').fillRect(50, 50, 300, 300); return c.toDataURL('image/jpeg').split(',')[1]; }), 'base64'));
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]); await chooser.setFiles(pick);
  await p.getByRole('dialog').last().getByRole('button', { name: /^Add/ }).last().click(); await p.locator('.photo-strip img').first().waitFor();
  await p.goto(`${url}/#/recipes/new`); await p.getByLabel('Name', { exact: true }).fill('House Traditional'); await p.locator('form button[type="submit"]').click(); await until(() => !/new$/.test(p.url()));
  await p.goto(`${url}/#/sync`);
  ok(await until(async () => /with a copy on your server that only you can read.*On your own server, localhost:\d+/.test(await flat(p.card))), 'sync is offered there without opening its address first, and names the server');
  await p.card.getByRole('button', { name: 'Turn on' }).click();
  await p.getByLabel('Your server’s code').fill('My own code'); await p.getByRole('button', { name: 'Continue' }).click();
  await p.getByLabel('Type its last 4 characters').fill((await flat(p.locator('.sheet .sync-key'))).slice(-4));
  await p.getByRole('button', { name: 'I saved it, turn on' }).click();
  ok(await until(async () => /Up to date.*On your own server, localhost:\d+/.test(await flat(p.card))), 'its own code turns sync on');
  await p.waitForTimeout(300); await p.card.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/ownserver-on.png` });
  await p.card.getByRole('button', { name: 'Link a device' }).click();
  const code = await flat(p.getByLabel('Link code'));
  ok(/open BrewHive, tap Already have a brew log\?, then Sync with another device,/.test(await flat(p.getByRole('dialog', { name: 'Link a device' }))), 'linking says where to type the code');
  const q = await device();
  await q.goto(`${url}/#/sync/${code.replaceAll(' ', '')}`);
  await q.getByRole('dialog', { name: 'Link this device' }).getByRole('button', { name: 'Link', exact: true }).click();
  await until(async () => /Up to date/.test(await flat(q.card)));
  await q.goto(`${url}/#/recipes`);
  ok(await until(async () => (await q.locator('.shelf-item', { hasText: 'House Traditional' }).count()) === 1), 'a second device links and gets the recipe');

  await q.goto(`${url}/#/`); await q.locator('.shelf-item', { hasText: 'House Batch' }).first().click();
  ok(await until(async () => (await q.locator('.photo-strip img').count()) === 1) && fs.readdirSync(path.join(dir, 'brewhive-photos'), { recursive: true }).length === 2, 'and the photo, which the server keeps in a folder by its database');

  // The same address does links
  await q.goto(`${url}/#/more`); await q.getByRole('switch', { name: /BrewHive Cloud Sharing/ }).click();
  await q.goto(`${url}/#/recipes`); await q.locator('.shelf-item', { hasText: 'House Traditional' }).click();
  await q.getByRole('button', { name: 'Share recipe' }).click(); await q.getByRole('button', { name: 'Copy short link' }).click();
  await q.locator('.cloud-link').waitFor();
  const link = `http://${(await flat(q.locator('.cloud-link'))).replace(/^https?:\/\//, '')}`;
  const r = await device();
  await r.goto(link);
  ok(link.startsWith(`${url}/#`) && await until(async () => (await r.getByText('House Traditional').count()) > 0), 'a short link opens in this copy');

  // Kept for offline: the app, and nothing the server answered
  await q.goto(`${url}/#/sync`); await q.evaluate(async () => { await navigator.serviceWorker.ready; }); await q.reload(); await q.card.getByRole('button', { name: 'Sync now' }).click(); await until(async () => /[Ss]ynced just now/.test(await flat(q.card)));
  await q.evaluate(() => fetch('/recipes').then((x) => x.text()));
  const kept = await q.evaluate(async () => { const all = []; for (const k of await caches.keys()) for (const x of await (await caches.open(k)).keys()) all.push(new URL(x.url).pathname); return all; });
  ok(kept.includes('/') && !kept.some((k) => /^\/(sync|links|public|r)(\/|$)/.test(k)), 'the app is kept for offline, and what the server says about your brew log isn’t');
  ok(elsewhere.size === 0, 'and nothing went anywhere else' + (elsewhere.size ? `: ${[...elsewhere].join(', ')}` : ''));
  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close(); server.kill(); fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e.message); server?.kill(); process.exit(1); });
