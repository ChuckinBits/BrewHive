// Restoring a backup shows what's in it first: what's added, replaced, deleted or left as it is, by
// name, and nothing is saved until Restore. Settings come over only if you want them. A zip that
// would unpack to far more than a backup should is refused, and a real photo still restores.
const { chromium } = require('playwright');
const zlib = require('zlib');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
/** A zip of deflated files. `says` is the unpacked size it claims, when that isn't the truth. */
const zip = (files) => {
  const parts = [], dir = []; let at = 0;
  for (const { name, data, says = data.length } of files) {
    const packed = zlib.deflateRawSync(data, { level: 9 }), n = Buffer.from(name);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8); l.writeUInt32LE(zlib.crc32(data), 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(says, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(zlib.crc32(data), 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(says, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, packed); dir.push(c, n); at += 30 + n.length + packed.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
};
const T1 = '2026-01-02T00:00:00.000Z', T2 = '2099-01-02T00:00:00.000Z';
const wrap = (data) => ({ app: 'brewhive', formatVersion: 1, exportedAt: '2026-12-20T20:14:00.000Z', data });
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const sheet = p.locator('.sheet');
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const pick = (name, body) => p.locator('input[name=backup-file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)) });
  const button = (name) => sheet.getByRole('button', { name, exact: true });
  const stored = (store) => p.evaluate(async (store) => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); });
    db.close(); return all;
  }, store);
  const live = async (store) => (await stored(store)).filter((r) => !r.deletedAt);

  // A new device: all of it is added
  await p.goto(BASE + '/#/more'); await p.locator('input[name=backup-file]').waitFor({ state: 'attached' });
  const mead = { id: 'b1', name: 'Good mead', status: 'primary', startDate: '2026-01-01', og: 1.1, ingredients: [], createdAt: T1, updatedAt: T1 };
  const entry = (id) => ({ id, batchId: 'b1', type: 'gravity', date: '2026-01-05T09:00', value: 1.05, note: '', createdAt: T1, updatedAt: T1 });
  const recipe = (id, name, more) => ({ id, name, beverageType: 'mead', style: '', ingredients: [], steps: [], createdAt: T1, updatedAt: T1, ...more });
  const settings = [{ id: 'app', units: 'metric', theme: 'dark' }];
  await pick('first.json', wrap({ batches: [mead], events: [entry('e1')], recipes: [recipe('r1', 'Kept as it is'), recipe('r2', 'Old name'), recipe('r3', 'Test cider')], settings }));
  await sheet.waitFor();
  let t = await text(sheet);
  ok(/Restore this backup\?/.test(t) && /first\.json/.test(t) && /Saved Dec 20/.test(t), 'picking a file says its name and when it was saved');
  ok(/1Batches3Recipes0Photos/.test(t) && /Also 1 timeline entry\./.test(t), 'and what is in it');
  ok(/All of it is added/.test(t), 'on a new device, all of it is added');
  ok((await button('Save a backup of this device').count()) === 0, 'with nothing to lose, it does not offer to save a backup first');
  ok(/Only restore backups you trust/.test(t), 'it says to only restore backups you trust');
  ok((await stored('batches')).length === 0, 'nothing is saved yet');
  await button('Cancel').click(); await sheet.waitFor({ state: 'detached' });
  ok((await stored('batches')).length === 0 && (await stored('recipes')).length === 0, 'Cancel saves nothing');

  // Settings stay behind when switched off
  await pick('first.json', wrap({ batches: [mead], events: [entry('e1')], recipes: [recipe('r1', 'Kept as it is'), recipe('r2', 'Old name'), recipe('r3', 'Test cider')], settings }));
  const own = sheet.getByRole('switch', { name: "Use this backup's settings too" });
  ok((await own.getAttribute('aria-checked')) === 'true', "the backup's settings are on to start with");
  await own.click(); await button('Restore').click();
  await p.locator('.toast').filter({ hasText: 'Backup restored: 5 records' }).waitFor();
  ok((await live('batches')).length === 1 && (await live('recipes')).length === 3, 'Restore saves it all');
  ok(!(await stored('settings')).some((s) => s.units === 'metric' || s.theme === 'dark'), 'switched off, the settings here stay');

  // A device with brews: added, replaced, deleted, left
  const second = wrap({
    batches: [mead, { ...mead, id: 'b2', name: 'Cherry Bochet' }], events: [entry('e1'), { ...entry('e2'), batchId: 'b2' }, { ...entry('e3'), batchId: 'b2' }],
    recipes: [recipe('r1', 'Kept as it is', { updatedAt: T2 }), recipe('r2', '<b>New name</b>', { updatedAt: T2 }), recipe('r3', 'Test cider', { updatedAt: T2, deletedAt: T2 })], settings,
  });
  await pick('second.json', second); await sheet.waitFor(); t = await text(sheet);
  // Restoring added the OG's timeline entry for the first batch, so it isn't in the backup.
  ok(/3 added ?Cherry Bochet and 2 timeline entries/.test(t), 'it names what is added');
  ok(/1 replaced because the backup's copy is newer ?Old name/.test(t), 'what is replaced, by the name it has here');
  ok(/1 deleted because it was deleted in the backup ?Test cider/.test(t), 'what is deleted');
  ok(/Everything else here stays as it is ?3 in the backup are the same or newer here/.test(t), 'and that the rest stays: a newer copy with the same contents is not a change');
  ok(/This adds to what you have\. 1 recipe is replaced and 1 recipe is deleted\. The other 1 batch and 1 recipe stay\./.test(t), 'and what happens to your batches and recipes, in words');
  ok(/replaces and deletes things here/.test(t), 'the warning says it replaces and deletes');
  await p.waitForTimeout(300); // the sheet has slid up
  await p.screenshot({ path: `${out}/restore-changes.png` });
  await button('See every change').click(); t = await text(sheet);
  ok(/Every change/.test(t) && /Added · 3/.test(t) && /2 timeline entries · Cherry Bochet/.test(t) && /Old name · recipe ?here Jan [12]/.test(t) && /Test cider · recipe ?deleted Jan [12], 2099/.test(t), 'See every change lists them by name, with dates');
  await p.screenshot({ path: `${out}/restore-list.png` });
  await button('Back').click();
  const [dl] = await Promise.all([p.waitForEvent('download'), button('Save a backup of this device').click()]);
  ok(/^brewhive-backup-.*\.json$/.test(dl.suggestedFilename()) && (await button('Restore').count()) === 1, 'it saves a backup of this device first, and stays open');
  ok((await live('recipes')).some((r) => r.name === 'Old name'), 'still nothing changed');
  await button('Restore').click();
  await p.locator('.toast').filter({ hasText: 'Backup restored: 5 records' }).waitFor();
  const names = (await live('recipes')).map((r) => r.name).sort();
  ok(names.join() === '<b>New name</b>,Kept as it is' && (await live('batches')).length === 2, 'Restore does what it said');
  ok((await stored('settings')).some((s) => s.units === 'metric' && s.theme === 'dark'), 'and brings the settings when left on');

  // The same file again: nothing to do
  await pick('second.json', second); await sheet.waitFor(); t = await text(sheet);
  ok(!/ added|replaced|deleted/.test(t.replace(/Only restore.*/, '').replace('None of your batches or recipes are replaced or deleted', '')) && (await button('See every change').count()) === 0 && (await own.count()) === 0, 'the same backup again changes nothing, settings included');
  await button('Cancel').click();

  // Zips: a real photo inside restores; one that unpacks to far too much doesn't
  const jpeg = Buffer.from(await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 20, 20); const f = await new Promise((r) => c.toBlob(r, 'image/jpeg')); return [...new Uint8Array(await f.arrayBuffer())]; }));
  const withPhoto = (files) => zip([{ name: 'brewhive-backup.json', data: Buffer.from(JSON.stringify(wrap({ photos: files.map((f, i) => ({ id: 'ph' + i, file: f.name, batchId: 'b2', width: 40, height: 40, createdAt: T1, updatedAt: T1 })) }))) }, ...files]);
  const refusal = async (name, body) => {
    await pick(name, body); await sheet.waitFor(); const said = await text(sheet);
    ok(/can't be restored/.test(said) && /Nothing was changed/.test(said), `${name} (${Math.round(body.length / 1024)} KB) is refused`);
    ok((await stored('photos')).length === 0, 'and nothing is saved');
  };
  const huge = withPhoto([{ name: 'photos/a.jpg', data: Buffer.alloc(120 * 1024 * 1024) }]);
  await refusal('one-huge-photo.zip', huge);
  await p.screenshot({ path: `${out}/restore-refused.png` });
  await sheet.getByText('Close', { exact: true }).click();
  await refusal('many-big-photos.zip', withPhoto(Array.from({ length: 4 }, (_, i) => ({ name: `photos/${i}.jpg`, data: Buffer.alloc(30 * 1024 * 1024) }))));
  await sheet.getByText('Close', { exact: true }).click();
  await pick('lies.zip', withPhoto([{ name: 'photos/a.jpg', data: Buffer.alloc(120 * 1024 * 1024), says: 1000 }])); await button('Restore').click();
  await p.locator('.toast').filter({ hasText: "Skipped 1 record that couldn't be read" }).waitFor();
  ok((await stored('photos')).length === 0, 'a photo that unpacks to more than it says is stopped and left out');
  await pick('zipped-again.zip', withPhoto([{ name: 'photos/a.jpg', data: jpeg }])); await sheet.waitFor();
  ok(/1 added ?1 photo/.test(await text(sheet)), 'a backup unzipped and zipped again opens');
  await button('Restore').click();
  ok(await until(async () => { const f = await stored('photoFiles'); return f.length === 1; }), 'and its photo comes back');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
