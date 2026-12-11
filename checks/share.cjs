const { chromium } = require('playwright');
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

  // The card
  await p.getByRole('button', { name: 'Share recipe' }).click();
  const preview = p.locator('.share-preview img');
  const size = async () => preview.evaluate((img) => img.complete && img.naturalWidth ? `${img.naturalWidth}x${img.naturalHeight}` : '');
  ok(await until(async () => (await size()) === '1080x1080'), 'Share draws a square card, 1080 px');
  ok(!(await p.getByRole('switch', { name: 'Photo' }).count()), 'no Photo switch for a recipe without a cover photo');
  for (const name of ['Notes', 'Your rating']) ok((await p.getByRole('switch', { name }).getAttribute('aria-checked')) === 'false', `${name} is off until turned on`);
  ok(await p.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed') === 'true', 'the card is light unless Dark is picked');

  const save = async (file) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Save image' }).click()]);
    await d.saveAs(`${out}/${file}`);
    return d.suggestedFilename();
  };
  ok((await save('share-square.png')) === 'bramble-melomel-brewhive.png', 'Save image downloads it, named after the recipe');
  ok(pngSize(`${out}/share-square.png`).join('x') === '1080x1080', 'as a 1080 px PNG');

  await p.getByRole('button', { name: 'Tall, with steps' }).click();
  ok(await until(async () => (await size()) === '1080x1350'), 'Tall makes a 4:5 card');
  const lightTall = await preview.getAttribute('src');
  await p.getByRole('button', { name: 'Dark' }).click();
  ok(await until(async () => (await preview.getAttribute('src')) !== lightTall), 'Dark draws it again');
  const dark = await preview.evaluate((img) => { const c = document.createElement('canvas'); c.width = 4; c.height = 4; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 4, 4); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); });
  ok(dark.every((v) => v < 60), `in dark colors (${dark})`);
  await save('share-tall-dark.png');

  // The text
  const copy = async () => { await p.getByRole('button', { name: 'Copy as text' }).click(); await p.waitForTimeout(200); return p.evaluate(() => navigator.clipboard.readText()); };
  let text = await copy();
  ok(text.startsWith('Bramble Melomel\nMead · Melomel · 1 gal\nOG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo\n'), 'Copy as text starts with the name, what it is and its numbers on one line');
  ok(text.includes('\nIngredients\n- 3 lb Clover honey\n- 2 lb Blackberries, frozen\n'), 'ingredients as a list, as written in a recipe');
  ok(text.includes('\nSteps\n1. Thaw the blackberries'), 'steps numbered');
  ok(text.trim().endsWith('Made with BrewHive · brewhive.app'), 'ending with where it came from');
  ok(!text.includes('Rated') && !text.includes('Deep purple'), 'no rating or notes while they are off');
  ok(!/\$|cost|price/i.test(text), 'and no costs');
  await p.getByRole('switch', { name: 'Notes' }).click();
  await p.getByRole('switch', { name: 'Your rating' }).click();
  text = await copy();
  ok(text.includes('Rated 9/10') && text.includes('\nNotes\nDeep purple and jammy.'), 'turned on, the rating and notes are included');
  await p.screenshot({ path: `${out}/share-sheet.png` });
  await p.getByRole('button', { name: 'Close' }).click();

  // A batch shares its real results
  await p.goto(BASE + '/#/'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel #2' }).first().click();
  await p.getByRole('button', { name: 'Share batch' }).click();
  ok(await until(async () => (await size()) === '1080x1080'), 'a batch has a card too');
  text = await copy();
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
  const photoSwitch = p.getByRole('switch', { name: 'Photo' });
  ok((await photoSwitch.count()) === 1 && (await photoSwitch.getAttribute('aria-checked')) === 'false', 'a batch with a photo offers it, off at first');
  const before = await preview.getAttribute('src');
  await photoSwitch.click();
  ok(await until(async () => (await preview.getAttribute('src')) !== before), 'turned on, the card is drawn again');
  const green = await preview.evaluate((img) => { const c = document.createElement('canvas'); c.width = 1080; c.height = 1080; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return [...x.getImageData(100, 100, 1, 1).data].slice(0, 3); });
  ok(green[1] > green[0] + 40 && green[1] > green[2] + 20, `with the photo where the drawing was (${green})`);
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

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
