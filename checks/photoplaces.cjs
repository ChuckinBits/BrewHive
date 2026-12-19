const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Where photos go besides a batch's strip: a timeline entry (held until a new entry is saved), a
// recipe's cover (picked from its batches' photos, shown in the book's label and the list's tile,
// kept when deleted from the batch), and a cellar bottle's label (in the bottle's label, and among
// its batch's photos).
const fs = require('fs');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 8000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const sheet = p.getByRole('dialog').last();
  const pick = async (button, files) => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(files);
    const add = p.getByRole('dialog', { name: /^Add photos?$/ });
    await add.waitFor();
    await until(async () => /\d+ KB/.test(await text(add.locator('.photo-quality-line'))));
    await add.getByRole('button', { name: /^(Add|Use) (\d+ )?photos?$/ }).click();
    await add.waitFor({ state: 'detached' });
  };
  const stored = () => p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => r(q.result); });
    const files = await new Promise((r) => { const q = db.transaction('photoFiles').objectStore('photoFiles').getAll(); q.onsuccess = () => r(q.result); });
    db.close();
    return all.map((x) => ({ id: x.id, batchId: x.batchId, eventId: x.eventId, cellarId: x.cellarId, recipeId: x.recipeId, kept: x.bytes > 0 && !x.deletedAt && files.some((f) => f.id === x.id) }));
  });

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  const make = async (name, seed) => {
    const b64 = await p.evaluate(async (seed) => {
      const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d');
      x.fillStyle = `hsl(${seed},60%,45%)`; x.fillRect(0, 0, 1200, 900); x.fillStyle = '#fff'; x.font = '120px sans-serif'; x.fillText('Photo ' + seed, 200, 480);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const bytes = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const v of bytes) s += String.fromCharCode(v); return btoa(s);
    }, seed);
    const file = `${out}/${name}`; fs.writeFileSync(file, Buffer.from(b64, 'base64')); return file;
  };
  const one = await make('place-1.jpg', 30);
  const two = await make('place-2.jpg', 200);
  const three = await make('place-3.jpg', 120);

  // A new timeline entry with a photo: held until saved, then on the entry and in the strip
  await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click(); await p.waitForSelector('.hero');
  const batchUrl = p.url();
  await p.getByRole('button', { name: 'Add entry' }).click(); await sheet.waitFor();
  await sheet.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Note', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Note (optional)' }).fill('Lees settling nicely');
  await pick(sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: 'Add photo' }), [one]);
  const entrySheet = p.getByRole('dialog', { name: 'Add to timeline' });
  ok((await entrySheet.getByRole('button', { name: 'Remove this photo' }).count()) === 1, 'the entry form holds the photo until saved');
  ok((await stored()).length === 0, 'nothing saved yet');
  await entrySheet.getByRole('button', { name: 'Save entry' }).click(); await entrySheet.waitFor({ state: 'detached' });
  let all = [];
  ok(await until(async () => { all = await stored(); return all.length === 1 && !!all[0].eventId && !!all[0].batchId; }), 'saved with the entry, on the batch');
  const entryRow = p.locator('.timeline li', { hasText: 'Lees settling nicely' });
  ok(await until(async () => (await entryRow.locator('.timeline-photo').count()) === 1), 'the timeline entry shows its photo');
  ok((await p.locator('.photo-strip .photo-tile:not(.photo-add)').count()) === 1, 'and the strip has it');
  await entryRow.locator('.timeline-photo').click();
  const viewer = p.getByRole('dialog', { name: 'Photo' });
  ok(await until(async () => /^Note · \w{3} \d+/.test(await text(viewer.locator('.photo-viewer-from')))), 'full screen says which entry: ' + await text(viewer.locator('.photo-viewer-from')));
  await viewer.getByRole('button', { name: 'Close' }).click();
  await entryRow.getByRole('button', { name: /^Edit Note/ }).click(); await sheet.waitFor();
  ok(await until(async () => (await sheet.getByRole('group', { name: 'Photos' }).locator('img').count()) === 1), 'editing the entry shows its photo: ' + await text(sheet.locator('h2')));
  await pick(sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: 'Add photo' }), [two]);
  ok(await until(async () => (await stored()).filter((x) => x.eventId === all[0].eventId).length === 2), 'one added while editing is saved straight away');
  await sheet.getByRole('button', { name: 'Close' }).click();
  ok(await until(async () => (await entryRow.locator('.timeline-photo').count()) === 2), 'the entry shows both');
  await p.screenshot({ path: out + '/place-timeline.png', fullPage: true });

  // A recipe's cover, picked from its batches' photos
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click(); await p.waitForSelector('.hero');
  ok((await p.locator('.hero svg image').count()) === 0, 'no cover yet: the book has its icon');
  await p.getByRole('button', { name: 'Add a cover photo' }).click();
  const cover = p.getByRole('dialog', { name: 'Cover photo' }); await cover.waitFor();
  ok(/Photos of Orchard Cyser and its batches/.test(await text(cover)), 'Cover photo offers the photos from its batches');
  ok((await cover.getByRole('radio').count()) === 2, 'both of them');
  await cover.getByRole('radio').first().click(); await cover.waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.hero svg image').count()) === 1), "the cover shows in the book's label");
  // Position it in the round label: drag, zoom, save
  const imageBox = async () => p.locator('.hero svg image').evaluate((i) => ['x', 'y', 'width', 'height'].map((k) => Number(i.getAttribute(k))));
  const before = await imageBox();
  await p.getByRole('button', { name: 'Change cover photo' }).click(); await cover.waitFor();
  await cover.getByRole('button', { name: 'Position' }).click();
  const pos = p.getByRole('dialog', { name: 'Position' }); await pos.waitFor();
  const shape = pos.getByRole('group', { name: /round label/ });
  await pos.getByRole('slider', { name: 'Zoom' }).fill('2');
  const sb = await shape.boundingBox();
  await p.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2); await p.mouse.down();
  await p.mouse.move(sb.x + sb.width / 2 - 50, sb.y + sb.height / 2 + 30, { steps: 5 }); await p.mouse.up();
  await p.screenshot({ path: out + '/place-position.png' });
  await pos.getByRole('button', { name: 'Save position' }).click(); await pos.waitFor({ state: 'detached' });
  await cover.getByRole('button', { name: 'Close' }).click();
  const framed = (await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const recipes = await new Promise((r) => { const q = db.transaction('recipes').objectStore('recipes').getAll(); q.onsuccess = () => r(q.result); });
    const id = recipes.find((x) => x.name === 'Orchard Cyser').coverPhotoId;
    const photo = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').get(id); q.onsuccess = () => r(q.result); });
    db.close(); return photo.frame;
  }));
  ok(framed && Math.abs(framed.zoom - 2) < 0.01 && framed.x > 0.5 && framed.y < 0.5, 'the position is saved on the photo: ' + JSON.stringify(framed));
  let after = [];
  ok(await until(async () => { after = await imageBox(); return Math.abs(after[2] - before[2] * 2) < 0.01; }), 'the label shows it zoomed in, twice the size: ' + before + ' → ' + after);
  ok(after[0] < before[0], 'moved to show more of the right');
  await p.screenshot({ path: out + '/place-recipe.png' });
  await p.goto(BASE + '/#/recipes');
  ok(await until(async () => (await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).locator('svg image').count()) === 1), 'and on the shelf');
  await p.getByRole('radio', { name: 'List' }).or(p.getByRole('button', { name: 'List' })).first().click();
  ok(await until(async () => (await p.locator('.item-row', { hasText: 'Orchard Cyser' }).locator('.icon-tile-photo img').count()) === 1), "and in the list's tile");
  ok((await p.locator('.item-row', { hasText: 'Bramble' }).locator('.icon-tile-photo').count()) === 0, 'other recipes keep their icon');
  await p.screenshot({ path: out + '/place-recipe-list.png' });
  await p.getByRole('radio', { name: 'Shelf' }).or(p.getByRole('button', { name: 'Shelf' })).first().click();
  const coverId = (await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('recipes').objectStore('recipes').getAll(); q.onsuccess = () => r(q.result); });
    db.close(); return all.find((x) => x.name === 'Orchard Cyser').coverPhotoId;
  }));

  // Deleting the cover's photo from the batch keeps it as the cover
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  const coverIndex = await p.locator('.photo-strip .photo-tile:not(.photo-add)').count();
  for (let n = 0; n < coverIndex; n++) {
    await p.locator('.photo-strip .photo-tile').nth(n).click(); await viewer.waitFor();
    await viewer.getByRole('button', { name: 'Delete photo' }).click();
    const confirm = p.getByRole('dialog', { name: 'Delete this photo?' });
    const msg = await text(confirm);
    if (/stays the cover of Orchard Cyser/.test(msg)) {
      ok(true, 'deleting the cover photo says it stays the cover of Orchard Cyser');
      await confirm.getByRole('button', { name: 'Delete' }).click();
      break;
    }
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await viewer.getByRole('button', { name: 'Close' }).click();
  }
  ok(await until(async () => { const x = (await stored()).find((r) => r.id === coverId); return x && x.kept && !x.batchId && !x.eventId && x.recipeId; }), 'it leaves the batch and stays, as the recipe\'s');
  await viewer.getByRole('button', { name: 'Close' }).click().catch(() => {});
  ok(await until(async () => (await p.locator('.photo-strip .photo-tile:not(.photo-add)').count()) === 1), 'the batch has the other photo');
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.locator('.hero svg image').count()) === 1), 'the recipe still has its cover');

  // A new photo for the cover, then Remove: photos taken for the recipe stay, to pick again, until deleted
  await p.getByRole('button', { name: 'Change cover photo' }).click(); await cover.waitFor();
  await pick(cover.getByRole('button', { name: 'New photo' }), [three]);
  ok(await until(async () => (await stored()).some((x) => x.recipeId && !x.batchId && x.kept && x.id !== coverId)), 'a new photo for the cover is the recipe\'s');
  ok((await stored()).find((x) => x.id === coverId).kept, 'and the old cover, though on no batch, stays');
  await p.getByRole('button', { name: 'Change cover photo' }).click(); await cover.waitFor();
  ok((await cover.getByRole('radio', { name: /^Taken for this recipe/ }).count()) === 2, 'both photos taken for the recipe can be picked again');
  ok((await cover.getByRole('button', { name: 'Delete photo' }).count()) === 1, 'the cover taken for the recipe can be deleted here');
  await cover.getByRole('button', { name: 'Remove cover' }).click(); await cover.waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.hero svg image').count()) === 0), 'Remove cover puts the icon back');
  ok((await stored()).filter((x) => x.recipeId && !x.batchId && x.kept).length === 2, 'and keeps the photos taken for it');
  // Delete photo: picked as the cover again, then deleted
  await p.getByRole('button', { name: 'Add a cover photo' }).click(); await cover.waitFor();
  await cover.getByRole('radio', { name: /^Taken for this recipe/ }).first().click(); await cover.waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Change cover photo' }).click(); await cover.waitFor();
  await cover.getByRole('button', { name: 'Delete photo' }).click();
  const confirm = p.getByRole('dialog', { name: 'Delete this photo?' });
  await confirm.getByRole('button', { name: 'Delete photo' }).click();
  ok(await until(async () => (await p.getByText('Photo deleted').count()) === 1), 'Delete photo asks first, then deletes it');
  ok(await until(async () => (await stored()).filter((x) => x.recipeId && !x.batchId && x.kept).length === 1 && (await p.locator('.hero svg image').count()) === 0), 'it goes, and the recipe has no cover');

  // A cellar bottle's label
  await p.goto(BASE + '/#/cellar'); await p.locator('.shelf-item').first().click(); await p.waitForSelector('.hero');
  const cellarName = await text(p.locator('.topbar h1, header h1').first());
  ok((await p.locator('.hero svg image').count()) === 0, 'the bottle has its icon');
  await p.getByRole('button', { name: 'Add a label photo' }).click();
  const label = p.getByRole('dialog', { name: 'Label photo' }); await label.waitFor();
  await pick(label.getByRole('button', { name: 'Take or choose a photo' }), [one]);
  ok(await until(async () => (await p.locator('.hero svg image').count()) === 1), "the label photo shows in the bottle's label: " + cellarName);
  const labelRec = (await stored()).find((x) => x.cellarId && x.kept);
  await label.getByRole('button', { name: 'Position' }).click();
  const lpos = p.getByRole('dialog', { name: 'Position' }); await lpos.waitFor();
  ok((await lpos.getByRole('group', { name: /bottle's label/ }).count()) === 1, "positioning a label uses the bottle's label shape");
  await lpos.getByRole('slider', { name: 'Zoom' }).fill('3');
  await lpos.getByRole('group', { name: /bottle's label/ }).focus(); await p.keyboard.press('ArrowLeft');
  await lpos.getByRole('button', { name: 'Save position' }).click(); await lpos.waitFor({ state: 'detached' });
  await label.getByRole('button', { name: 'Close' }).click();
  ok(await until(async () => (await p.evaluate(async (id) => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const photo = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').get(id); q.onsuccess = () => r(q.result); });
    db.close(); return photo.frame && Math.abs(photo.frame.zoom - 3) < 0.01 && photo.frame.x < 0.5;
  }, labelRec.id))), 'the label keeps its position (zoom 3, moved with the arrow keys)');
  ok(labelRec && labelRec.batchId, 'the label photo is on its batch too');
  await p.screenshot({ path: out + '/place-cellar.png' });
  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => (await p.locator('.shelf-item svg image').count()) === 1), 'on the cellar shelf');
  await p.locator('.shelf-item').first().click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Change label photo' }).click(); await label.waitFor();
  await label.getByRole('button', { name: 'Remove' }).click(); await label.waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.hero svg image').count()) === 0), 'Remove takes it off the label');
  ok(await until(async () => { const x = (await stored()).find((r) => r.id === labelRec.id); return x.kept && !x.cellarId && x.batchId === labelRec.batchId; }), 'and it stays among its batch\'s photos');

  // A saved entry's photo can be deleted from its form
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  const row = p.locator('.timeline li', { hasText: 'Lees settling nicely' });
  await row.getByRole('button', { name: /^Edit Note/ }).click(); await sheet.waitFor();
  await pick(sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: 'Add photo' }), [three]);
  await until(async () => (await row.locator('.timeline-photo').count()) >= 2);
  const inRow = await row.locator('.timeline-photo').count();
  ok(await until(async () => (await sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: /^Delete this photo/ }).count()) === inRow), "the entry's form has a delete button on each of its photos");
  await sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: /^Delete this photo/ }).first().click();
  const confirmDel = p.getByRole('dialog', { name: 'Delete this photo?' });
  ok(/removed from this entry and the batch's photos/.test(await text(confirmDel)), 'it asks first');
  await confirmDel.getByRole('button', { name: 'Delete' }).click();
  ok(await until(async () => (await sheet.getByRole('group', { name: 'Photos' }).getByRole('button', { name: /^Delete this photo/ }).count()) === inRow - 1), 'and it goes from the form');
  await sheet.getByRole('button', { name: 'Close' }).click();
  ok(await until(async () => (await row.locator('.timeline-photo').count()) === inRow - 1), 'and from the timeline');

  // Deleting a batch lets go of its photos
  await p.getByRole('button', { name: 'Delete', exact: true }).click();
  const del = p.getByRole('dialog', { name: 'Delete this batch?' });
  ok(/its timeline and photos will be deleted/.test(await text(del)), 'deleting the batch says its photos go too');
  await del.getByRole('button', { name: 'Delete batch' }).click();
  ok(await until(async () => (await stored()).filter((x) => x.eventId === all[0].eventId && x.kept).length === 0), 'and they do');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
