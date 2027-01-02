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
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// Sync and backup: in More for everyone, turning it on with a code and a recovery
// key, linking a second device by code and a third by QR code, putting two brew logs together, changes
// going both ways, working offline, the same thing changed on two devices, removing a device, getting
// back in with the key, a new key, turning it off, and erasing one device without emptying the others.
// The server is the real one (server/src), answering for its address here, with its database in memory.
(async () => {
  const src = (f) => import(pathToFileURL(path.join(__dirname, '..', f)).href);
  const { handleSync } = await src('server/src/sync.ts');
  const { sqliteSync } = await src('server/src/node.ts');
  const { cloudConfig } = await src('src/lib/cloudAddress.ts');
  const { address: cloud } = cloudConfig(process.env);
  const server = { store: sqliteSync(), ownCode: 'HIVE CODE 2345' };
  const seen = [];
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  const pages = [];
  const device = async ({ welcome = false, wide = false } = {}) => {
    const ctx = await b.newContext({ viewport: wide ? { width: 1100, height: 850 } : { width: 390, height: 844 }, locale: 'en-US', acceptDownloads: true, serviceWorkers: 'block', ...(wide ? {} : { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' }) });
    await ctx.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
    if (welcome) await ctx.addInitScript(() => { window.__brewhiveWelcome = true; });
    await ctx.addInitScript(() => { window.print = () => { window.__printed = true; }; });
    await ctx.route(cloud + '/**', async (route) => {
      const r = route.request();
      if (ctx.down) return route.abort();
      seen.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() || '' });
      const response = await handleSync(new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.postData() || undefined }), server);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000); p.ctx = ctx; pages.push(p);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push('console: ' + m.text()));
    p.card = p.getByRole('region', { name: 'Sync and backup' });
    p.sheet = (name) => p.getByRole('dialog', { name });
    p.shot = async (name) => { await p.waitForTimeout(350); return p.screenshot({ path: `${out}/sync-${name}.png` }); };
    p.tap = (name, where = p) => where.getByRole('button', { name, exact: typeof name === 'string' }).click();
    p.go = async (to) => { await p.goto(`${BASE}/#${to}`); };
    // Changes go a couple of seconds later by themselves. The button doesn't wait.
    p.sync = async () => { await p.go('/sync'); const at = async () => (await p.rows('sync'))[0]?.syncedAt; const before = await at(); await p.tap('Sync now', p.card); await until(async () => (await at()) !== before); };
    p.rows = (store) => p.evaluate((s) => new Promise((res, rej) => { const o = indexedDB.open('brewhive'); o.onerror = () => rej(o.error); o.onsuccess = () => { const q = o.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { o.result.close(); res(q.result); }; }; }), store);
    p.batch = async (name) => (await p.rows('batches')).find((x) => x.name === name && !x.deletedAt);
    p.edit = async (name, fill) => { await p.go('/'); await p.go(`/batches/${(await p.batch(name)).id}/edit`); await fill(); await p.tap('Save changes'); await until(() => !/edit$/.test(p.url())); };
    return p;
  };
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const newBatch = async (p, name) => { await p.go('/batches/new'); await p.getByLabel('Name', { exact: true }).fill(name); await p.tap('Start batch'); await until(() => !/new$/.test(p.url())); };

  // Off to start
  const phone = await device();
  await newBatch(phone, 'Orchard Cyser');
  await phone.go('/more');
  const row = (p) => p.getByRole('link', { name: /^Sync and backup/ });
  ok(await until(async () => /^Sync and backup Being testedOff\. The same brew log on your phone and computer/.test(await flat(row(phone)))), 'More has a row for it, off and being tested');
  await phone.shot('1-more'); await row(phone).click();
  ok(await until(async () => /Keep the same brew log on your phone and computer, with a copy in BrewHive Cloud that only you can read\. For now it takes a code from us/.test(await flat(phone.card)) && /#\/sync$/.test(phone.url())), 'which opens its page, saying what it does');
  await phone.shot('1-off');
  ok(seen.length === 0, 'with nothing sent anywhere');

  // Turning it on
  await phone.tap('I have a code', phone.card);
  let s = phone.sheet('Turn on sync and backup');
  ok(/cellar, photos and the rest/.test(await flat(s)) && /No email or password needed/.test(await flat(s)), 'turning it on says what syncs, and that it takes no email');
  await phone.tap('Continue', s);
  ok(/Type the code first/.test(await flat(s)), 'it needs a code');
  await phone.shot('2-turn-on');
  await s.getByLabel('Cloud code').fill('WRONG CODE'); await phone.tap('Continue', s);
  s = phone.sheet('Save your recovery key');
  const key = (await flat(s.locator('.sync-key')));
  ok(/^([0-9A-Z]{4} ){6}[0-9A-Z]{4}$/.test(key) && /We don’t have it and can’t reset it/.test(await flat(s)), 'then shows the recovery key, and says nobody can reset it');
  await phone.shot('3-key');
  const [file] = await Promise.all([phone.waitForEvent('download'), phone.tap('Save as a file', s)]);
  const keyFile = await file.path();
  ok(file.suggestedFilename() === 'brewhive-recovery-key.txt' && fs.readFileSync(keyFile, 'utf8').includes(key), 'it saves as a file');
  await phone.tap('Print', s);
  await phone.emulateMedia({ media: 'print' });
  ok((await phone.evaluate(() => window.__printed)) && (await phone.locator('.key-print').isVisible()) && !(await phone.locator('#root').isVisible()), 'and prints on its own, without the page behind it');
  await phone.emulateMedia({ media: null });
  const last = s.getByLabel('Type its last 4 characters');
  await last.fill('0000'); await phone.tap('I saved it, turn on', s);
  ok(/isn’t the end of this key/.test(await flat(s)) && seen.length === 0, 'it checks the key was saved before sending anything');
  await last.fill(key.slice(-4).toLowerCase()); await phone.tap('I saved it, turn on', s);
  s = phone.sheet('Turn on sync and backup');
  ok(await until(async () => /That code doesn’t work/.test(await flat(s))), 'a code that isn’t one goes back to the code');
  await s.getByLabel('Cloud code').fill('hive-code-2345'); await phone.tap('Continue', s);
  s = phone.sheet('Save your recovery key');
  ok((await flat(s.locator('.sync-key'))) === key, 'with the same recovery key as before');
  await s.getByLabel('Type its last 4 characters').fill(key.slice(-4)); await phone.tap('I saved it, turn on', s);
  ok(await until(async () => /Up to date\s*Synced just now/.test(await flat(phone.card))), 'with a good code it’s on, and up to date');
  ok(await until(async () => /DevicesPhoneThis phone/.test(await flat(phone.card))) && /Saved [A-Z][a-z]+ \d/.test(await flat(phone.card)), 'it says what this device is called and when the key was saved');
  await phone.waitForTimeout(300); await phone.shot('4-on');
  await phone.getByRole('link', { name: 'Open backup files, in More' }).click();
  ok(await until(async () => (await phone.getByText(/Your brew log syncs, with its photos\. A backup file is a copy you keep yourself/).count()) === 1), 'and it leads to Backup files, which says what a file is still for');
  ok(await until(() => phone.evaluate(() => { const r = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Backup files').getBoundingClientRect(); return r.top > 0 && r.bottom < window.innerHeight; })), 'on screen');
  const everything = () => seen.map((r) => r.body).join('\n');
  ok(seen.some((r) => r.path === '/sync/records' && r.method === 'POST') && !/Orchard|Cyser|Phone/.test(everything()) && !everything().includes(key) && !everything().includes(key.replaceAll(' ', '')), 'nothing readable was sent, and never the key');

  // A second device, with a brew log of its own
  const code = async (p) => { await p.go('/sync'); await p.tap('Link a device', p.card); const at = p.sheet('Link a device'); const text = at.getByLabel('Link code'); await text.waitFor(); return flat(text); };
  let link = await code(phone);
  s = phone.sheet('Link a device');
  ok(/^([0-9A-Z]{4} ){2}[0-9A-Z]{4}$/.test(link) && (await s.getByRole('img', { name: /QR code/ }).count()) === 1 && /Works once, for the next (10:00|9:5\d)/.test(await flat(s)), 'Link a device shows a code, its QR code and how long it works');
  await phone.shot('5-link');
  const pc = await device({ wide: true });
  await newBatch(pc, 'Harvest Cyser');
  await pc.go('/sync'); await pc.tap('I already use it on another device', pc.card);
  s = pc.sheet('Link this device');
  ok((await s.getByLabel('Name this device').inputValue()) === 'Computer', 'the other device suggests a name for itself');
  await s.getByLabel('Code from your other device').fill('ABCD'); await pc.tap('Link', s);
  ok(await until(async () => /A code has 12 letters and digits/.test(await flat(s))), 'half a code is caught');
  await s.getByLabel('Code from your other device').fill('ABCD EFGH JKMN'); await pc.tap('Link', s);
  ok(await until(async () => /may have been used, or run out after 10 minutes/.test(await flat(s))), 'and a wrong one says why it may not work');
  await s.getByLabel('Code from your other device').fill(link.toLowerCase()); await pc.tap('Link', s);
  s = pc.sheet('Put these together?'); await s.waitFor();
  ok(/1 added here/.test(await flat(s)) && /1 added to your other devices/.test(await flat(s)), 'with a brew log on both, it says what goes where first');
  await pc.shot('6-together');
  ok(!(await pc.batch('Orchard Cyser')) && !(await pc.batch('Harvest Cyser')).syncedAt, 'and nothing has changed yet');
  await pc.tap('Close', s);
  ok(await until(async () => (await pc.card.getByRole('button', { name: 'I have a code' }).count()) === 1), 'closing it leaves this device as it was');
  await phone.sheet('Link a device').waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  if (await phone.sheet('Link a device').count()) await phone.tap('Cancel', phone.sheet('Link a device'));
  link = await code(phone);
  await pc.tap('I already use it on another device', pc.card);
  s = pc.sheet('Link this device');
  await s.getByLabel('Code from your other device').fill(link); await pc.tap('Link', s);
  s = pc.sheet('Put these together?'); await s.waitFor();
  const [backup] = await Promise.all([pc.waitForEvent('download'), pc.tap(/Save a backup of this computer first/, s)]);
  const backupPath = await backup.path();
  ok(/^brewhive-backup/.test(backup.suggestedFilename()), 'it can save a backup first');
  await pc.tap('Put them together', s); await s.waitFor({ state: 'detached' });
  ok(await until(async () => (await pc.batch('Orchard Cyser')) && (await pc.batch('Harvest Cyser'))), 'then this device has both');
  ok(await until(async () => (await phone.sheet('Link a device').count()) === 0), 'the first one notices, and closes the code');
  ok(await until(async () => await phone.batch('Harvest Cyser')), 'and gets the other’s batch by itself');
  ok(!/dataKey|recovery|"sync/i.test(fs.readFileSync(backupPath).toString('latin1')), 'a backup has no keys in it');

  // Changes both ways
  await phone.edit('Orchard Cyser', () => phone.getByLabel('Notes').fill('Dry cyser'));
  await phone.sync(); await pc.sync();
  ok(await until(async () => (await pc.batch('Orchard Cyser')).notes === 'Dry cyser'), 'an edit on one device shows on the other');
  await newBatch(pc, 'From the computer');
  await pc.go('/');
  ok(await until(async () => (await server.store.read((await accountOf()), 0, 1e9)).records.length > 0), 'the server keeps the records');
  await pc.sync(); await phone.sync(); await phone.go('/');
  ok(await until(async () => (await phone.locator('.shelf-item', { hasText: 'From the computer' }).count()) === 1), 'and the other way, on the shelf');
  ok((await phone.rows('events')).filter((e) => e.type === 'gravity' || e.kind === 'og').length === (await pc.rows('events')).filter((e) => e.type === 'gravity' || e.kind === 'og').length, 'with the same timeline on both');

  // By itself, a moment after a change
  await phone.edit('Orchard Cyser', () => phone.getByLabel('Notes').fill('Dry and still')); await phone.evaluate(() => document.activeElement?.blur());
  const sent = seen.length;
  ok(await until(async () => seen.slice(sent).some((r) => r.method === 'POST' && r.path === '/sync/records')), 'a change goes by itself a moment later');
  await phone.sync(); await pc.sync();

  // In the background, where a phone can pause it at any moment
  const show = (p, state) => p.evaluate((v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, state);
  await phone.go('/sync'); await show(phone, 'hidden');
  await pc.edit('From the computer', () => pc.getByLabel('Notes').fill('While the phone was away')); await pc.sync();
  const asked = seen.length;
  await phone.tap('Sync now', phone.card);
  await until(async () => seen.length > asked && (await phone.card.getByRole('button', { name: 'Sync now' }).isEnabled())); await phone.waitForTimeout(500);
  ok((await phone.batch('From the computer')).notes !== 'While the phone was away' && !/Not syncing/.test(await flat(phone.card)), 'in the background, nothing from other devices is saved, and that’s not a problem');
  await show(phone, 'visible');
  ok(await until(async () => (await phone.batch('From the computer')).notes === 'While the phone was away'), 'it comes in once BrewHive is back in front');
  // Another window that got paused while it was syncing
  await phone.sync();
  const other = await phone.ctx.newPage(); await other.goto(`${BASE}/manifest.webmanifest`);
  await other.evaluate(() => new Promise((got) => { void navigator.locks.request('brewhive-sync', () => { got(); return new Promise(() => {}); }); }));
  await phone.evaluate(() => { const wait = window.setTimeout; window.setTimeout = (f, ms, ...rest) => wait(f, ms === 30_000 ? 300 : ms, ...rest); });
  await phone.tap('Sync now', phone.card);
  ok(await until(async () => /Another BrewHive window on this device is still syncing, or paused/.test(await flat(phone.card))), 'a paused window that was syncing is named, instead of waiting for it for ever');
  await other.close(); await phone.sync();
  ok(await until(async () => /Up to date/.test(await flat(phone.card))), 'and closing it is enough');

  // Offline
  phone.ctx.down = true; await phone.ctx.setOffline(true);
  await phone.evaluate(() => { window.location.hash = '#/'; });
  const off = async (p, name, fill) => { const { id } = await p.batch(name); await p.evaluate((h) => { window.location.hash = h; }, `#/batches/${id}/edit`); await fill(); await p.tap('Save changes'); await until(() => !/edit$/.test(p.url())); await p.evaluate(() => { window.location.hash = '#/sync'; }); };
  await off(phone, 'Orchard Cyser', () => phone.getByLabel('Notes').fill('Sweet on the phone'));
  ok(await until(async () => /Waiting for the internet.*1 change is saved on this phone and will sync when you’re back online\. Last synced/.test(await flat(phone.card))), 'offline, it says what’s waiting and when it last synced');
  await phone.card.scrollIntoViewIfNeeded(); await phone.shot('7-offline');
  // The same thing on the other meanwhile
  await pc.edit('Orchard Cyser', async () => { await pc.getByLabel('Notes').fill('Sweet on the computer'); await pc.getByLabel('Name', { exact: true }).fill('Orchard Cyser 2'); });
  await pc.sync();
  phone.ctx.down = false; await phone.ctx.setOffline(false);
  ok(await until(async () => /Up to date/.test(await flat(phone.card))), 'back online, it catches up by itself');
  const clash = phone.card.getByRole('button', { name: '1 thing changed on two devices' });
  ok(await until(async () => (await clash.count()) === 1) && (await phone.batch('Orchard Cyser 2')).notes === 'Sweet on the computer', 'the newer notes are used, and it says one thing was changed on both');
  await clash.click();
  s = phone.sheet('Changed on two devices');
  ok(/Orchard Cyser 2 was edited on two devices/.test(await flat(s)) && /Notes/.test(await flat(s)) && /Sweet on the computer/.test(await flat(s)) && /Sweet on the phone/.test(await flat(s)), 'both are shown');
  await phone.shot('8-clash');
  await phone.tap('Use this', s); await s.waitFor({ state: 'detached' });
  ok(await until(async () => (await phone.batch('Orchard Cyser 2')).notes === 'Sweet on the phone' && (await clash.count()) === 0), 'Use this puts the other one back');
  await phone.sync(); await pc.sync();
  ok(await until(async () => (await pc.batch('Orchard Cyser 2')).notes === 'Sweet on the phone'), 'on every device');
  ok((await pc.card.getByRole('button', { name: /changed on two devices/ }).count()) === 0, 'and doesn’t ask again');

  // The devices
  s = phone.getByRole('region', { name: 'Devices' }); await s.getByRole('listitem').nth(1).waitFor();
  ok(/Phone.*This phone/.test(await flat(s)) && /Computer.*Last here today/.test(await flat(s)) && (await s.getByRole('listitem').count()) === 2, 'the devices are listed, without the one that was cancelled');
  await phone.shot('9-devices');
  await phone.tap('Remove Computer', s);
  let sure = phone.sheet('Remove Computer?');
  ok(/What’s already on it stays on it/.test(await flat(sure)), 'removing one says what’s on it stays');
  await phone.tap('Remove', sure); await sure.waitFor({ state: 'detached' });
  ok(await until(async () => (await s.getByRole('listitem').count()) === 1), 'it’s off the list');
  await pc.go('/sync'); await pc.tap('Sync now', pc.card);
  ok(await until(async () => /This device isn’t linked any more/.test(await flat(pc.card))) && (await pc.batch('Orchard Cyser 2')), 'the removed one says so, and keeps its brew log');
  await pc.shot('10-removed');
  await pc.tap('OK, leave it off', pc.card);
  ok(await until(async () => /Keep the same brew log/.test(await flat(pc.card))), 'and can leave it off');

  // By QR code, on a device that's never had BrewHive
  link = await code(phone);
  const third = await device({ welcome: true });
  await third.goto(`${BASE}/#/sync/${link.replaceAll(' ', '')}`);
  s = third.sheet('Link this device'); await s.waitFor();
  ok((await s.getByLabel('Code from your other device').inputValue()) === link && (await third.getByRole('button', { name: /^Already have a brew log/ }).count()) === 1, 'the QR code opens the welcome with the code filled in');
  await third.shot('11-scanned');
  await s.getByLabel('Name this device').fill('Tablet'); await third.tap('Link', s);
  ok(await until(async () => (await third.locator('.shelf-item').count()) === 3), 'with nothing there, it links without asking and opens the shelf');
  await third.reload(); await third.locator('.shelf-item').first().waitFor();
  ok((await third.getByRole('button', { name: /^Already have a brew log/ }).count()) === 0, 'and there’s no welcome after that');
  ok(await until(async () => (await phone.sheet('Link a device').count()) === 0), 'the code closes on the first');

  // A new recovery key
  await third.go('/sync'); await third.tap('Make a new one', third.card);
  s = third.sheet('Make a new recovery key?'); await third.tap('Make a new one', s);
  s = third.sheet('Save your new key');
  const key2 = await flat(s.locator('.sync-key'));
  await s.getByLabel('Type its last 4 characters').fill(key2.slice(-4)); await third.tap('I saved it, use this one', s); await s.waitFor({ state: 'detached' });
  ok(key2 !== key, 'any linked device can make a new recovery key');

  // Getting back in with it
  const fresh = await device({ welcome: true });
  await fresh.goto(`${BASE}/#/sync`); await fresh.getByRole('button', { name: /^Already have a brew log/ }).click();
  await fresh.getByRole('button', { name: /^Sync with another device/ }).click();
  await fresh.tap('I only have my recovery key', fresh.sheet('Link this device'));
  s = fresh.sheet('Use your recovery key');
  await s.locator('textarea').fill(key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A')); await fresh.tap('Get my brew log back', s);
  ok(await until(async () => /That key has a mistake in it/.test(await flat(s))), 'a mistyped key is caught on the device');
  await s.getByLabel('Recovery key file').setInputFiles({ name: 'key.txt', mimeType: 'text/plain', buffer: fs.readFileSync(keyFile) });
  ok(await until(async () => (await s.locator('textarea').inputValue()) === key), 'the saved file fills it in');
  await fresh.tap('Get my brew log back', s);
  ok(await until(async () => /No synced brew log has this key/.test(await flat(s))), 'the old key has stopped working');
  await fresh.shot('12-key');
  await s.locator('textarea').fill(key2.toLowerCase()); await fresh.tap('Get my brew log back', s);
  s = fresh.sheet('Welcome back'); await s.waitFor();
  ok(/3Batches/.test((await flat(s)).replace(/ /g, '')) && /Phone/.test(await flat(s)) && /Tablet/.test(await flat(s)), 'the new one brings everything back, and lists the old devices');
  await fresh.shot('13-back');
  await fresh.tap('Remove Phone', s); sure = fresh.sheet('Remove Phone?'); await fresh.tap('Remove', sure); await sure.waitFor({ state: 'detached' });
  await fresh.tap('Done', s);
  ok(await until(async () => (await fresh.locator('.shelf-item').count()) === 3), 'then the shelf opens with all of it');

  // Erasing one device doesn't empty the others
  await fresh.go('/settings'); await fresh.tap(/Erase everything/);
  sure = fresh.getByRole('dialog');
  ok(/This device stops syncing first, so your other devices and the synced copy keep everything/.test(await flat(sure)), 'erasing says the other devices keep everything');
  await sure.getByRole('button', { name: /Erase/ }).last().click();
  ok(await until(async () => (await fresh.rows('batches')).filter((x) => !x.deletedAt).length === 0 && (await fresh.rows('sync')).length === 0), 'it’s empty and unlinked');
  await third.sync();
  ok((await third.rows('batches')).filter((x) => !x.deletedAt).length === 3, 'and the other still has all of its batches');

  // Off, and off everywhere
  await third.tap('Turn off sync', third.card); s = third.sheet('Turn off sync?');
  await third.shot('14-off');
  await third.tap('Delete the synced copy', s); s = third.sheet('Delete the synced copy?');
  ok(/Each one keeps the brew log it has/.test(await flat(s)), 'deleting the synced copy says what happens');
  const id = await accountOf();
  await third.tap('Delete the synced copy', s); await s.waitFor({ state: 'detached' });
  ok((await server.store.size(id)).records === 0 && (await third.rows('batches')).filter((x) => !x.deletedAt).length === 3, 'the server has nothing left, and the device has it all');

  // Simple mode has it too
  await third.go('/settings'); await third.tap('Simple'); await third.go('/more');
  ok(await until(async () => (await row(third).count()) === 1), 'it’s in Simple too');

  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();

  /** The only account there is. */
  async function accountOf() {
    for (const p of pages) {
      const [state] = await p.rows('sync').catch(() => []);
      if (!state?.token) continue;
      const { createHash } = require('crypto');
      const found = await server.store.device(createHash('sha256').update(state.token).digest('base64url'));
      if (found) return found.account.id;
    }
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
