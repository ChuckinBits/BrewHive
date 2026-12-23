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
// A batch's cover photo: tap its vessel to pick one of its photos, which goes on the vessel's
// label (and the shelf's); Save as recipe and Update recipe carry it, and its removal, to the recipe.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  // Two photos of the Orchard Cyser batch
  const { batchId, recipeId } = await p.evaluate(async () => {
    const jpeg = async (color) => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 1200, 900); return (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer(); };
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const batches = await new Promise((r) => { const q = db.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => r(q.result); });
    const batch = batches.find((x) => x.name === 'Orchard Cyser' && x.recipeId && !x.deletedAt);
    const now = new Date().toISOString();
    for (const [id, color, at] of [['bc-green', '#3a7d44', '2026-12-01T10:00'], ['bc-red', '#b0303a', '2026-12-10T10:00']]) {
      const full = await jpeg(color);
      await new Promise((r) => {
        const tx = db.transaction(['photos', 'photoFiles'], 'readwrite');
        tx.objectStore('photos').put({ id, createdAt: now, updatedAt: now, deletedAt: null, batchId: batch.id, eventId: null, cellarId: null, recipeId: null, width: 1200, height: 900, bytes: 5000, quality: 'standard', caption: '', takenAt: at });
        tx.objectStore('photoFiles').put({ id, full, thumb: full });
        tx.oncomplete = r;
      });
    }
    // The recipe has a cover of its own, taken for it
    const own = await jpeg('#2050b0');
    const recipe = await new Promise((r) => { const q = db.transaction('recipes').objectStore('recipes').get(batch.recipeId); q.onsuccess = () => r(q.result); });
    await new Promise((r) => {
      const tx = db.transaction(['photos', 'photoFiles', 'recipes'], 'readwrite');
      tx.objectStore('photos').put({ id: 'rc-own', createdAt: now, updatedAt: now, deletedAt: null, batchId: null, eventId: null, cellarId: null, recipeId: recipe.id, width: 1200, height: 900, bytes: 5000, quality: 'standard', caption: '', takenAt: '2026-11-01T10:00' });
      tx.objectStore('photoFiles').put({ id: 'rc-own', full: own, thumb: own });
      tx.objectStore('recipes').put({ ...recipe, coverPhotoId: 'rc-own' });
      tx.oncomplete = r;
    });
    db.close();
    return { batchId: batch.id, recipeId: batch.recipeId };
  });
  const record = (store, id) => p.evaluate(async ([store, id]) => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const rec = await new Promise((r) => { const q = db.transaction(store).objectStore(store).get(id); q.onsuccess = () => r(q.result); });
    db.close();
    return rec;
  }, [store, id]);

  // Tap the vessel: pick a photo
  await p.goto(BASE + '/#/batches/' + batchId); await p.reload();
  const hero = p.locator('.hero-art-btn');
  ok(await until(async () => (await hero.getAttribute('aria-label')) === 'Add a cover photo'), 'the batch\'s vessel is a button: Add a cover photo');
  ok(!(await hero.locator('image').count()), 'with the flavor icon on its label');
  await hero.click();
  const sheet = p.getByRole('dialog', { name: 'Cover photo' });
  const choices = sheet.getByRole('radiogroup', { name: 'Cover photo' }).getByRole('radio');
  ok((await choices.count()) === 2 && (await sheet.getByText('New photo').count()) === 1, 'Cover photo offers its two photos, and New photo');
  await choices.nth(1).click(); // the older, green one
  ok(await until(async () => (await p.getByText('Cover photo set').count()) === 1), 'picked, it says Cover photo set');
  ok(await until(async () => (await hero.locator('image').count()) === 1 && (await hero.getAttribute('aria-label')) === 'Change cover photo'), 'and the photo is on the vessel\'s label');
  ok((await record('batches', batchId)).coverPhotoId === 'bc-green', 'saved as the batch\'s cover');

  // Position it, as for a recipe
  await hero.click();
  await sheet.getByRole('button', { name: 'Position', exact: true }).click();
  await p.locator('input[name=zoom]').fill('2');
  await p.getByRole('button', { name: 'Save position' }).click();
  ok(await until(async () => ((await record('photos', 'bc-green')).frame?.zoom ?? 0) === 2), 'Position saves where it sits in the label');
  await sheet.getByRole('button', { name: 'Close' }).click();

  // On the shelf too
  await p.goto(BASE + '/#/batches');
  const item = p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first();
  ok(await until(async () => (await item.locator('image').count()) === 1), 'the shelf shows it on the vessel too');
  await item.click();

  // Share puts the cover first
  await p.getByRole('button', { name: 'Share batch' }).click();
  await sharing(p).tab('Post').click();
  await sharing(p).included((sheet) => sheet.getByRole('radiogroup', { name: 'Picture' }).getByRole('radio').nth(1).click());
  const preview = p.locator('.share-preview img');
  const pixel = () => preview.evaluate((img) => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return [...g.getImageData(40, 40, 1, 1).data].slice(0, 3); });
  ok(await until(async () => !(await p.locator('.share-preview[aria-busy="true"]').count()) && ((c) => c[1] > c[0] + 40)(await pixel())), 'Share offers the cover first, before newer photos');
  await p.getByRole('button', { name: 'Close' }).click();

  // Update recipe: the cover is a change, ticked
  await p.getByRole('button', { name: 'Update recipe' }).first().click();
  const update = p.getByRole('dialog', { name: 'Update recipe' });
  const coverBox = update.getByRole('checkbox', { name: 'Cover photo → this batch’s cover' });
  ok(await until(async () => (await coverBox.count()) === 1 && (await coverBox.isChecked())), 'Update recipe lists the cover photo, ticked');
  await update.getByRole('button', { name: /^Update recipe/ }).click();
  ok(await until(async () => (await record('recipes', recipeId)).coverPhotoId === 'bc-green'), 'updated, the recipe has the same photo, so the same position');
  const kept = await record('photos', 'rc-own');
  ok(kept && kept.deletedAt === null && kept.bytes > 0, 'the cover taken for the recipe stays, to pick again');

  // Removing the batch's cover: Update recipe can remove the recipe's to match
  await hero.click();
  await sheet.getByRole('button', { name: 'Remove cover' }).click();
  ok(await until(async () => !(await hero.locator('image').count())), 'Remove cover puts the icon back on the vessel');
  ok(!(await p.getByText(/couldn.t be drawn/).count()), 'and the screen is still drawn');
  ok((await record('photos', 'bc-green')).deletedAt === null, 'the photo stays among the batch\'s photos');
  await p.getByRole('button', { name: 'Update recipe' }).first().click();
  const removeBox = update.getByRole('checkbox', { name: 'Remove the cover photo' });
  ok(await until(async () => (await removeBox.count()) === 1 && (await removeBox.isChecked())), 'Update recipe offers to remove the recipe\'s cover too, ticked');
  await update.getByRole('button', { name: /^Update recipe/ }).click();
  ok(await until(async () => (await record('recipes', recipeId)).coverPhotoId === null), 'updated, the recipe has no cover either');

  // Save as recipe takes the cover with it
  await hero.click(); await choices.nth(0).click();
  ok(await until(async () => (await record('batches', batchId)).coverPhotoId === 'bc-red'), 'a new cover');
  await p.getByRole('button', { name: 'Update recipe' }).first().click();
  await update.getByRole('button', { name: 'Save as a new recipe instead' }).click();
  const save = p.getByRole('dialog', { name: 'Save as recipe' });
  ok((await save.getByText(/rating and cover photo as a recipe/).count()) === 1, 'Save as recipe says the cover photo comes too');
  await save.getByLabel('Recipe name').fill('Orchard Cyser with a cover');
  await save.getByRole('button', { name: 'Save recipe' }).click();
  ok(await until(async () => (await p.locator('.hero-art-btn image').count()) === 1 && (await p.locator('.hero-art-btn').getAttribute('aria-label')) === 'Change cover photo'), 'the new recipe has the cover on its book');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
