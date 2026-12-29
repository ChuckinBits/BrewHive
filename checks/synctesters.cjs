const { chromium } = require('playwright');
const path = require('path');
const { pathToFileURL } = require('url');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const until = async (read, ms = Number(process.env.CHECK_WAIT || 8000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// Sync while it's being tested on BrewHive Cloud, with the real server (see sync.cjs) and its limits: what turning
// it on says, the account number, the time left and adding a code, a paused account, too many devices linked, and too many photos in a day.
(async () => {
  const src = (f) => import(pathToFileURL(path.join(__dirname, '..', f)).href);
  const { handleSync } = await src('server/src/sync.ts');
  const { syncStore } = await src('server/src/syncStore.ts');
  const { sqlFor, idStart } = await src('server/src/accounts.ts');
  const { newCodes } = await src('server/src/codes.ts');
  const { DatabaseSync } = require('node:sqlite');
  const { address: cloud } = (await src('src/lib/cloudAddress.ts')).cloudConfig(process.env);
  const db = new DatabaseSync(':memory:');
  const store = syncStore(async (sql, ...args) => db.prepare(sql).all(...args));
  const kept = new Map();
  const files = {
    put: async (at, body, size) => { kept.set(at, Buffer.from(await new Response(body).arrayBuffer())); return kept.get(at).length === size; },
    get: async (at) => (kept.has(at) ? { body: new Response(kept.get(at)).body, size: kept.get(at).length } : null),
    remove: async (all) => { for (const at of all) kept.delete(at); },
  };
  const limits = { devices: 6, links: 1, photo: 12e6, downloads: 3e9 };
  const server = { store, ownCode: 'HIVE CODE 2345', limits, photos: { files, bytes: 1e9, allBytes: 9e9 } };
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  const device = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    await ctx.route(cloud + '/**', async (route) => {
      const r = route.request(); const body = r.postDataBuffer();
      const response = await handleSync(new Request(r.url(), { method: r.method(), headers: { ...r.headers(), ...(body ? { 'content-length': String(body.length) } : {}) }, body: body || undefined }), server);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) }).catch(() => {});
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.card = p.getByRole('region', { name: 'Sync and backup' });
    p.tap = (name, where = p) => where.getByRole('button', { name, exact: true }).click();
    p.go = (to) => p.goto(`${BASE}/#${to}`);
    p.rows = (store) => p.evaluate((s) => new Promise((res) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => { const q = o.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { o.result.close(); res(q.result); }; }; }), store);
    p.batch = async (name) => { await p.go('/batches/new'); await p.getByLabel('Name', { exact: true }).fill(name); await p.tap('Start batch'); await until(() => !/new$/.test(p.url())); };
    p.shot = async (name) => { await p.waitForTimeout(350); await p.screenshot({ path: `${out}/synctesters-${name}.png` }); };
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const linkCode = async (p) => { await p.go('/more'); await p.tap('Link a device', p.card); const text = p.getByLabel('Link code'); await text.waitFor(); return flat(text); };
  const typeCode = async (p, code) => {
    await p.go('/more'); await p.tap('I already use it on another device', p.card);
    const s = p.getByRole('dialog', { name: 'Link this device' });
    await s.getByLabel('Code from your other device').fill(code); await p.tap('Link', s);
    return s;
  };

  // What turning it on says
  const phone = await device();
  await phone.batch('Orchard Cyser');
  await phone.go('/more'); await phone.tap('I have a code', phone.card);
  let s = phone.getByRole('dialog', { name: 'Turn on sync and backup' });
  ok(/30 days to change your mind/.test(await flat(s)) && /It’s still being tested\. Keep saving backup files too/.test(await flat(s)), 'turning it on says you can go back a day, and to keep saving backup files');
  ok(/For your own brew log only\. By turning it on you agree to the terms/.test(await flat(s)) && !/illegal/.test(await flat(s)), 'and what it’s for, and that you agree to the terms');
  ok((await s.getByRole('link', { name: 'terms' }).getAttribute('href')) === 'https://brewhive.app/terms.html#sync' && (await s.getByRole('link', { name: 'what we store' }).getAttribute('href')) === 'https://brewhive.app/privacy.html#sync', 'with links to them and to what’s stored');
  await phone.shot('1-turn-on');
  await s.getByLabel('Cloud code').fill('hive code 2345'); await phone.tap('Continue', s);
  await phone.getByLabel('Type its last 4 characters').fill((await flat(phone.locator('.sheet .sync-key'))).slice(-4)); await phone.tap('I saved it, turn on');
  await until(async () => /Up to date/.test(await flat(phone.card)));

  // The account number
  const id = db.prepare('SELECT id FROM sync_accounts').get().id;
  const number = `${id.slice(0, 4)}-${id.slice(4, 8)}`.toUpperCase();
  ok(await until(async () => (await flat(phone.card)).includes(`Account number${number}`)), 'the card shows the account number');
  await phone.tap('Copy the account number', phone.card);
  ok(await until(async () => (await phone.evaluate(() => navigator.clipboard.readText())) === number), 'which copies');
  await phone.card.scrollIntoViewIfNeeded(); await phone.shot('2-on');
  const fold = (open) => phone.card.getByRole('button', { name: 'Sync and backup', expanded: open }).click();
  await fold(true);
  ok(/Being tested ?Up to date · synced /.test(await flat(phone.card)) && (await phone.card.getByRole('button').count()) === 1, 'folded, the card says it’s up to date and when it synced');
  await phone.card.scrollIntoViewIfNeeded(); await phone.shot('2-folded'); await fold(false);

  // The time left, and a new code
  const lastDay = (days) => { const day = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10); db.prepare('UPDATE sync_accounts SET until = ?').run(day); return day; };
  const shown = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const plus = (day, days) => new Date(Date.parse(day) + days * 864e5).toISOString().slice(0, 10);
  const codes = await newCodes(2, 365); db.exec(codes.sql);
  ok(/Time leftNo end date/.test(await flat(phone.card)) && (await phone.card.getByRole('button', { name: 'Add a code' }).count()) === 0, 'a code without an end says so, with nothing to add to');
  const day = lastDay(23); await phone.reload();
  ok(await until(async () => (await flat(phone.card)).includes(`Time left23 days, until ${shown(day)}`)), 'the card shows the time left, and its last day');
  await phone.card.scrollIntoViewIfNeeded(); await phone.shot('2-time-left');
  await fold(true); ok(/Up to date · 23 days left/.test(await flat(phone.card)), 'and in the last 30 days when it’s folded'); await fold(false);
  await phone.tap('Add a code', phone.card);
  s = phone.getByRole('dialog', { name: 'Add a code' });
  ok((await flat(s)).includes(`runs until ${shown(day)}. The new code’s time starts when that ends`), 'adding a code says when its time starts');
  await s.getByLabel('Cloud code').fill('BREW-NOPE-NOPE'); await phone.tap('Add this code', s);
  ok(await until(async () => /That code doesn’t work/.test(await flat(s))), 'one that isn’t a code is caught');
  await s.getByLabel('Cloud code').fill(codes.codes[0].toLowerCase()); await phone.shot('2-add-code'); await phone.tap('Add this code', s);
  ok(await until(async () => (await flat(phone.card)).includes(`Time left388 days, until ${shown(plus(day, 365))}`)) && (await phone.getByText('365 days added').count()) === 1, 'and a good one adds its days after the ones there are');
  await fold(true); ok(/Up to date · synced /.test(await flat(phone.card)), 'with more than 30 left, the folded card says when it synced'); await fold(false);
  const ended = lastDay(-1); await phone.batch('Late Mead'); await phone.go('/more'); await phone.reload();
  ok(await until(async () => { const t = await flat(phone.card); return /Your time has run out/.test(t) && t.includes(`kept until at least ${shown(plus(ended, 90))}`) && !/Time left/.test(t); }), 'once the time is over, it says so, and how long the synced copy is kept');
  await phone.card.scrollIntoViewIfNeeded(); await phone.shot('2-ended');
  await fold(true); ok(/Your time has run out\. Open to see more/.test(await flat(phone.card)), 'folded too'); await fold(false);
  const sent = () => db.prepare('SELECT COUNT(*) AS n FROM sync_records').get().n;
  const waited = sent();
  await phone.tap('Add a code', phone.card); await s.getByLabel('Cloud code').fill(codes.codes[1]); await phone.tap('Add this code', s);
  ok(await until(async () => /Up to date.*Time left365 days/.test(await flat(phone.card)) && sent() > waited), 'a new code starts that day, and what waited is sent');

  // Paused, by the command in server/README.md
  const start = idStart(number);
  db.prepare(sqlFor.pause(start, new Date())).all();
  await phone.batch('Winter Mead'); await phone.go('/more'); await phone.tap('Sync now', phone.card);
  ok(await until(async () => /Sync is paused.*unusual activity on this account\. Your brew log is safe on this (phone|computer).*Please contact us/.test(await flat(phone.card))), 'a paused account says so, that the brew log is safe, and to contact us');
  const write = phone.card.getByRole('link', { name: 'Write to us' });
  ok((await write.getAttribute('href')) === `mailto:support@brewhive.app?subject=${encodeURIComponent(`Paused account ${number}`)}`, 'with a way to write to us about that account');
  ok((await phone.card.getByRole('button', { name: 'Link a device' }).count()) === 0 && (await phone.card.getByRole('button', { name: 'Turn off' }).count()) === 1, 'no device can be linked, and sync can be turned off here');
  await phone.card.scrollIntoViewIfNeeded(); await phone.shot('3-paused');
  await fold(true);
  ok(/Sync is paused\. Open to see more\./.test(await flat(phone.card)), 'folded, it still says it’s paused');
  await phone.go('/sync');
  ok(await until(async () => /unusual activity/.test(await flat(phone.card)) && /#\/more$/.test(phone.url())), 'and opening BrewHive to get to it opens it');
  await phone.reload(); await fold(false);
  ok((await until(async () => (await flat(phone.card)).includes(number) && /Sync is paused/.test(await flat(phone.card)))) && (await phone.rows('batches')).filter((x) => /Orchard Cyser|Winter Mead/.test(x.name)).length === 2, 'it still says so after a reload, with every batch there');
  db.prepare(sqlFor.resume(start)).all();
  await phone.tap('Check again', phone.card);
  ok(await until(async () => /Up to date/.test(await flat(phone.card)) && (await phone.card.getByRole('button', { name: 'Link a device' }).count()) === 1), 'once the pause ends, it syncs again');

  // Too many devices linked
  const pc = await device();
  await typeCode(pc, await linkCode(phone));
  ok(await until(async () => /Up to date/.test(await flat(pc.card)) && (await pc.rows('batches')).some((x) => x.name === 'Winter Mead')), 'a second device links, and gets what was added during the pause');
  const third = await device();
  s = await typeCode(third, await linkCode(phone));
  ok(await until(async () => { const t = await flat(s); return /Too many devices were linked to this account lately/.test(t) && t.includes(`account ${number}`); }), 'one too many in a month is told why, and the account number to give');
  await third.shot('4-links');

  // Too many photos in a day
  const records = () => db.prepare('SELECT COUNT(*) AS n FROM sync_records').get().n;
  const before = records();
  await phone.evaluate(async () => {
    const db = await new Promise((r) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => r(o.result); });
    const batch = await new Promise((r) => { const q = db.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => r(q.result[0]); });
    for (let i = 0; i < 3; i++) {
      const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d'); x.fillStyle = `hsl(${i * 90},60%,50%)`; x.fillRect(0, 0, 300, 200);
      const full = await (await new Promise((r) => c.toBlob(r, 'image/jpeg'))).arrayBuffer(); const at = new Date().toISOString();
      const t = db.transaction(['photos', 'photoFiles'], 'readwrite');
      t.objectStore('photos').put({ id: `photo-${i}`, batchId: batch.id, eventId: null, cellarId: null, recipeId: null, width: 300, height: 200, bytes: full.byteLength, quality: 'standard', caption: `Photo ${i}`, takenAt: `2026-12-01T10:0${i}`, frame: null, createdAt: at, updatedAt: at, deletedAt: null });
      t.objectStore('photoFiles').put({ id: `photo-${i}`, full, thumb: null });
      await new Promise((r) => { t.oncomplete = r; });
    }
    db.close();
  });
  await phone.reload(); await phone.tap('Sync now', phone.card);
  ok(await until(() => kept.size === 3 && records() === before + 3), 'three photos are sent, with their records');
  // The one that goes past it still comes.
  limits.downloads = 1;
  await pc.tap('Sync now', pc.card);
  ok(await until(async () => /A lot of photos were downloaded today\. The rest come tomorrow/.test(await flat(pc.card)) && /Up to date/.test(await flat(pc.card))), 'past a day’s downloads, the rest of the photos wait, and the brew log is up to date');
  ok((await pc.rows('photoFiles')).length === 1 && (await pc.rows('photos')).length === 3, 'one came, and the others are listed');
  await pc.card.scrollIntoViewIfNeeded(); await pc.shot('5-later');
  limits.downloads = 3e9;
  await pc.tap('Sync now', pc.card);
  ok(await until(async () => (await pc.rows('photoFiles')).length === 3 && !/come tomorrow/.test(await flat(pc.card))), 'and they come once they can');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
