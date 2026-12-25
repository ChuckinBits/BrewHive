const { chromium } = require('playwright');
const sharing = require('./lib/share.cjs');
const fs = require('fs');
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
// A PNG's width and height, from its header.
const pngSize = (file) => { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
// Sharing a recipe or batch: a card image, square or tall, light or dark, and the same as text.
// Costs are never shared; notes and the rating only when turned on. Recipes have an Age for.
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // The recipe shows its Age for
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click();
  ok(await until(async () => ((await p.locator('.hero-sub').textContent()) || '').includes('Age 6 months')), 'a recipe shows how long to age it');

  // The card: set up for where it's going, Instagram at first
  await p.getByRole('button', { name: 'Share recipe' }).click();
  const preview = p.locator('.share-preview img');
  const size = async () => preview.evaluate((img) => img.complete && img.naturalWidth ? `${img.naturalWidth}x${img.naturalHeight}` : '');
  const s = sharing(p);
  const caption = () => p.locator('#share-text').inputValue();
  ok((await s.tab('Link').getAttribute('aria-pressed')) === 'true' && (await p.getByRole('button', { name: 'Copy link' }).count()) === 1, 'Share starts on Link');
  ok(/without notes or your name\./.test(await s.row.textContent()), 'and says what goes along');
  await p.screenshot({ path: `${out}/share-link.png` });
  await s.tab('Post').click();
  ok((await s.at()) === 'Instagram', 'Post starts on Instagram');
  ok((await s.place.locator('option').count()) === 16 && (await s.place.locator('optgroup').evaluateAll((gs) => gs.map((g) => g.label).join())) === 'Social,Chats,Elsewhere', 'with every place in one list, in groups');
  await p.screenshot({ path: `${out}/share-post.png` });
  ok(await until(async () => (await size()) === '1080x1350'), 'with a tall 4:5 card, 1080 px wide');
  ok(!(await s.included((sheet) => sheet.getByRole('radiogroup', { name: 'Picture' }).count())), 'no Picture row for a recipe with no photos');
  for (const name of ['Notes', 'Your rating']) ok(!(await s.isOn(name)), `${name} is off until turned on`);
  ok((await p.getByRole('button', { name: 'Light', exact: true }).getAttribute('aria-pressed')) === 'true', 'Light and Dark are under the picture, and it’s light unless Dark is picked');
  ok(!(await p.getByText('Add how long to age it').count()), 'no age link when the recipe has one');

  const save = async (file, name = 'Save image') => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name }).click()]);
    await d.saveAs(`${out}/${file}`);
    return d.suggestedFilename();
  };
  // Here, as on most computers, there's no share menu: Save image and Copy caption instead.
  ok(await until(async () => /can’t share pictures to other apps/.test(await p.locator('.share-no-menu').textContent().catch(() => ''))), 'and a line says why: no share menu here');
  ok((await save('share-instagram.png')) === 'bramble-melomel-brewhive.png', 'Save image downloads it, named after the recipe');
  ok(pngSize(`${out}/share-instagram.png`).join('x') === '1080x1350', 'as a 1080 × 1350 PNG');
  const copy = async (name) => { await p.getByRole('button', { name }).click(); await p.waitForTimeout(200); return p.evaluate(() => navigator.clipboard.readText()); };
  let text = await copy('Copy caption');
  ok(text.startsWith('Bramble Melomel\nMead · Melomel · 1 gal\nOG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo'), 'Copy caption: the name and its numbers');
  ok(text.includes('Ingredients:\n• 3 lb Clover honey') && text.endsWith('#mead #meadmaking #homebrew #melomel #brewhive'), 'with the ingredients and hashtags');
  ok(!/\$|cost|price/i.test(text) && !text.includes('Rated') && !text.includes('Deep purple'), 'and no costs, rating or notes while they are off');

  // The light card's address can still change as the recipe goes into it, so this waits for the dark colors themselves.
  const corner = () => preview.evaluate((img) => { const c = document.createElement('canvas'); c.width = 4; c.height = 4; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 4, 4); return [...x.getImageData(0, 0, 1, 1).data]; });
  // Nothing is drawn (no alpha) while a new picture loads, so that counts as neither.
  const isDark = ([red, green, blue, alpha]) => alpha === 255 && Math.max(red, green, blue) < 60;
  const isLight = ([red, green, blue, alpha]) => alpha === 255 && Math.min(red, green, blue) > 180;
  ok(await until(async () => isLight(await corner())), 'the card is in light colors');
  await p.getByRole('button', { name: 'Dark', exact: true }).click();
  ok(await until(async () => (await size()) === '1080x1350' && isDark(await corner())), 'Dark draws it again, in dark colors');
  await save('share-tall-dark.png');
  await p.getByRole('button', { name: 'Light', exact: true }).click();

  // Each place gets its own shape
  for (const [name, want] of [['Pinterest', '1080x1620'], ['Story · TikTok', '1080x1920'], ['X', '1080x1080'], ['Threads', '1080x1350']]) {
    await s.to(name);
    ok(await until(async () => (await size()) === want), `${name}: ${want}`);
  }
  text = await copy('Copy caption');
  ok(text.length <= 500 && text.includes('#mead'), `Threads' caption fits its 500 characters (${text.length})`);
  await s.to('X');
  text = await copy('Copy caption');
  // X counts any link as 23 characters
  const counted = text.replace(/https:\/\/\S+/g, 'x'.repeat(23)).length;
  ok(text.includes('#/r/') && counted <= 280, `X's fits 280, with the recipe link counted as X does (${counted})`);

  // Custom: any shape
  await s.to('Custom');
  const shapes = p.getByRole('group', { name: 'Shape' });
  ok((await shapes.getByRole('button').count()) === 4, 'Custom offers four shapes');
  await shapes.getByRole('button', { name: '2:3' }).click();
  ok(await until(async () => (await size()) === '1080x1620'), 'and draws the one picked');

  // Text for Reddit, shown before it's copied
  await s.to('Messages');
  await s.flip('Notes');
  await s.flip('Your rating');
  text = await copy('Copy as text');
  ok(text.startsWith('Bramble Melomel\nMead · Melomel · 1 gal\nOG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo\nRated 9/10\n') && text.includes('\nNotes\nDeep purple and jammy.') && text.trim().endsWith('Made with BrewHive · brewhive.app'), 'Messages: plain text, with the rating and notes once turned on');
  await s.to('Reddit');
  const shown = await p.getByLabel('Text for Reddit').inputValue();
  ok(shown.startsWith('**Bramble Melomel**\n\nMead · Melomel · 1 gal'), 'Reddit shows its text, formatted for a post');
  text = await copy('Copy for Reddit');
  ok(text === shown && text.includes('**Ingredients**\n\n- 3 lb Clover honey') && text.endsWith('^(Made with [BrewHive](https://brewhive.app))'), 'and Copy for Reddit copies just that');
  await save('share-reddit.png', 'Save the image too');
  ok(pngSize(`${out}/share-reddit.png`).join('x') === '1080x1080', 'Save the image too: a square one');
  await s.to('Forum');
  ok((await p.getByLabel('Text for Forum').inputValue()).includes('[list]\n[*]3 lb Clover honey'), 'Forum: BBCode');
  await s.to('Nostr');
  ok((await p.getByLabel('Text for Nostr').inputValue()).endsWith('#brewhive'), 'Nostr: a note with hashtags');
  await s.to('Reddit');
  await p.screenshot({ path: `${out}/share-sheet.png` });
  await p.getByRole('button', { name: 'Close' }).click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  ok(await until(async () => (await s.at()) === 'Reddit'), 'Share remembers the tab, and where it went last');
  ok((await s.place.locator('optgroup').first().getAttribute('label')) === 'Used lately' && (await s.place.locator('optgroup').first().locator('option').allTextContents())[0] === 'Reddit' && (await s.place.locator('option').count()) === 16, 'and lists the places used lately first, each place once');
  await p.getByRole('button', { name: 'Close' }).click();

  // A recipe with no aging time offers to add one
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  await p.getByRole('button', { name: 'Add how long to age it' }).click();
  ok(await until(async () => p.evaluate(() => !!document.activeElement?.closest('#age-for'))), 'Add how long to age it opens the form at Age for');
  await p.getByLabel('Age for', { exact: true }).fill('4');
  await p.getByRole('button', { name: /^Save/ }).click();
  ok(await until(async () => ((await p.locator('.hero-sub').textContent()) || '').includes('Age 4 months')), 'saved, the recipe says so');
  await p.getByRole('button', { name: 'Share recipe' }).click();
  ok(!(await p.getByText('Add how long to age it').count()), 'and Share no longer asks');
  await p.getByRole('button', { name: 'Close' }).click();
  await p.goto(BASE + '/#/recipes');

  // A batch shares its real results
  await p.goto(BASE + '/#/'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel #2' }).first().click();
  await p.getByRole('button', { name: 'Share batch' }).click();
  await s.to('Messages');
  ok(await until(async () => (await size()) === '1080x1080'), 'a batch has a card too');
  text = await copy('Copy as text');
  ok(/OG 1\.114 → Gravity 1\.0\d\d · ≈? ?[\d.]+% ABV so far/.test(text), 'with what it measured, so far while fermenting');
  ok(text.includes('From the recipe Bramble Melomel') && /Started \w{3} \d+, \d{4}/.test(text), 'when it was started, and the recipe it came from');
  await p.getByRole('button', { name: 'Close' }).click();

  // A batch's photo can go on the card in place of the drawing
  const shot = await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d');
    x.fillStyle = '#3a7d44'; x.fillRect(0, 0, 1200, 900); x.fillStyle = '#e8b04b'; x.fillRect(300, 200, 600, 500);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const v of bytes) s += String.fromCharCode(v); return btoa(s);
  });
  const photoFile = `${out}/share-photo.jpg`; fs.writeFileSync(photoFile, Buffer.from(shot, 'base64'));
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser.setFiles(photoFile);
  const adding = p.getByRole('dialog').last();
  await adding.getByRole('button', { name: 'Add photo', exact: true }).click(); await adding.waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Share batch' }).click();
  ok(await until(async () => (await size()) === '1080x1080'), 'the card is drawn');
  const picture = p.getByRole('radiogroup', { name: 'Picture' });
  ok((await s.included(() => picture.getByRole('radio').count())) === 2, 'a batch with a photo offers it in a Picture row, after the drawing');
  ok((await s.included(() => picture.getByRole('radio', { name: 'Drawing' }).getAttribute('aria-checked'))) === 'true', 'the drawing is picked at first');
  // Read once the picture is loaded: for a moment after the card changes, there's nothing to read yet.
  const pixel = (x, y) => until(() => preview.evaluate((img, [x, y]) => { if (!img.complete || !img.naturalWidth) return null; const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3); }, [x, y]));
  const isGreen = (c) => c[1] > c[0] + 40 && c[1] > c[2] + 20;
  let before = await preview.getAttribute('src');
  await s.included(() => picture.getByRole('radio').nth(1).click());
  ok(await until(async () => (await preview.getAttribute('src')) !== before && !(await p.locator('.share-preview[aria-busy="true"]').count())), 'picking the photo draws the card again');
  ok((await s.included((sheet) => sheet.getByRole('button', { name: 'Just the photo' }).getAttribute('aria-pressed'))) === 'true', 'as just the photo, at first');
  ok(isGreen(await pixel(40, 40)) && isGreen(await pixel(1040, 40)), 'the photo fills the picture, edge to edge');
  ok(!isGreen(await pixel(540, 1040)), 'with a band at the bottom for the name');
  ok(!(await s.offers('Steps')), 'the Steps switch goes, as the card has no steps');
  ok((await s.included((sheet) => sheet.getByText(/^The recipe goes in the (text|caption) below the photo\.$/).count())) === 1, 'it says where the recipe goes instead');
  await s.to('Instagram');
  ok(/^What’s includedYour photo\. /.test(await s.row.textContent()), 'What’s included says it’s your photo');
  ok(await until(async () => (await size()) === '1080x1350'), 'still 4:5 for Instagram');
  ok(await until(async () => (await caption()).includes('Steps:\n1.') && !(await caption()).includes('More steps')), 'and the caption carries every step');
  await s.to('Messages');
  before = await preview.getAttribute('src');
  await s.choose('On the card');
  ok(await until(async () => (await preview.getAttribute('src')) !== before && !(await p.locator('.share-preview[aria-busy="true"]').count())), 'On the card draws the card again');
  ok(isGreen(await pixel(90, 90)) && !isGreen(await pixel(1040, 40)), 'with the photo small, where the drawing was');
  ok(await s.offers('Steps'), 'and the Steps switch is back');
  // Position: move the photo in the card's square, for this share only
  const positioning = p.getByRole('dialog', { name: 'Position' });
  before = await preview.getAttribute('src');
  await s.row.click(); await s.sheet.getByRole('button', { name: 'Position', exact: true }).click();
  ok((await positioning.count()) === 1 && (await positioning.locator('.position-shape').evaluate((el) => el.offsetWidth === el.offsetHeight)), 'Position opens, square like the photo on the card');
  ok(!(await positioning.locator('.position-covered').count()), 'with nothing shaded, as nothing covers it');
  await positioning.locator('input[name=zoom]').fill('2');
  await positioning.getByRole('group').press('ArrowLeft');
  await positioning.getByRole('button', { name: 'Done' }).click(); await s.sheet.getByRole('button', { name: 'Done' }).click();
  ok(await until(async () => !(await positioning.count()) && (await preview.getAttribute('src')) !== before && !(await p.locator('.share-preview[aria-busy="true"]').count())), 'Done draws the card again');
  ok(!isGreen(await pixel(90, 90)), 'with the photo zoomed in, its middle in view');
  ok(!(await p.getByText('Position saved').count()), 'and nothing saved to the photo');
  const frameOf = () => p.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); }); const all = await new Promise((r) => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => r(q.result); }); db.close(); return all.map((x) => x.frame ?? null); });
  ok((await frameOf()).every((f) => f === null), 'the photo keeps its own position');
  await s.choose('Just the photo');
  ok(await until(async () => isGreen(await pixel(40, 40))), 'just the photo starts at its own position again');
  await s.row.click(); await s.sheet.getByRole('button', { name: 'Position', exact: true }).click();
  ok((await positioning.locator('.position-covered').count()) === 1, 'there, Position shades where the name band goes');
  await positioning.getByRole('button', { name: 'Close' }).click(); await s.sheet.getByRole('button', { name: 'Done' }).click();
  await s.included(() => picture.getByRole('radio', { name: 'Drawing' }).click());
  ok(!(await s.included((sheet) => sheet.getByRole('button', { name: 'Just the photo' }).count())), 'back on the drawing, the photo choices go');
  await p.getByRole('button', { name: 'Close' }).click();

  // Age for, in the recipe form
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click();
  await p.getByRole('link', { name: 'Edit recipe' }).click();
  const age = p.getByLabel('Age for', { exact: true });
  ok((await age.inputValue()) === '6' && (await p.getByRole('button', { name: 'Months' }).getAttribute('aria-pressed')) === 'true', 'the form shows Age for: 6 months');
  await age.fill('3'); await p.getByRole('button', { name: 'Weeks' }).click();
  await p.getByRole('button', { name: /^Save/ }).click();
  ok(await until(async () => ((await p.locator('.hero-sub').textContent()) || '').includes('Age 3 weeks')), 'changed to 3 weeks, it says so');
  await p.getByRole('link', { name: 'Edit recipe' }).click();
  await p.getByLabel('Age for', { exact: true }).fill('');
  await p.getByRole('button', { name: /^Save/ }).click();
  ok(await until(async () => !((await p.locator('.hero-sub').textContent()) || '').includes('Age')), 'and emptied, it goes');

  // Where the browser has a share menu: Share, and no line about saving
  const sp = await ctx.newPage();
  await sp.addInitScript(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
  await sp.goto(BASE + '/#/recipes'); await sp.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click();
  await sp.getByRole('button', { name: 'Share recipe' }).click();
  // The age was changed above, an unsaved change: sharing saves a version first.
  await sp.getByRole('dialog').getByRole('button', { name: /^Save (to|as) version \d+ and share$/ }).first().click();
  await sharing(sp).to('Instagram');
  ok(await until(async () => (await sp.getByRole('button', { name: 'Share image to Instagram' }).count()) === 1), 'with a share menu, the main button is Share image to Instagram');
  ok((await sp.locator('.share-no-menu').count()) === 0, 'and there is no line about saving');
  await sp.close();

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
