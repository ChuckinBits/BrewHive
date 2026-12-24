const { chromium } = require('playwright');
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
// A label with a photo never shows its icon first: it's blank while the photo is read, and has the
// photo from the first draw when it was shown lately. A photo that's changed or deleted isn't kept.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  // Everything the two labels show, in order, from before the app starts: icon, blank or photo.
  await p.addInitScript(() => {
    window.shown = {};
    const look = () => {
      for (const name of ['Orchard Cyser', 'First Traditional']) {
        const item = [...document.querySelectorAll('.shelf-item')].find((x) => x.querySelector('strong')?.textContent === name);
        if (item) note(name, item);
      }
      const hero = document.querySelector('.hero-art-btn');
      if (hero) note('hero', hero);
    };
    const note = (name, item) => {
      const now = item.querySelector('image') ? 'photo' : item.querySelector('.vessel g > svg') ? 'icon' : 'blank';
      const list = (window.shown[name] ??= []);
      if (list.at(-1) !== now) list.push(now);
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
  });
  const shown = async (name) => (await p.evaluate((n) => window.shown[n] ?? [], name)).join(' ');
  const clear = () => p.evaluate(() => { window.shown = {}; });
  const tab = async (name) => { await p.locator(`[data-tour="tab-${name}"]`).click(); await p.getByRole('heading', { level: 1, name, exact: false }).waitFor(); };
  const item = (name) => p.locator('.shelf-item', { has: p.getByText(name, { exact: true }) }).first();
  // The color of the photo on a label
  const color = async (loc) => {
    const href = await loc.locator('image').getAttribute('href').catch(() => null);
    return href && p.evaluate(async (src) => {
      const img = new Image(); img.src = src;
      try { await img.decode(); } catch { return 'unreadable'; }
      const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 1, 1);
      const [r, gr, bl] = g.getImageData(0, 0, 1, 1).data;
      return r > gr && r > bl ? 'red' : gr > bl ? 'green' : 'blue';
    }, href);
  };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  ok((await shown('Orchard Cyser')) === 'icon', 'a batch with no photo has its icon from the start');
  const batchId = await p.evaluate(async () => {
    const jpeg = async (fill) => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, 400, 300); return (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer(); };
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = (store) => new Promise((r) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); });
    const batch = (await all('batches')).find((x) => x.name === 'Orchard Cyser' && !x.deletedAt);
    const bottle = (await all('cellar')).find((x) => x.name === 'First Traditional' && !x.deletedAt);
    const now = new Date().toISOString();
    const files = [];
    for (const [id, fill, of] of [['cf-green', '#3a7d44', { batchId: batch.id }], ['cf-red', '#b0303a', { batchId: batch.id }], ['cf-label', '#2050b0', { cellarId: bottle.id }]]) files.push([id, await jpeg(fill), of]);
    await new Promise((r) => {
      const tx = db.transaction(['photos', 'photoFiles', 'batches'], 'readwrite');
      for (const [id, full, of] of files) {
        tx.objectStore('photos').put({ id, createdAt: now, updatedAt: now, deletedAt: null, batchId: null, eventId: null, cellarId: null, recipeId: null, ...of, width: 400, height: 300, bytes: full.byteLength, quality: 'standard', caption: '', takenAt: '2026-12-01T10:00' });
        tx.objectStore('photoFiles').put({ id, full, thumb: full });
      }
      tx.objectStore('batches').put({ ...batch, coverPhotoId: 'cf-green' });
      tx.oncomplete = r;
    });
    db.close();
    return batch.id;
  });

  // Opening BrewHive: the photo hasn't been read yet
  await p.reload();
  ok(await until(async () => /photo$/.test(await shown('Orchard Cyser'))), 'a batch shows its cover photo');
  ok(!/icon/.test(await shown('Orchard Cyser')), 'opening BrewHive, its label is blank until then, never the icon');

  // Coming back to a page: the photo is there from the first draw
  await tab('cellar');
  ok(await until(async () => (await color(item('First Traditional'))) === 'blue'), 'a bottle shows its label photo');
  ok(!/icon/.test(await shown('First Traditional')), 'not its icon first');
  for (let i = 0; i < 3; i++) {
    await clear();
    await tab('batches'); await item('Orchard Cyser').waitFor(); await tab('cellar'); await item('First Traditional').waitFor();
    ok((await shown('Orchard Cyser')) === 'photo', `back on Batches (${i + 1}), the photo is there at once`);
  }
  ok((await shown('First Traditional')) === 'photo', 'and on the bottle, back in the Cellar');

  // Another cover, then that photo deleted
  await p.goto(BASE + '/#/batches/' + batchId);
  const hero = p.locator('.hero-art-btn'); const sheet = p.getByRole('dialog', { name: 'Cover photo' });
  await hero.waitFor();
  ok((await shown('hero')) === 'photo', 'and on the batch’s page');
  await hero.click();
  const radios = sheet.getByRole('radiogroup', { name: 'Cover photo' }).getByRole('radio');
  const other = (await radios.nth(0).getAttribute('aria-checked')) === 'true' ? 1 : 0;
  await radios.nth(other).click();
  ok(await until(async () => (await color(hero)) === 'red'), 'another cover replaces it on the batch');
  await clear(); await tab('batches');
  ok(await until(async () => (await color(item('Orchard Cyser'))) === 'red'), 'and on the shelf');
  ok(!/icon/.test(await shown('Orchard Cyser')), 'without the icon in between');
  // Erased the way a deletion from another device comes in, then read afresh by the app
  await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const photo = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').get('cf-red'); q.onsuccess = () => r(q.result); });
    await new Promise((r) => { const tx = db.transaction(['photos', 'photoFiles'], 'readwrite'); const now = new Date().toISOString(); tx.objectStore('photos').put({ ...photo, bytes: 0, deletedAt: now, updatedAt: now }); tx.objectStore('photoFiles').delete('cf-red'); tx.oncomplete = r; });
    db.close();
  });
  await tab('cellar'); await item('First Traditional').waitFor(); await clear(); await tab('batches'); await item('Orchard Cyser').waitFor();
  ok((await shown('Orchard Cyser')) === 'icon', 'a deleted photo is gone at once, and the icon is back');

  // A photo whose picture isn't here yet (still coming from another device) keeps the icon
  await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    await new Promise((r) => { const tx = db.transaction(['photoFiles'], 'readwrite'); tx.objectStore('photoFiles').delete('cf-label'); tx.oncomplete = r; });
    db.close();
  });
  await p.goto(BASE + '/#/cellar'); await p.reload();
  ok(await until(async () => /icon$/.test(await shown('First Traditional'))), 'a photo that isn’t on this device yet leaves the icon');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
