const { chromium } = require('playwright');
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
// How far the first sync is, with a real server (see sync.cjs) that waits, or drops the connection, when told to.
(async () => {
  const src = (f) => import(pathToFileURL(path.join(__dirname, '..', f)).href);
  const { handleSync } = await src('server/src/sync.ts');
  const { sqliteSync } = await src('server/src/node.ts');
  const { address: cloud } = (await src('src/lib/cloudAddress.ts')).cloudConfig(process.env);
  const server = { store: sqliteSync(), ownCode: 'HIVE CODE 2345' };
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  /** Asked before each request for records: false drops it. */
  let gate = async () => true;
  const hold = () => { let open; const opened = new Promise((r) => { open = r; }); return { open, opened }; };
  const device = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
    await ctx.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    await ctx.route(cloud + '/**', async (route) => {
      const r = route.request();
      if (/\/sync\/records/.test(r.url()) && !(await gate(r.method()))) return route.abort();
      const response = await handleSync(new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.postData() || undefined }), server);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) }).catch(() => {});
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.card = p.getByRole('region', { name: 'Sync and backup' });
    p.bar = p.getByRole('progressbar', { name: 'First sync' });
    p.at = async () => ({ done: Number(await p.bar.getAttribute('aria-valuenow')), of: Number(await p.bar.getAttribute('aria-valuemax')) });
    // Everything the status and the bar ever said
    p.watch = () => p.evaluate(() => {
      window.__said = []; window.__counts = [];
      new MutationObserver(() => {
        const said = document.querySelector('.sync-status strong')?.textContent; const count = document.querySelector('.sync-bar')?.getAttribute('aria-valuenow');
        if (said && window.__said.at(-1) !== said) window.__said.push(said);
        if (count && window.__counts.at(-1) !== Number(count)) window.__counts.push(Number(count));
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    });
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

  const phone = await device();
  await phone.goto(`${BASE}/#/batches/new`); await phone.getByLabel('Name', { exact: true }).fill('Orchard Cyser'); await phone.getByRole('button', { name: 'Start batch' }).click(); await until(() => !/new$/.test(phone.url()));
  await phone.evaluate(() => new Promise((done) => {
    const o = indexedDB.open('brewhive');
    o.onsuccess = () => {
      const t = o.result.transaction(['batches', 'events'], 'readwrite'); const all = t.objectStore('batches').getAll();
      all.onsuccess = () => { const at = new Date().toISOString(); for (let i = 0; i < 300; i++) t.objectStore('events').put({ id: `note-${i}`, batchId: all.result[0].id, type: 'note', date: '2026-12-01T10:00', value: null, note: `Note ${i}`, createdAt: at, updatedAt: at, deletedAt: null }); };
      t.oncomplete = () => { o.result.close(); done(); };
    };
  }));

  // Turning it on, with a server that takes its time
  await phone.goto(`${BASE}/#/sync`); await phone.watch();
  let first = hold(); let second = hold(); let posts = 0;
  gate = async (method) => { if (method === 'GET') { await first.opened; return true; } if (++posts === 1) return true; await second.opened; return false; };
  await phone.card.getByRole('button', { name: 'I have a code' }).click();
  await phone.getByLabel('Cloud code').fill('hive code 2345'); await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Type its last 4 characters').fill((await flat(phone.locator('.sheet .sync-key'))).slice(-4)); await phone.getByRole('button', { name: 'I saved it, turn on' }).click();
  ok(await until(async () => /Syncing for the first time….*0 of 30\d.*You can use BrewHive meanwhile\. Keep it open until this is done/.test(await flat(phone.card))), 'the first sync says so, with nothing done yet');
  const { of } = await phone.at();
  first.open();
  ok(await until(async () => (await phone.at()).done === 200), `the count goes up as it's sent: 200 of ${of}`);
  await phone.waitForTimeout(300); await phone.card.scrollIntoViewIfNeeded(); await phone.screenshot({ path: `${out}/firstsync-on.png` });

  // The connection drops partway
  second.open();
  ok(await until(async () => /The first sync isn’t finished.*200 of 30\d.*BrewHive Cloud can’t be reached right now\. It carries on from here by itself, and nothing is lost/.test(await flat(phone.card))), 'stopping partway says why, how far it got, and that it carries on');
  await phone.screenshot({ path: `${out}/firstsync-stopped.png` });
  await phone.reload(); await phone.watch();
  ok(await until(async () => /The first sync isn’t finished.*200 of 30\d/.test(await flat(phone.card))), 'it still knows how far it was after a reload');
  gate = async () => true;
  await phone.card.getByRole('button', { name: 'Sync now' }).click();
  ok(await until(async () => /Up to date · synced just now/.test(await flat(phone.card))) && (await phone.bar.count()) === 0, 'it carries on, and then it’s up to date, without a bar');
  ok((await phone.evaluate(() => window.__said)).at(-1) === 'Up to date', 'and only then');

  // Linking another device
  await phone.card.getByRole('button', { name: 'Link a device' }).click();
  const code = phone.getByLabel('Link code'); await code.waitFor();
  const link = await flat(code);
  const pc = await device();
  await pc.goto(`${BASE}/#/sync`); await pc.watch();
  first = hold(); let gets = 0;
  // It looks at everything first, then takes it.
  gate = async (method) => { if (method === 'GET' && ++gets > 1) await first.opened; return true; };
  await pc.card.getByRole('button', { name: 'I already use it on another device' }).click();
  const sheet = pc.getByRole('dialog', { name: 'Link this device' });
  await sheet.getByLabel('Code from your other device').fill(link); await sheet.getByRole('button', { name: 'Link', exact: true }).click();
  ok(await until(async () => /Getting your brew log….*0 of 30\d.*Keep BrewHive open until this is done/.test(await flat(sheet))), 'linking shows a count in the sheet too');
  // This device's settings are one more to send.
  const all = Number(await sheet.getByRole('progressbar').getAttribute('aria-valuemax'));
  ok(all === of || all === of + 1, `out of all there is: ${all}`);
  await pc.waitForTimeout(300); await pc.screenshot({ path: `${out}/firstsync-linking.png` });
  first.open();
  ok(await until(async () => /Up to date/.test(await flat(pc.card)) && (await sheet.count()) === 0), 'then it closes, and this one is up to date too');
  const { said, counts } = await pc.evaluate(() => ({ said: window.__said, counts: window.__counts }));
  ok(counts.some((n) => n > 0 && n < all) && counts.at(-1) <= all && counts.every((n, i) => !i || n >= counts[i - 1]), `the count only went up, and never past the end: ${counts.join(', ')}`);
  ok(said.at(-1) === 'Up to date' && said.indexOf('Up to date') === said.length - 1, `and it never said Up to date before it was over: ${said.join(', ')}`);
  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
