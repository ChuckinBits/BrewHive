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
// The share card as HTML: Copy HTML and Save as .html for a website, and the card itself copied for an
// email. And the recipe inside the card's picture, which Import reads back.
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
  const out = process.argv[2] || '/tmp';
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  const chip = (name) => p.getByRole('radiogroup', { name: 'Share to' }).getByRole('radio', { name, exact: true });
  const button = (name) => p.getByRole('button', { name, exact: true });
  const link = p.getByRole('switch', { name: 'Recipe link' });
  const download = async (name, file) => { const [d] = await Promise.all([p.waitForEvent('download'), button(name).click()]); await d.saveAs(`${out}/${file}`); return d.suggestedFilename(); };
  const clipboard = (type) => p.evaluate(async (t) => { const [item] = await navigator.clipboard.read(); return item.types.includes(t) ? (await item.getType(t)).text() : ''; }, type);

  // For a website
  await chip('Website').click();
  const card = p.getByRole('img', { name: 'The card for Bramble Melomel' });
  ok(await until(async () => (await card.getByText('Ingredients', { exact: true }).count()) === 1 && (await card.locator('svg:not(svg svg)').count()) === 1 && (await card.getByText('Add to BrewHive').count()) === 1), 'Website shows the card, with the drawing and the button');
  ok(!(await p.locator('.share-preview').isVisible()) && !(await p.locator('#share-text').isVisible()), 'in place of the picture and its text');
  await card.getByText('Add to BrewHive').click();
  ok(p.url().startsWith(BASE), 'its button doesn’t open from the preview');
  await button('Copy HTML').click();
  const html = await until(() => p.evaluate(() => navigator.clipboard.readText()));
  ok(html === (await p.locator('[name=share-html]').inputValue()) && html.includes('href="https://brewhive.app/app/#/r/'), 'Copy HTML copies what the box shows, with the recipe link');
  ok(!/<script|class=|src=|https?:\/\/(?!brewhive\.app|www\.w3\.org)/.test(html), 'with no scripts, and nothing from other sites');
  await p.getByRole('switch', { name: 'Notes' }).click();
  ok(await until(async () => (await p.locator('[name=share-html]').inputValue()).includes('>Notes<')), 'Notes switched on go in the card');
  await p.getByRole('switch', { name: 'Notes' }).click();
  await p.evaluate(() => document.querySelector('.share-html').scrollIntoView()); await p.screenshot({ path: `${out}/htmlcard-website.png` });
  ok((await download('Save as .html', 'card.html')) === 'bramble-melomel.html', 'Save as .html saves it as a page');
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (r.request().url().startsWith('https://card.test/') ? r.fulfill({ contentType: 'text/html', body: fs.readFileSync(`${out}/card.html`) }) : r.abort()));
  await page.goto('https://card.test/');
  ok((await page.title()) === 'Bramble Melomel' && (await page.getByText('3 lb Clover honey').isVisible()) && (await page.locator('svg').first().boundingBox()).height > 40, 'which opens on its own, drawing and all');
  await page.screenshot({ path: `${out}/htmlcard-page.png` }); await page.close();
  await link.click();
  ok(await until(async () => !(await p.locator('[name=share-html]').inputValue()).includes('#/r/')) && !(await card.getByText('Add to BrewHive').count()), 'Recipe link off takes the button away');
  await link.click();

  // For an email
  await chip('Email').click();
  ok(await until(async () => (await card.count()) === 1 && !(await card.locator('svg').count())), 'Email shows the card without the drawing, as email apps drop it');
  await button('Copy card for email').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/htmlcard-email.png` });
  await button('Copy card for email').click();
  ok(await until(async () => { const h = await clipboard('text/html'); return h.includes('Add to BrewHive') && h.includes('#/r/'); }), 'Copy card for email copies it as a card');
  ok((await clipboard('text/plain')).startsWith('Bramble Melomel\n'), 'with the text for where only text goes');
  await button('Copy as text').click();
  ok(await until(async () => (await p.evaluate(() => navigator.clipboard.readText())).includes('Add this recipe to BrewHive: https://')), 'Copy as text copies just that');

  // The recipe inside the picture
  await download('Save image', 'card-with.png');
  await chip('Instagram').click();
  await download('Save image', 'card-instagram.png');
  await link.click();
  await download('Save image', 'card-without.png');
  const has = (f) => fs.readFileSync(`${out}/${f}`).includes('brewhive-recipe');
  ok(has('card-with.png') && has('card-instagram.png') && !has('card-without.png'), 'the saved picture has the recipe inside, unless Recipe link is off');
  ok(await p.evaluate(async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); return img.naturalWidth === 1080; }, fs.readFileSync(`${out}/card-with.png`).toString('base64')), 'and still opens as a picture');

  const other = await b.newContext({ viewport: { width: 390, height: 844 } });
  const q = await other.newPage(); q.setDefaultTimeout(10000); q.on('pageerror', (e) => errors.push(e.message));
  await q.goto(BASE + '/#/recipes/import');
  await q.locator('input[type=file]').setInputFiles(`${out}/card-without.png`);
  ok(await until(async () => /no recipe inside this picture/.test((await q.getByRole('alert').textContent().catch(() => '')) || '')), 'importing one without says so');
  await q.locator('input[type=file]').setInputFiles(`${out}/card-with.png`);
  ok(await until(async () => (await q.getByRole('button', { name: 'Add to my recipes' }).count()) === 1 && (await q.getByText('Clover honey').count()) === 1), 'importing one with it opens the recipe');
  ok(errors.length === 0, 'no errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
