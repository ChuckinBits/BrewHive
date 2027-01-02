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
// Going back to an earlier day, on two devices with the real server (see sync.cjs), whose clock is set back
// to make changes on earlier days: what each day says, bringing back a deleted batch with its photo, going
// back all the way, what's added since staying, and what it says offline and with an older server.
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
  let daysAgo = 3;
  const server = { store: sqliteSync(), ownCode: 'HIVE CODE 2345', photos: { files, bytes: 1e9, allBytes: 9e9 }, now: () => new Date(Date.now() - daysAgo * 864e5) };
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  let old = false; let down = false;
  const device = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
    await ctx.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    await ctx.route(cloud + '/**', async (route) => {
      const r = route.request(); const body = r.postDataBuffer();
      if (down) return route.abort();
      if (old && /\/sync\/earlier/.test(r.url())) return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '{"error":"missing"}' });
      const response = await handleSync(new Request(r.url(), { method: r.method(), headers: { ...r.headers(), ...(body ? { 'content-length': String(body.length) } : {}) }, body: body || undefined }), server);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) }).catch(() => {});
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.card = p.getByRole('region', { name: 'Sync and backup' });
    p.go = (to) => p.goto(`${BASE}/#${to}`);
    p.rows = (store) => p.evaluate((s) => new Promise((res) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => { const q = o.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { o.result.close(); res(q.result.map((x) => (x.full ? { id: x.id, size: x.full.byteLength } : x))); }; }; }), store);
    p.named = async (name) => (await p.rows('batches')).find((x) => x.name === name);
    /** Whether everything here has gone: the card can say so just before it notices a change. */
    p.sent = async () => { const synced = new Map((await p.rows('synced')).map((x) => [x.id, x.record.updatedAt])); for (const store of ['batches', 'photos']) for (const x of await p.rows(store)) if (synced.get(`${store}/${x.id}`) !== x.updatedAt) return false; return true; };
    p.sync = async () => { await p.go('/sync'); await until(() => p.card.getByRole('button', { name: 'Sync now' }).isEnabled()); await p.card.getByRole('button', { name: 'Sync now' }).click(); await until(async () => (await p.sent()) && /Up to date/.test(await flat(p.card))); };
    p.earlier = async () => { await p.go('/sync'); await p.card.getByRole('button', { name: 'Look at earlier days' }).click(); };
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const start = async (p, name) => { await p.go('/batches/new'); await p.getByLabel('Name', { exact: true }).fill(name); await p.getByRole('button', { name: 'Start batch' }).click(); await until(() => !/new$/.test(p.url())); return new URL(p.url()).hash.slice(1); };
  const notes = async (p, page, text) => { await p.go(`${page}/edit`); await p.getByLabel('Notes').fill(text); await p.getByRole('button', { name: 'Save changes' }).click(); await until(() => !/edit$/.test(p.url())); };
  // With the year when it isn't this year, as the app writes it.
  const label = (p, days) => p.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() - n); return [d.toLocaleDateString('en-US', { weekday: 'long' }), d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })]; }, days);

  // Three days ago: two batches, one with a photo, on two devices
  const phone = await device();
  const cyser = await start(phone, 'Orchard Cyser'); await notes(phone, cyser, 'First');
  const orange = await start(phone, 'Orange Blossom');
  const jpeg = `${out}/earlierdays-pick.jpg`;
  fs.writeFileSync(jpeg, Buffer.from(await phone.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#d98a1c'; x.fillRect(0, 0, 800, 600); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64'));
  const [chooser] = await Promise.all([phone.waitForEvent('filechooser'), phone.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser.setFiles(jpeg); await phone.getByRole('dialog').last().getByRole('button', { name: /^Add/ }).last().click(); await phone.locator('.photo-strip img').first().waitFor();
  // Made before all this
  await phone.evaluate(() => new Promise((done) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => { const t = o.result.transaction(['batches', 'photos'], 'readwrite'); for (const s of ['batches', 'photos']) { const q = t.objectStore(s).getAll(); q.onsuccess = () => q.result.forEach((x) => t.objectStore(s).put({ ...x, createdAt: new Date(Date.now() - 5 * 864e5).toISOString() })); } t.oncomplete = () => { o.result.close(); done(); }; }; }));
  await phone.go('/sync'); await phone.card.getByRole('button', { name: 'I have a code' }).click();
  await phone.getByLabel('Cloud code').fill('hive code 2345'); await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Type its last 4 characters').fill((await flat(phone.locator('.sheet .sync-key'))).slice(-4)); await phone.getByRole('button', { name: 'I saved it, turn on' }).click();
  await until(async () => /Up to date/.test(await flat(phone.card)) && kept.size === 1);
  await phone.card.getByRole('button', { name: 'Link a device' }).click();
  const code = phone.getByLabel('Link code'); await code.waitFor(); const link = await flat(code);
  const pc = await device();
  await pc.go('/sync'); await pc.card.getByRole('button', { name: 'I already use it on another device' }).click();
  const linking = pc.getByRole('dialog', { name: 'Link this device' });
  await linking.getByLabel('Code from your other device').fill(link); await linking.getByRole('button', { name: 'Link', exact: true }).click(); await linking.waitFor({ state: 'detached' });
  await until(async () => (await pc.rows('photoFiles')).length === 1);
  await pc.earlier();
  const list = pc.getByRole('dialog', { name: 'Earlier days' });
  ok(await until(async () => /Nothing was changed or deleted/.test(await flat(list))), 'with nothing changed yet there are no days to go back to');
  await list.getByRole('button', { name: 'Close' }).click();

  // Two days ago one was changed, and yesterday the other was deleted
  daysAgo = 2; await notes(phone, cyser, 'Second'); await phone.sync();
  daysAgo = 1; await pc.go('/sync'); await pc.sync();
  await pc.go(orange); await pc.getByRole('button', { name: 'Delete', exact: true }).click(); await pc.getByRole('dialog').getByRole('button', { name: 'Delete batch' }).click(); await until(async () => (await pc.named('Orange Blossom')).deletedAt && new URL(pc.url()).hash === '#/');
  await pc.sync(); await phone.sync();
  ok(await until(async () => (await phone.named('Orange Blossom')).deletedAt && !(await phone.rows('photoFiles')).length), 'a batch deleted on one device goes from the other, with its photo');
  daysAgo = 0;
  await start(phone, 'Winter Spice'); await phone.sync();

  await phone.earlier();
  const days = phone.getByRole('dialog', { name: 'Earlier days' });
  const [, yesterday] = await label(phone, 1); const [weekday, before] = await label(phone, 2);
  await until(async () => (await days.getByRole('listitem').count()) === 2);
  const rows = await Promise.all((await days.getByRole('listitem').all()).map(flat));
  ok(rows.length === 2 && rows[0].startsWith(`Yesterday, ${yesterday}Orange Blossom and 1 photo deleted`) && rows[1].startsWith(`${weekday}, ${before}Orchard Cyser changed`), 'each day says what happened on it, newest first: ' + rows.join(' | '));
  await phone.waitForTimeout(3500); await phone.screenshot({ path: `${out}/earlierdays-list.png` });

  // All of it, looked at but not done
  await days.getByRole('button', { name: `Look at ${before}` }).click();
  const all = phone.getByRole('dialog', { name: `Go back to before ${before}?` });
  const says = await flat(all);
  ok(new RegExp(`How it was before ${weekday}’s changes.*2 come back.*Orange Blossom and 1 photo.*1 goes back to how it was.*Orchard Cyser.*What you’ve added since stays.*Winter Spice`).test(says), 'a day shows what comes back, what goes back and what stays: ' + says);
  await phone.waitForTimeout(300); await phone.screenshot({ path: `${out}/earlierdays-look.png` });
  await all.getByRole('button', { name: 'See every change' }).click();
  const every = await flat(phone.getByRole('dialog', { name: 'Every change' }));
  ok(/Comes back · 2.*Orange Blossom · batch.*Goes back to how it was · 1.*Added since, and stays · 1/.test(every), 'every change can be looked through: ' + every);
  await phone.getByRole('dialog', { name: 'Every change' }).getByRole('button', { name: 'Back', exact: true }).click();
  await all.getByRole('button', { name: 'Cancel' }).click();
  ok((await phone.named('Orange Blossom')).deletedAt && (await days.count()) === 1, 'Cancel goes back to the days and saves nothing');

  // Only what was deleted
  await days.getByRole('button', { name: `Look at ${before}` }).click();
  await all.getByRole('button', { name: 'Bring back only what was deleted' }).click(); await all.waitFor({ state: 'detached' });
  ok(await until(async () => !(await phone.named('Orange Blossom')).deletedAt && (await phone.rows('photoFiles')).length === 1), 'a deleted batch comes back, and its photo from the server');
  ok((await phone.named('Orchard Cyser')).notes === 'Second', 'and nothing else changes');
  await pc.sync();
  ok(await until(async () => !(await pc.named('Orange Blossom')).deletedAt && (await pc.rows('photoFiles')).length === 1), 'on the other device too');
  await pc.go(orange);
  ok(await until(() => pc.evaluate(() => { const i = document.querySelector('.photo-strip img'); return !!i && i.complete && i.naturalWidth > 0; })), 'where the photo shows again');

  // The rest, from the other device
  await pc.earlier();
  await list.getByRole('button', { name: `Look at ${before}` }).click();
  const rest = pc.getByRole('dialog', { name: `Go back to before ${before}?` });
  ok(!(await rest.getByRole('button', { name: /Bring back/ }).count()), 'with nothing left to bring back it only offers to go back');
  await rest.getByRole('button', { name: 'Go back', exact: true }).click(); await rest.waitFor({ state: 'detached' });
  await pc.sync(); await phone.sync();
  ok(await until(async () => (await phone.named('Orchard Cyser')).notes === 'First' && (await pc.named('Orchard Cyser')).notes === 'First'), 'going back is a change like any other, so every device follows');
  ok(!(await phone.named('Winter Spice')).deletedAt && !(await pc.named('Winter Spice')).deletedAt, 'and what was added since is still there');

  // When it can't
  old = true; await pc.earlier();
  ok(await until(async () => /can’t do this yet|from before BrewHive could do this/.test(await flat(list))), 'an older server is named as why');
  await pc.reload(); old = false; await pc.card.waitFor();
  down = true; await pc.card.getByRole('button', { name: 'Look at earlier days' }).click();
  ok(await until(async () => /You’re offline|can’t be reached/.test(await flat(list))), 'and so is being offline');
  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
