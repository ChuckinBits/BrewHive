const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Backups with photos: a zip of the JSON and the photos as JPEGs. More says how big it is, offers
// one without photos, and says when it's large; restoring brings the photos back byte for byte,
// with new thumbnails. Old JSON backups still restore.
const fs = require('fs');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  /** Adds photos straight to the database: JPEGs drawn in the page, `kb` roughly each. */
  const addPhotos = (list) => p.evaluate(async (list) => {
    const jpeg = (seed, w, h) => new Promise((r) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${(i * 37 + seed * 91) % 360},70%,${30 + (i % 40)}%)`; x.fillRect((i * 53) % w, (i * 97) % h, 9 + (i % 23), 9 + (i % 17)); }
      c.toBlob(r, 'image/jpeg', 0.95);
    });
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const now = new Date().toISOString();
    const batches = await new Promise((r) => { const q = db.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => r(q.result); });
    const records = [];
    for (const [i, item] of list.entries()) {
      const blob = await jpeg(i + item.seed, item.w, item.h);
      records.push({ id: item.id, createdAt: now, updatedAt: now, deletedAt: item.deleted ? now : null, batchId: batches[0].id, eventId: null, cellarId: null, recipeId: null,
        width: item.w, height: item.h, bytes: item.deleted ? 0 : blob.size, quality: 'standard', caption: item.caption || '', takenAt: now.slice(0, 16), full: item.deleted ? null : await blob.arrayBuffer() });
    }
    await new Promise((r) => {
      const tx = db.transaction(['photos', 'photoFiles'], 'readwrite');
      for (const { full, ...rec } of records) { tx.objectStore('photos').put(rec); if (full) tx.objectStore('photoFiles').put({ id: rec.id, full, thumb: full }); }
      tx.oncomplete = r;
    });
    db.close();
    return records.map((r) => r.bytes);
  }, list);
  const storedPhotos = () => p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => r(q.result); });
    const files = await new Promise((r) => { const q = db.transaction('photoFiles').objectStore('photoFiles').getAll(); q.onsuccess = () => r(q.result); });
    db.close();
    const sum = (buf) => { if (!buf) return null; const a = new Uint8Array(buf); let h = 0; for (const v of a) h = (h * 31 + v) >>> 0; return `${a.length}:${h}`; };
    return all.map((r) => { const f = files.find((x) => x.id === r.id); return { id: r.id, deleted: !!r.deletedAt, blob: sum(f && f.full), thumb: f && f.thumb ? f.thumb.byteLength : 0, caption: r.caption, batchId: r.batchId }; });
  });

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // No photos: one backup button, as before, saving JSON
  await p.goto(BASE + '/#/more');
  const save = p.getByRole('button', { name: /^Save a backup file/ });
  await save.waitFor();
  ok((await p.getByRole('button', { name: /without photos/ }).count()) === 0, 'with no photos: no "without photos" button');
  ok(!/photo/.test(await text(save)), 'and no size on the button');

  // Photos: the button gives the size and count; a second one leaves them out
  await addPhotos([{ id: 'ph-1', seed: 1, w: 1600, h: 1200, caption: 'Day one' }, { id: 'ph-2', seed: 2, w: 1200, h: 1600 }, { id: 'ph-gone', seed: 3, w: 400, h: 300, deleted: true }]);
  await p.reload(); await save.waitFor();
  ok(await until(async () => /about [\d.]+ (KB|MB) · 2 photos/.test(await text(save))), 'Save a backup file says its size and 2 photos: ' + await text(save));
  const without = p.getByRole('button', { name: /^Save a backup without photos/ });
  ok(/about [\d.]+ KB/.test(await text(without)), 'Save a backup without photos says its size: ' + await text(without));
  ok((await p.getByRole('note').filter({ hasText: 'large' }).count()) === 0, 'no "large" note for a small backup');
  const before = await storedPhotos();

  const [dl] = await Promise.all([p.waitForEvent('download'), save.click()]);
  ok(/^brewhive-backup-\d{4}-\d\d-\d\d\.zip$/.test(dl.suggestedFilename()), 'with photos it saves a zip: ' + dl.suggestedFilename());
  const zipFile = `${out}/photos-backup.zip`; await dl.saveAs(zipFile);
  const listing = require('child_process').execFileSync('unzip', ['-l', zipFile]).toString();
  ok(/brewhive-backup\.json/.test(listing) && /photos\/ph-1\.jpg/.test(listing) && /photos\/ph-2\.jpg/.test(listing) && !/ph-gone\.jpg/.test(listing), 'it holds brewhive-backup.json and photos/ph-1.jpg and ph-2.jpg (not the deleted one)');
  require('child_process').execFileSync('unzip', ['-tq', zipFile]);
  ok(true, 'unzip tests it clean');
  const json = JSON.parse(require('child_process').execFileSync('unzip', ['-p', zipFile, 'brewhive-backup.json']).toString());
  const rec = json.data.photos.find((r) => r.id === 'ph-1');
  ok(rec && rec.file === 'photos/ph-1.jpg' && !('blob' in rec) && !('thumb' in rec) && rec.caption === 'Day one', 'the JSON keeps the photo records, pointing at their files');

  const [dl2] = await Promise.all([p.waitForEvent('download'), without.click()]);
  ok(/\.json$/.test(dl2.suggestedFilename()), 'without photos it saves JSON: ' + dl2.suggestedFilename());
  const jsonFile = `${out}/no-photos-backup.json`; await dl2.saveAs(jsonFile);
  ok(!('photos' in JSON.parse(fs.readFileSync(jsonFile, 'utf8')).data), 'and leaves photos out');

  // Erase, restore the zip: photos come back byte for byte, with thumbnails made again
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: 'Erase everything' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Erase everything' }).click(); await p.waitForTimeout(800);
  await p.goto(BASE + '/#/more'); await p.locator('input[type=file]').setInputFiles(zipFile);
  await p.locator('.sheet').getByRole('button', { name: 'Restore', exact: true }).click();
  await p.locator('.toast').filter({ hasText: 'Backup restored' }).waitFor();
  let after = [];
  ok(await until(async () => { after = await storedPhotos(); return after.filter((r) => !r.deleted).every((r) => r.thumb > 0) && after.length === 3; }, 10000), 'restored, each photo gets a thumbnail again');
  const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));
  ok(byId(after)['ph-1'].blob === byId(before)['ph-1'].blob && byId(after)['ph-2'].blob === byId(before)['ph-2'].blob, 'the JPEGs are byte for byte the same');
  ok(byId(after)['ph-gone'].deleted && byId(after)['ph-gone'].blob === null, 'the deleted photo stays deleted');
  ok(byId(after)['ph-1'].caption === 'Day one' && !!byId(after)['ph-1'].batchId, 'with its caption and batch');
  await p.reload(); await save.waitFor();
  ok(await until(async () => /2 photos/.test(await text(save))), 'More counts them again');

  // A large backup gets the note
  await addPhotos(Array.from({ length: 3 }, (_, i) => ({ id: 'big-' + i, seed: 10 + i, w: 4000, h: 3000 })));
  await p.evaluate(async () => {
    // Make them big without drawing big: pad the JPEGs (the size is what counts here).
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => r(q.result); });
    const files = await new Promise((r) => { const q = db.transaction('photoFiles').objectStore('photoFiles').getAll(); q.onsuccess = () => r(q.result); });
    await new Promise((r) => {
      const tx = db.transaction(['photos', 'photoFiles'], 'readwrite');
      for (const rec of all.filter((x) => x.id.startsWith('big-'))) {
        const f = files.find((x) => x.id === rec.id);
        const big = new Uint8Array(f.full.byteLength + 18 * 1024 * 1024); big.set(new Uint8Array(f.full));
        rec.bytes = big.byteLength; tx.objectStore('photos').put(rec); tx.objectStore('photoFiles').put({ ...f, full: big.buffer });
      }
      tx.oncomplete = r;
    });
    db.close();
  });
  await p.reload(); await save.waitFor();
  ok(await until(async () => (await p.getByRole('note').filter({ hasText: 'This backup is large' }).count()) === 1), 'past 50 MB, a note says the backup is large: ' + await text(save));

  // An old JSON backup still restores
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: 'Erase everything' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Erase everything' }).click(); await p.waitForTimeout(800);
  await p.goto(BASE + '/#/more'); await p.locator('input[type=file]').setInputFiles(jsonFile);
  await p.locator('.sheet').getByRole('button', { name: 'Restore', exact: true }).click();
  await p.locator('.toast').filter({ hasText: 'Backup restored' }).waitFor();
  ok((await storedPhotos()).length === 0, 'a JSON backup restores, with no photos');
  await p.goto(BASE + '/'); ok(await until(async () => (await p.locator('.shelf-item').count()) > 0), 'and the batches');

  // Not a backup
  await p.goto(BASE + '/#/more');
  const junk = `${out}/junk.zip`; fs.writeFileSync(junk, 'PK\u0003\u0004 not really a zip');
  await p.locator('input[type=file]').setInputFiles(junk);
  ok(await until(async () => /not a BrewHive backup/.test(await text(p.locator('.toast').last()))), 'a broken zip says it is not a BrewHive backup');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
