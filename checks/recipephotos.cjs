const { chromium } = require('playwright');
const sharing = require('./lib/share.cjs');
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
// A recipe's photos: sharing offers its cover and its batches' photos, and removing the cover
// doesn't break the screen (it read the old photo's size for a moment, with no photo left).
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  // A cover taken for Orchard Cyser, and a photo of a batch made from it, straight into the database
  const rid = await p.evaluate(async () => {
    const jpeg = async (color) => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 1200, 900); return (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer(); };
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = (store) => new Promise((r) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); });
    const rec = (await all('recipes')).find((x) => x.name === 'Orchard Cyser' && !x.deletedAt);
    const batch = (await all('batches')).find((x) => x.recipeId === rec.id && !x.deletedAt);
    const now = new Date().toISOString();
    const photo = (id, more) => ({ id, createdAt: now, updatedAt: now, deletedAt: null, batchId: null, eventId: null, cellarId: null, recipeId: null, width: 1200, height: 900, bytes: 5000, quality: 'standard', caption: '', takenAt: now.slice(0, 16), ...more });
    const cover = await jpeg('#b0303a'); const shot = await jpeg('#3a7d44');
    await new Promise((r) => {
      const tx = db.transaction(['photos', 'photoFiles', 'recipes'], 'readwrite');
      tx.objectStore('photos').put(photo('cover-1', { recipeId: rec.id }));
      tx.objectStore('photoFiles').put({ id: 'cover-1', full: cover, thumb: cover });
      tx.objectStore('photos').put(photo('batch-1', { batchId: batch.id, takenAt: '2026-01-01T10:00' }));
      tx.objectStore('photoFiles').put({ id: 'batch-1', full: shot, thumb: shot });
      tx.objectStore('recipes').put({ ...rec, coverPhotoId: 'cover-1' });
      tx.oncomplete = r;
    });
    db.close();
    return rec.id;
  });
  await p.goto(BASE + '/#/recipes/' + rid); await p.reload();
  ok(await until(async () => (await p.locator('.hero-art-btn image').count()) === 1), 'the recipe shows its cover on the book');

  // Sharing the recipe offers its photos
  await p.getByRole('button', { name: 'Share recipe' }).click();
  const s = sharing(p);
  await s.tab('Post').click();
  const picture = p.getByRole('radiogroup', { name: 'Picture' });
  const pictures = () => s.included(() => until(async () => (await picture.getByRole('radio').count()) === 3));
  ok(await pictures(), 'Share offers the drawing and two photos: the cover and the batch photo');
  const preview = p.locator('.share-preview img');
  const pixel = () => preview.evaluate((img) => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return [...g.getImageData(40, 40, 1, 1).data].slice(0, 3); });
  const drawn = async () => !(await p.locator('.share-preview[aria-busy="true"]').count()) && (await preview.count()) === 1;
  await s.included(() => picture.getByRole('radio').nth(1).click());
  ok(await until(async () => (await drawn()) && ((c) => c[0] > c[1] + 60)(await pixel())), 'the cover comes first, and fills the picture');
  await s.included(() => picture.getByRole('radio').nth(2).click());
  ok(await until(async () => (await drawn()) && ((c) => c[1] > c[0] + 40)(await pixel())), 'then the batch photo');
  await p.getByRole('button', { name: 'Close' }).click();

  // Removing the cover
  await p.locator('.hero-art-btn').click();
  await p.getByRole('button', { name: 'Remove cover' }).click();
  ok(await until(async () => (await p.getByText('Cover photo removed').count()) === 1), 'Remove cover says it was removed');
  ok(!(await p.getByText(/couldn.t be drawn/).count()), 'and the screen is still drawn');
  ok(await until(async () => (await p.locator('.hero-art-btn image').count()) === 0), 'the book shows its icon again');
  await p.getByRole('button', { name: 'Share recipe' }).click();
  ok(await pictures(), 'Share still offers both photos, as the one taken for the recipe stays');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
