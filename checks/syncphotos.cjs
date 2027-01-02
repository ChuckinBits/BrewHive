const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const until = async (read, ms = Number(process.env.CHECK_WAIT || 8000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// Photos between two devices, with the real server (see sync.cjs) keeping them in memory: one added in the
// app, a long line of them with the rest syncing meanwhile, nothing saved in the background, one still to
// come in a backup, no space left, deleting, and a device from before photos synced.
(async () => {
  const src = (f) => import(pathToFileURL(path.join(__dirname, '..', f)).href);
  const { handleSync } = await src('server/src/sync.ts');
  const { sqliteSync } = await src('server/src/node.ts');
  const { address: cloud } = (await src('src/lib/cloudAddress.ts')).cloudConfig(process.env);
  const kept = new Map();
  const files = {
    put: async (at, body, size) => { kept.set(at, Buffer.from(await new Response(body).arrayBuffer())); return kept.get(at).length === size; },
    get: async (at) => (kept.has(at) ? { body: new Response(kept.get(at)).body, size: kept.get(at).length } : null),
    remove: async (all) => { for (const at of all) kept.delete(at); },
  };
  const server = { store: sqliteSync(), ownCode: 'HIVE CODE 2345', photos: { files, bytes: 1e9, allBytes: 9e9 } };
  /** Without deleted ones, whose files stay a while to go back to. */
  const there = async () => (kept.size ? (await server.store.photoSpace([...kept.keys()][0].split('/')[0])).photos : 0);
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  /** Waited for before each request about a photo. */
  let gate = async () => {};
  const device = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true });
    await ctx.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    await ctx.route(cloud + '/**', async (route) => {
      const r = route.request(); const body = r.postDataBuffer();
      if (/\/sync\/photos/.test(r.url()) && r.method() !== 'OPTIONS') await gate(r.method());
      const response = await handleSync(new Request(r.url(), { method: r.method(), headers: { ...r.headers(), ...(body ? { 'content-length': String(body.length) } : {}) }, body: body || undefined }), server);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) }).catch(() => {});
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.card = p.getByRole('region', { name: 'Sync and backup' });
    p.go = (to) => p.goto(`${BASE}/#${to}`);
    p.rows = (store) => p.evaluate((s) => new Promise((res) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => { const q = o.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { o.result.close(); res(q.result.map((x) => (x.full ? { id: x.id, size: x.full.byteLength, thumb: x.thumb?.byteLength ?? 0 } : x))); }; }; }), store);
    p.sync = async () => { await p.go('/sync'); await until(() => p.card.getByRole('button', { name: 'Sync now' }).isEnabled()); await p.card.getByRole('button', { name: 'Sync now' }).click(); };
    p.hide = (hidden) => p.evaluate((h) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    // Photos as the app keeps them, without going through the sheet for each
    p.addPhotos = (from, count, w = 300) => p.evaluate(async ([from, count, w]) => {
      const db = await new Promise((r) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => r(o.result); });
      const batch = await new Promise((r) => { const q = db.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => r(q.result[0]); });
      for (let i = from; i < from + count; i++) {
        const c = document.createElement('canvas'); c.width = w; c.height = 200; const x = c.getContext('2d'); x.fillStyle = `hsl(${i * 40},60%,50%)`; x.fillRect(0, 0, w, 200);
        const full = await (await new Promise((r) => c.toBlob(r, 'image/jpeg'))).arrayBuffer(); const at = new Date().toISOString();
        const t = db.transaction(['photos', 'photoFiles'], 'readwrite');
        t.objectStore('photos').put({ id: `photo-${i}`, batchId: batch.id, eventId: null, cellarId: null, recipeId: null, width: w, height: 200, bytes: full.byteLength, quality: 'standard', caption: `Photo ${i}`, takenAt: `2026-12-01T10:${String(i).padStart(2, '0')}`, frame: null, createdAt: at, updatedAt: at, deletedAt: null });
        t.objectStore('photoFiles').put({ id: `photo-${i}`, full, thumb: null });
        await new Promise((r) => { t.oncomplete = r; });
      }
      db.close();
    }, [from, count, w]);
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const status = (p) => flat(p.card.locator('.sync-status'));

  // One photo, added in the app
  const phone = await device();
  await phone.go('/batches/new'); await phone.getByLabel('Name', { exact: true }).fill('Orchard Cyser'); await phone.getByRole('button', { name: 'Start batch' }).click(); await until(() => !/new$/.test(phone.url()));
  const page = new URL(phone.url()).hash;
  const jpeg = `${out}/syncphotos-pick.jpg`;
  fs.writeFileSync(jpeg, Buffer.from(await phone.evaluate(async () => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); for (let i = 0; i < 900; i++) { x.fillStyle = `hsl(${i * 37},60%,50%)`; x.fillRect((i * 53) % 1200, (i * 97) % 900, 80, 60); } return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64'));
  const [chooser] = await Promise.all([phone.waitForEvent('filechooser'), phone.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser.setFiles(jpeg);
  await phone.getByRole('dialog').last().getByRole('button', { name: /^Add/ }).last().click();
  await phone.locator('.photo-strip img').first().waitFor();

  await phone.go('/sync'); await phone.card.getByRole('button', { name: 'I have a code' }).click();
  ok(/cellar, photos and the rest/.test(await flat(phone.getByRole('dialog', { name: 'Turn on sync and backup' }))), 'turning it on says photos sync');
  await phone.getByLabel('Cloud code').fill('hive code 2345'); await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Type its last 4 characters').fill((await flat(phone.locator('.sheet .sync-key'))).slice(-4)); await phone.getByRole('button', { name: 'I saved it, turn on' }).click();
  ok(await until(async () => /Up to date/.test(await status(phone)) && kept.size === 1), 'turning sync on sends the photo too');
  ok(await until(async () => /Space used\s*\d+ KB, 1 photo/.test(await flat(phone.card))), 'and the card says what’s kept');
  const [mine] = await phone.rows('photoFiles'); const [sent] = [...kept.values()];
  ok(sent.length === mine.size + 29 && !sent.includes(Buffer.from('JFIF')), `it’s locked: ${mine.size} bytes here, ${sent.length} there`);
  await phone.go('/more');
  ok(await until(async () => /syncs, with its photos/.test(await flat(phone.locator('section', { has: phone.getByRole('heading', { name: 'Backup files' }) })))), 'Backup files says photos sync');
  await phone.go('/sync');

  // On another device
  await phone.card.getByRole('button', { name: 'Link a device' }).click();
  const code = phone.getByLabel('Link code'); await code.waitFor(); const link = await flat(code);
  const pc = await device();
  await pc.go('/sync'); await pc.card.getByRole('button', { name: 'I already use it on another device' }).click();
  const sheet = pc.getByRole('dialog', { name: 'Link this device' });
  await sheet.getByLabel('Code from your other device').fill(link); await sheet.getByRole('button', { name: 'Link', exact: true }).click();
  await sheet.waitFor({ state: 'detached' });
  ok(await until(async () => (await pc.rows('photoFiles')).some((f) => f.size === mine.size && f.thumb > 0)), 'a linked device gets it, and makes its own small copy');
  await pc.go(page.slice(1));
  ok(await until(() => pc.evaluate(() => { const i = document.querySelector('.photo-strip img'); return !!i && i.complete && i.naturalWidth > 0; })), 'and the batch shows it');

  // A long line of them. The third has to wait.
  await phone.go('/sync');
  let puts = 0; let open; let opened = new Promise((r) => { open = r; });
  gate = async (method) => { if (method === 'PUT' && ++puts > 14) await opened; };
  await phone.addPhotos(0, 20); await phone.sync();
  ok(await until(async () => /Syncing photos…/.test(await status(phone)) && (await phone.getByRole('progressbar', { name: 'Photos' }).getAttribute('aria-valuenow')) === '14'), 'a long line of photos says how far it is');
  ok(/14 of 20\s*photos.*You can use BrewHive meanwhile/.test(await flat(phone.card)), 'out of how many');
  await phone.waitForTimeout(300); await phone.card.scrollIntoViewIfNeeded(); await phone.screenshot({ path: `${out}/syncphotos-progress.png` });
  await phone.go(`${page.slice(1)}/edit`); await phone.getByLabel('Notes').fill('Written meanwhile'); await phone.getByRole('button', { name: 'Save changes' }).click(); await until(() => !/edit$/.test(phone.url()));
  await pc.sync();
  ok(await until(async () => { await pc.waitForTimeout(400); if ((await pc.rows('batches'))[0].notes === 'Written meanwhile') return true; await pc.sync(); return false; }), 'what’s written meanwhile gets to the other device without waiting for them');
  ok(await until(async () => (await pc.rows('photoFiles')).length === 15 && (await pc.rows('photos')).length === 15), 'which has the ones that are there already, and hears of no others');
  open(); gate = async () => {};
  await phone.go('/sync');
  ok(await until(async () => /Up to date/.test(await status(phone)) && kept.size === 21), 'then the rest go, and it’s up to date');

  // Nothing is saved in the background, and a backup says what's not here yet
  opened = new Promise((r) => { open = r; }); let gets = 0;
  gate = async (method) => { if (method === 'GET' && ++gets > 2) await opened; };
  await pc.sync(); await until(() => gets > 2);
  await pc.hide(true); open();
  await pc.waitForTimeout(700);
  ok((await pc.rows('photoFiles')).length === 17, 'a photo that comes while BrewHive is in the background isn’t saved then');
  await pc.go('/more');
  const [download] = await Promise.all([pc.waitForEvent('download'), pc.getByRole('button', { name: /^Save a backup file/ }).click()]);
  ok(/\.zip$/.test(download.suggestedFilename()) && await until(async () => /Backup saved, without 4 photos that haven’t come to this device yet/.test(await flat(pc.locator('body')))), 'a backup made now says which photos aren’t in it');
  gate = async () => {};
  await pc.hide(false);
  ok(await until(async () => (await pc.rows('photoFiles')).length === 21), 'and they come once it’s in front again');

  // No space left
  const used = [...kept.values()].reduce((n, f) => n + f.length, 0);
  server.photos.bytes = used + 10;
  await phone.addPhotos(30, 2); await phone.sync();
  ok(await until(async () => /Up to date.*Your space for photos is full\. 2 photos aren’t synced and stay on this device/.test((await flat(phone.card)).replace(/this phone|this computer/, 'this device'))), 'with no space left it says so, and the rest is up to date');
  await phone.waitForTimeout(300); await phone.card.scrollIntoViewIfNeeded(); await phone.screenshot({ path: `${out}/syncphotos-full.png` });
  await pc.sync(); await pc.waitForTimeout(500);
  ok(!(await pc.rows('photos')).some((x) => x.id === 'photo-30'), 'and the other device doesn’t show ones it can’t get');

  // Deleting one makes room
  await pc.go(page.slice(1)); await pc.locator('.photo-strip button').first().click();
  await pc.getByRole('button', { name: /^Delete/ }).first().click();
  const sure = pc.getByRole('dialog', { name: 'Delete this photo?' });
  ok(/removed from all your synced devices/.test(await flat(sure)), 'deleting a photo says it goes from every device');
  await sure.getByRole('button', { name: 'Delete', exact: true }).click();
  await until(async () => (await pc.rows('photos')).some((x) => x.deletedAt));
  const gone = (await pc.rows('photos')).find((x) => x.deletedAt).id;
  await pc.sync(); await until(async () => (await there()) === 20);
  await phone.sync();
  ok(await until(async () => !(await phone.rows('photoFiles')).some((f) => f.id === gone)), 'one deleted on a device goes from the server and the other device');
  server.photos.bytes = 1e9; await phone.sync();
  ok(await until(async () => (await there()) === 22 && /Up to date/.test(await status(phone)) && !/aren’t synced/.test(await flat(phone.card))), 'and with room again the others go');

  // A device whose BrewHive skipped them, from before they synced
  await pc.evaluate(() => new Promise((done) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => {
    const t = o.result.transaction(['photos', 'photoFiles', 'synced', 'sync'], 'readwrite'); t.objectStore('photos').clear(); t.objectStore('photoFiles').clear();
    const keys = t.objectStore('synced').getAllKeys(); keys.onsuccess = () => keys.result.filter((k) => k.startsWith('photos/')).forEach((k) => t.objectStore('synced').delete(k));
    const s = t.objectStore('sync').get('account'); s.onsuccess = () => { const { photos, ...old } = s.result; t.objectStore('sync').put({ ...old, cursor: 9999 }); };
    t.oncomplete = () => { o.result.close(); done(); };
  }; }));
  await pc.reload();
  ok(await until(async () => (await pc.rows('photoFiles')).length === 22), 'a device from before photos synced gets all of them once it’s updated');
  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
