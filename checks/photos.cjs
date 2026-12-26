const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Adding photos to a batch: pick two, see them zoomed in, compare Standard, Sharp and Full with
// their real sizes, use Sharp for both, add. The batch shows them in a strip; tapping one opens it
// full screen, with a caption, stepping to the next, and Delete. The next photo starts at Sharp.
const fs = require('fs');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 8000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const sheet = p.getByRole('dialog').last();

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  // Two phone-sized photos, drawn in the page and saved to disk: one landscape, one portrait.
  const photo = async (name, w, h, seed) => {
    const b64 = await p.evaluate(async ([w, h, seed]) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      for (let i = 0; i < 6000; i++) { x.fillStyle = `hsl(${(i * 37 + seed) % 360},60%,${25 + (i % 50)}%)`; x.fillRect((i * 53) % w, (i * 97) % h, 20 + (i % 60), 20 + (i % 40)); }
      x.fillStyle = '#000'; x.font = '28px sans-serif'; for (let y = 60; y < h; y += 90) x.fillText('OG 1.112 · FG 1.004 · Lalvin 71B · bottled Dec 2', 40, y);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      const bytes = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const v of bytes) s += String.fromCharCode(v); return btoa(s);
    }, [w, h, seed]);
    const file = `${out}/${name}`; fs.writeFileSync(file, Buffer.from(b64, 'base64')); return file;
  };
  const landscape = await photo('landscape.jpg', 4032, 3024, 10);
  const portrait = await photo('portrait.jpg', 3024, 4032, 200);
  const broken = `${out}/broken.jpg`; fs.writeFileSync(broken, 'not a picture');

  await p.locator('.shelf-item', { hasText: 'Winter Spice' }).first().click(); await p.waitForSelector('.hero');
  ok((await p.locator('.photo-strip').count()) === 0, 'a batch with no photos has no strip');
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]);
  ok(chooser.isMultiple(), 'the camera button picks several photos');
  await chooser.setFiles([landscape, portrait]);
  await sheet.waitFor();
  ok(/Add photos/.test(await text(sheet.locator('h2'))), 'the Add photos sheet opens');
  ok((await sheet.getByRole('group', { name: 'Photos' }).getByRole('button').count()) === 2, 'with both photos to pick between');
  const whole = sheet.locator('.photo-whole');
  const shownRect = async () => whole.evaluate((box) => {
    const win = box.querySelector('.photo-crop-window'); const img = win && win.querySelector('img');
    if (!img || !img.complete || !img.naturalWidth) return null;
    const b = box.getBoundingClientRect(), w = win.getBoundingClientRect();
    return { box: [Math.round(b.width), Math.round(b.height)], win: [Math.round(w.width), Math.round(w.height)], inside: w.left >= b.left - 0.5 && w.right <= b.right + 0.5 && w.top >= b.top - 0.5 && w.bottom <= b.bottom + 0.5 };
  });
  let r1 = null;
  ok(await until(async () => (r1 = await shownRect()) && r1.inside && (r1.win[0] === r1.box[0] || r1.win[1] === r1.box[1]) && Math.abs(r1.win[1] - r1.win[0] * 0.75) <= 1), 'the whole photo shows straight away, fitted, nothing cut off: ' + JSON.stringify(r1));
  const line = sheet.locator('.photo-quality-line');
  ok(await until(async () => /^Standard · \d+ KB/.test(await text(line))), 'with Standard and its size: ' + await text(line));
  await p.screenshot({ path: out + '/photos-add.png' });

  // Compare qualities: one at a time, Standard first
  await line.getByRole('button', { name: 'Compare' }).click();
  const compare = p.getByRole('dialog', { name: 'Compare qualities' }); await compare.waitFor();
  const radio = (name) => compare.getByRole('radiogroup', { name: 'Quality' }).getByRole('radio', { name: new RegExp('^' + name) });
  ok((await radio('Standard').getAttribute('aria-checked')) === 'true', 'it opens on Standard');
  ok(await until(async () => /^Standard ?1600 px · \d+ KB$/.test(await text(radio('Standard')))), 'Standard shows its size: ' + await text(radio('Standard')));
  ok(/^Sharp ?2048 px$/.test(await text(radio('Sharp'))) && /^Full ?As taken$/.test(await text(radio('Full'))), "Sharp and Full aren't made until they're looked at: " + await text(radio('Sharp')) + ' | ' + await text(radio('Full')));
  const zoomImg = compare.locator('.photo-zoom img');
  ok(await until(async () => (await zoomImg.count()) === 1), 'the zoomed preview shows');
  const box = await zoomImg.evaluate((img) => ({ w: img.getBoundingClientRect().width, natural: img.naturalWidth, scroll: img.parentElement.scrollLeft }));
  ok(box.w === 2016 && box.natural === 1600 && box.scroll > 0, `zoomed in: drawn at Full's size (2016 px at 2×), not fitted, and centered: ${JSON.stringify(box)}`);
  // Look at a spot, then switch: the spot stays while Sharp is made, and after
  await zoomImg.evaluate((img) => { img.parentElement.scrollLeft = 300; img.parentElement.scrollTop = 120; });
  const spot = () => zoomImg.evaluate((img) => [Math.round(img.parentElement.scrollLeft), Math.round(img.parentElement.scrollTop)].join(','));
  // Watch for the progress while Sharp is made (it can be quick here)
  await p.evaluate(() => {
    window.__making = null;
    const seen = () => {
      const m = [...document.querySelectorAll('.making')].find((el) => el.textContent.includes('Making Sharp'));
      if (!m || window.__making) return;
      const bar = m.querySelector('.making-bar > span');
      window.__making = { spin: !!m.querySelector('.making-spin'), role: m.getAttribute('role'), anim: getComputedStyle(bar).animationName, ms: parseFloat(getComputedStyle(bar).animationDuration) * 1000 };
    };
    new MutationObserver(seen).observe(document.body, { childList: true, subtree: true });
  });
  await radio('Sharp').click();
  ok(await spot() === '300,120', 'switching to Sharp keeps the spot while it is made: ' + await spot());
  const progress = await until(() => p.evaluate(() => window.__making));
  ok(progress && progress.spin && progress.role === 'status', 'it says Making Sharp…, with a spinning circle: ' + JSON.stringify(progress));
  ok(progress.anim === 'making-fill' && progress.ms >= 400, 'and a bar filling over about as long as it should take');
  ok(await until(async () => (await zoomImg.count()) === 1 && (await zoomImg.evaluate((img) => img.naturalWidth)) === 2048), 'tapping Sharp makes it and shows the 2048 px photo');
  ok(await spot() === '300,120', 'and once it shows: ' + await spot());
  ok((await compare.getByRole('status').filter({ hasText: 'Making' }).count()) === 0, 'the "Making" label goes once it is ready');
  ok(await until(async () => /^Sharp ?2048 px · \d+ KB$/.test(await text(radio('Sharp')))), 'with its size');
  ok((await zoomImg.evaluate((img) => img.getBoundingClientRect().width)) === 2016, 'at the same zoom, so the same spot compares');
  ok(/^Full ?As taken$/.test(await text(radio('Full'))), 'Full still not made');
  ok(/small label print/.test(await text(compare)), 'with a hint for Sharp');
  await p.screenshot({ path: out + '/photos-sheet.png' });
  await radio('Full').click();
  ok(await until(async () => /^Full ?4032 px · [\d.]+ (KB|MB)$/.test(await text(radio('Full')))), 'tapping Full makes it: ' + await text(radio('Full')));
  ok(await until(async () => (await zoomImg.evaluate((img) => img.naturalWidth)) === 4032) && (await spot()) === '300,120', 'Full shows at the same spot');
  // Back to ones already made: straight away, never "Making"
  await p.evaluate(() => {
    window.__flash = 0;
    new MutationObserver(() => { if (document.querySelector('.photo-zoom-making')) window.__flash++; }).observe(document.body, { childList: true, subtree: true });
  });
  await radio('Standard').click();
  ok(await until(async () => (await zoomImg.evaluate((img) => img.naturalWidth)) === 1600), 'back to Standard: shown at once');
  await radio('Sharp').click();
  ok(await until(async () => (await zoomImg.evaluate((img) => img.naturalWidth)) === 2048), 'and Sharp');
  ok((await p.evaluate(() => window.__flash)) === 0, 'with no "Making" label, not even for a moment');
  await compare.getByRole('button', { name: 'Use Sharp' }).click();
  await compare.waitFor({ state: 'detached' });
  ok(/^Sharp · \d+ KB/.test(await text(line)), 'Use Sharp: the sheet says Sharp and its size');
  ok((await sheet.getByRole('checkbox', { name: 'Use Sharp for all 2 photos' }).isChecked()), 'Use Sharp for all 2 photos is ticked');
  await sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: 'Photo 2 of 2' }).click();
  ok(await until(async () => /^Sharp · \d+ KB/.test(await text(line))), 'the second photo is Sharp too, with its size');

  // Crop the second (portrait) photo to a square, a little smaller
  const sizeBefore = await text(line);
  await line.getByRole('button', { name: 'Crop' }).click();
  const crop = p.getByRole('dialog', { name: 'Crop' }); await crop.waitFor();
  const cropBox = crop.getByRole('group', { name: /^Crop area/ });
  ok(/3024 × 4032 pixels/.test(await cropBox.getAttribute('aria-label')), 'Crop starts with the whole photo: ' + await cropBox.getAttribute('aria-label'));
  ok((await crop.locator('.crop-handle').count()) === 4, 'Original keeps its shape: corners only');
  await crop.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Square' }).click();
  ok(/3024 × 3024 pixels/.test(await cropBox.getAttribute('aria-label')), 'Square: the biggest square in the middle');
  const se = crop.locator('.crop-handle-se'); const hb = await se.boundingBox();
  await p.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await p.mouse.down();
  await p.mouse.move(hb.x + hb.width / 2 - 60, hb.y + hb.height / 2 - 20, { steps: 5 }); await p.mouse.up();
  const label = await cropBox.getAttribute('aria-label');
  const [cw, ch] = label.match(/(\d+) × (\d+)/).slice(1).map(Number);
  ok(cw === ch && cw < 3024 && cw > 2000, 'dragging a corner keeps it square, smaller: ' + label);
  await crop.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Free' }).click();
  ok((await crop.locator('.crop-handle').count()) === 8, 'Free has edges too');
  await crop.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Square' }).click();
  await se.boundingBox().then(async (h) => { await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await p.mouse.down(); await p.mouse.move(h.x + h.width / 2 - 60, h.y + h.height / 2 - 20, { steps: 5 }); await p.mouse.up(); });
  await cropBox.focus(); await p.keyboard.press('ArrowDown');
  await p.screenshot({ path: out + '/photos-crop.png' });
  await crop.getByRole('button', { name: 'Use crop' }).click(); await crop.waitFor({ state: 'detached' });
  let r2 = null;
  ok(await until(async () => (r2 = await shownRect()) && r2.inside && r2.win[0] === r2.win[1]), 'the preview shows the square crop, whole: ' + JSON.stringify(r2));
  ok(await until(async () => /^Sharp · \d+ KB/.test(await text(line)) && (await text(line)) !== sizeBefore), 'its size is worked out again: ' + await text(line));
  ok(/Crop ✓/.test(await text(line)), 'Crop shows it is cropped');
  await sheet.getByRole('button', { name: 'Add 2 photos' }).click();
  await sheet.waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.photo-strip .photo-tile:not(.photo-add)').count()) === 2), 'the batch shows both photos in a strip');
  // Closed and opened again (a new page, as after closing the app): the photos are still there
  const shownImages = () => p.locator('.photo-strip .photo-tile:not(.photo-add) img').evaluateAll((l) => l.filter((i) => i.complete && i.naturalWidth > 0).length);
  const stripUrl = p.url();
  await p.goto('about:blank'); await p.goto(stripUrl); await p.waitForSelector('.hero');
  ok(await until(async () => (await shownImages()) === 2), 'after opening the app again, both photos show');
  ok((await p.getByRole('button', { name: 'Add photos' }).count()) === 1, 'the camera button moves into the strip as Add');
  const stored = await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => r(q.result); });
    const files = await new Promise((r) => { const q = db.transaction('photoFiles').objectStore('photoFiles').getAll(); q.onsuccess = () => r(q.result); });
    const settings = await new Promise((r) => { const q = db.transaction('settings').objectStore('settings').get('app'); q.onsuccess = () => r(q.result); });
    db.close();
    const fileOf = (id) => files.find((f) => f.id === id);
    const isJpeg = (buf) => { const a = new Uint8Array(buf); return a[0] === 0xff && a[1] === 0xd8; };
    return { photos: all.map((x) => { const f = fileOf(x.id); return { q: x.quality, w: x.width, h: x.height, bytes: x.bytes, raw: f.full instanceof ArrayBuffer && !('blob' in x), jpeg: isJpeg(f.full), size: f.full.byteLength, thumb: f.thumb ? f.thumb.byteLength : 0, batch: !!x.batchId }; }), quality: settings.photoQuality };
  });
  ok(stored.photos.every((x) => x.raw && x.size === x.bytes), 'the bytes are kept as raw data, apart from the records (Safari loses files kept in the database)');
  ok(stored.photos.every((x) => x.q === 'sharp' && x.jpeg && x.batch && x.thumb > 0 && x.thumb < x.bytes), 'kept as Sharp JPEGs, each with a thumbnail, on the batch');
  ok(stored.photos.some((x) => x.w === 2048 && x.h === 1536) && stored.photos.some((x) => x.w === x.h && x.w === 2048), 'at 2048 px on the long side, the cropped one square: ' + JSON.stringify(stored.photos.map((x) => `${x.w}×${x.h}`)));
  ok(stored.quality === 'sharp', 'and Sharp is where the next photo starts');
  await p.screenshot({ path: out + '/photos-strip.png' });

  // Full screen: caption, next, delete
  await p.locator('.photo-strip .photo-tile').first().click();
  const viewer = p.getByRole('dialog', { name: 'Photo' });
  await viewer.waitFor();
  ok(/1 of 2/.test(await text(viewer)) && /Sharp · \d+ KB · \d+ × \d+/.test(await text(viewer)), 'opens full screen: 1 of 2, Sharp, its size');
  // The small copy is swapped for the full photo as it loads: one caught mid-swap is tried again.
  const fitted = async () => viewer.locator('.photo-viewer-img').evaluate((img) => {
    if (!img.isConnected || !img.parentElement) return false;
    const r = img.getBoundingClientRect(), s = img.parentElement.getBoundingClientRect();
    return getComputedStyle(img).objectFit === 'contain' && Math.abs(r.width - s.width) < 1 && Math.abs(r.height - s.height) < 1 && r.bottom <= innerHeight;
  }).catch(() => false);
  ok(await until(fitted), 'the whole photo fits the screen');
  await p.setViewportSize({ width: 1280, height: 640 });
  ok(await until(fitted), 'on a wide, short screen too (a PC)');
  await p.setViewportSize({ width: 390, height: 844 });
  await viewer.getByRole('textbox', { name: 'Caption' }).fill('Racked and clearing');
  await viewer.getByRole('textbox', { name: 'Caption' }).press('Enter');
  await viewer.getByRole('button', { name: 'Next photo' }).click();
  ok(await until(async () => /2 of 2/.test(await text(viewer))), 'Next goes to 2 of 2');
  await viewer.getByRole('button', { name: 'Previous photo' }).click();
  ok(await until(async () => (await viewer.getByRole('textbox', { name: 'Caption' }).inputValue()) === 'Racked and clearing'), 'the caption was kept');
  await p.screenshot({ path: out + '/photos-viewer.png' });
  await viewer.getByRole('button', { name: 'Delete photo' }).click();
  await p.getByRole('dialog', { name: 'Delete this photo?' }).getByRole('button', { name: 'Delete' }).click();
  ok(await until(async () => /1 of 1/.test(await text(viewer))), 'Delete leaves 1 of 1');
  await viewer.getByRole('button', { name: 'Close' }).click();
  ok(await until(async () => (await p.locator('.photo-strip .photo-tile:not(.photo-add)').count()) === 1), 'and the strip has 1');

  // The next one starts at Sharp; a file that isn't a picture says so
  const [chooser2] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser2.setFiles([landscape, broken]);
  await sheet.waitFor();
  ok(await until(async () => /^Sharp · \d+ KB/.test(await text(line))), 'the next photo starts at Sharp');
  await sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: 'Photo 2 of 2' }).click();
  ok(await until(async () => /can't be opened in this browser/.test(await text(sheet.getByRole('alert')))), "a file that isn't a picture says it can't be opened");
  ok(await until(async () => (await sheet.getByRole('button', { name: 'Add photo', exact: true }).count()) === 1), 'and only the other one would be added');
  await sheet.getByRole('button', { name: 'Close' }).click();

  // More: the backup counts it, and Settings has where new photos start
  await p.goto(BASE + '/#/more');
  ok(await until(async () => /1 photo\b/.test(await text(p.getByRole('button', { name: /^Save a backup file/ })))), 'the backup counts 1 photo');
  await p.goto(BASE + '/#/settings');
  ok((await p.getByRole('group', { name: 'New photos start at' }).getByRole('button', { name: 'Sharp' }).getAttribute('aria-pressed')) === 'true', 'Settings: new photos start at Sharp');
  ok(await until(async () => /Photos use [\d.]+ (KB|MB) on this device \(1 photo\): Sharp [\d.]+ (KB|MB)\./.test(await text(p.locator('section', { has: p.getByRole('heading', { name: 'Photos' }) })))), 'and says how much space photos use, by quality');
  await p.getByRole('group', { name: 'New photos start at' }).getByRole('button', { name: 'Standard' }).click();
  ok(await until(async () => (await p.getByRole('group', { name: 'New photos start at' }).getByRole('button', { name: 'Standard' }).getAttribute('aria-pressed')) === 'true'), 'set back to Standard');
  await p.goto(BASE + '/'); await p.locator('.shelf-item', { hasText: 'Winter Spice' }).first().click(); await p.waitForSelector('.hero');
  const [chooser3] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser3.setFiles([landscape]); await sheet.waitFor();
  ok(await until(async () => /^Standard · \d+ KB/.test(await text(line))), 'set back to Standard in Settings, the next photo starts there');
  ok((await sheet.getByRole('checkbox').count()) === 0 && (await sheet.getByRole('button', { name: 'Add photo', exact: true }).count()) === 1, 'one photo: no "use for all", and Add photo');
  await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' });

  // Adding several: "Adding 2 of 3…" as each is made. Out of space part-way: those saved stay
  // added, the rest stay in the sheet, with a message that says what to do.
  const tiles = () => p.locator('.photo-strip .photo-tile:not(.photo-add)').count();
  const before = await tiles();
  const [chooser4] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser4.setFiles([landscape, portrait, landscape]); await sheet.waitFor();
  await until(async () => /KB/.test(await text(line)));
  await p.evaluate(() => {
    window.__adding = [];
    new MutationObserver(() => { const m = [...document.querySelectorAll('.making')].map((el) => el.textContent).find((t) => /^Adding \d of \d/.test(t)); if (m && !window.__adding.includes(m)) window.__adding.push(m); }).observe(document.body, { childList: true, subtree: true, characterData: true });
    // One photo fits; then the device is full.
    window.__room = 1;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'photos' && window.__room !== null && window.__room-- <= 0) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await sheet.getByRole('button', { name: 'Add 3 photos' }).click();
  const toastText = async () => text(p.locator('.toast').last());
  ok(await until(async () => /^Added 1 of 3 photos\. There isn't enough space on this device for the rest\. Delete some photos, or save a backup and free up space, then try again\./.test(await toastText())), 'out of space part-way: it says how many were added, and what to do: ' + await toastText());
  const counted = await p.evaluate(() => window.__adding);
  ok(counted.some((t) => /Adding 2 of 3/.test(t)) && counted.some((t) => /Adding 3 of 3/.test(t)), "while adding it counted: " + counted.join(' | '));
  ok((await sheet.count()) === 1 && (await sheet.getByRole('button', { name: 'Add 2 photos' }).count()) === 1, 'the sheet stays, to add the other 2');
  ok((await sheet.getByRole('group', { name: 'Photos' }).getByLabel('added').count()) === 1, 'the one added is ticked');
  ok(await until(async () => (await tiles()) === before + 1), 'and it shows on the batch');
  await p.evaluate(() => { window.__room = null; });
  await sheet.getByRole('button', { name: 'Add 2 photos' }).click(); await sheet.waitFor({ state: 'detached' });
  ok(await until(async () => (await tiles()) === before + 3), 'with space again, the other 2 are added (none twice)');

  // Out of space for one photo
  await p.evaluate(() => { window.__room = 0; });
  const [chooser5] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser5.setFiles([landscape]); await sheet.waitFor();
  await until(async () => /KB/.test(await text(line)));
  await sheet.getByRole('button', { name: 'Add photo', exact: true }).click();
  ok(await until(async () => /^There isn't enough space on this device for this photo\./.test(await toastText())), 'one photo: "There isn\'t enough space on this device for this photo"');
  ok((await sheet.count()) === 1, 'and the sheet stays');
  await p.evaluate(() => { window.__room = null; });
  await sheet.getByRole('button', { name: 'Close' }).click();

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
