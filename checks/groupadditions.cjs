const { chromium } = require('playwright');
const sharing = require('./lib/share.cjs');
const zlib = require('zlib');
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
// An ingredient added more than once (the sample batch's staggered Fermaid O) is one row with its
// total, opening to each addition, on the batch, its form, a recipe and a shared recipe.
(async () => {
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' }).first().click(); await p.locator('.hero').waitFor();
  const batchHash = await p.evaluate(() => location.hash);

  const group = p.locator('button.staged-group', { hasText: 'Fermaid O' });
  const parts = p.getByRole('list', { name: 'Fermaid O additions' }).getByRole('listitem');
  ok(await until(async () => (await group.count()) === 1 && /4 doses.*3\.6 g.*1 of 4 added/.test(await flat(group))), 'four doses are one row: 4 doses, 3.6 g, 1 of 4 added');
  ok((await p.locator('.staged-row', { hasText: 'Fermaid O' }).count()) === 1 && (await group.getAttribute('aria-expanded')) === 'true' && (await parts.count()) === 4, 'open to start with, while there are doses to give');
  await group.click();
  ok(await until(async () => (await group.getAttribute('aria-expanded')) === 'false' && (await parts.count()) === 0), 'tapped, it folds');
  ok((await p.locator('.staged-group').count()) === 1 && (await p.locator('.staged-row', { hasText: 'Orange blossom honey' }).count()) === 1, 'an ingredient added once is a row as before');
  ok((await p.locator('.timeline-title', { hasText: 'Fermaid O' }).count()) === 1, 'the timeline still has each entry');
  await group.click();
  ok(await until(async () => (await parts.count()) === 4 && (await group.getAttribute('aria-expanded')) === 'true'), 'opened, it lists each addition');
  ok(/^10\.9 g/.test(await flat(parts.first())) && (await parts.first().getByLabel(/^Added /).count()) === 1, 'the first with the date it went in');
  await p.screenshot({ path: out + '/groupadditions-open.png' });
  await p.getByRole('button', { name: 'Log Fermaid O as added, addition 2 of 4' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add to timeline' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  ok(await until(async () => /2 of 4 added/.test(await flat(group)) && (await parts.count()) === 4), 'one is logged from there, and the row stays open: 2 of 4 added');
  for (const n of [3, 4]) {
    await p.getByRole('button', { name: `Log Fermaid O as added, addition ${n} of 4` }).click();
    await p.getByRole('dialog').getByRole('button', { name: 'Add to timeline' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  }
  ok(await until(async () => (await group.getByLabel(/^Added /).count()) === 1 && !/of 4 added/.test(await flat(group))), 'all in, the row is ticked with the last date');

  // Editing one addition
  await p.goto(BASE + '/' + batchHash + '/edit'); await p.locator('form').first().waitFor();
  await group.click();
  await p.getByRole('button', { name: /^Fermaid O, addition 2 of 4/ }).click();
  await p.getByRole('dialog').getByLabel('Quantity').fill('1.5');
  await p.getByRole('dialog').getByRole('button', { name: /^(Save|Update|Done)/ }).first().click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  ok(await until(async () => /4 additions4\.2 g/.test(await flat(group)) && (await parts.count()) === 4), 'editing one addition changes the total: 4.2 g');
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.locator('.hero').waitFor();

  // A recipe from it, and sharing
  await p.getByRole('button', { name: 'Save as recipe' }).click();
  await p.getByRole('dialog').last().getByRole('button', { name: /^Save/ }).last().click();
  await until(async () => (await p.getByRole('dialog').count()) === 0);
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' }).first().click(); await p.locator('.hero-sub').waitFor();
  ok(await until(async () => /4 additions4\.2 g$/.test(await flat(group))), 'its recipe has the same row, with nothing to log');
  await group.click();
  ok(await until(async () => (await parts.count()) === 4) && (await parts.getByRole('button').count()) === 0, 'and opens the same way');
  await p.getByRole('button', { name: 'Share recipe' }).click();
  await sharing(p).to('Messages');
  const box = p.locator('#share-text');
  const code = async () => (/#\/r\/([\w-]+)/.exec(await box.inputValue()) || [])[1];
  ok(await until(async () => (await box.inputValue()).includes('- 4.2 g Fermaid O, in 4 additions: 0.9 g, then 1.5 g, then 0.9 g, then 0.9 g')), 'shared, it is one line with each amount in turn');
  await until(code);
  const shared = JSON.parse(zlib.inflateRawSync(Buffer.from((await code()).slice(1), 'base64url')).toString());
  ok(shared.ingredients.filter((l) => l.name === 'Fermaid O').map((l) => l.quantity).join() === '0.9,1.5,0.9,0.9', 'the link keeps each addition');
  const q = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  q.on('pageerror', (e) => errors.push(e.message));
  await q.goto(BASE + '/#/r/' + (await code()));
  const row = q.locator('.shared-lines li', { hasText: 'Fermaid O' });
  ok(await until(async () => (await row.count()) === 1 && (await flat(row)).includes('4.2 g, in 4 additions: 0.9 g, then 1.5 g')), 'someone opening it sees one row, with how it goes in');
  await q.screenshot({ path: out + '/groupadditions-shared.png', fullPage: true });

  // Changing one addition on the batch, then bringing it to the recipe: listed, and only it changes
  await p.goto(BASE + '/' + batchHash + '/edit'); await p.locator('form').first().waitFor();
  await group.click();
  await p.getByRole('button', { name: /^Fermaid O, addition 1 of 4/ }).click();
  await p.getByRole('dialog').getByLabel('Quantity').fill('2');
  await p.getByRole('dialog').getByRole('button', { name: /^(Save|Update|Done)/ }).first().click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.locator('.hero').waitFor();
  await p.getByRole('button', { name: 'Update recipe' }).first().click();
  const update = p.getByRole('dialog', { name: 'Update recipe' });
  ok(await until(async () => (await flat(update)).includes('Changed Fermaid O: 4.2 g, in 4 additions: 0.9 g, then 1.5 g, then 0.9 g, then 0.9 g, Primary → 5.3 g, in 4 additions: 2 g, then 1.5 g')), 'Update recipe lists a change to the first addition');
  await update.getByRole('button', { name: /^Update recipe/ }).click();
  await until(async () => (await p.getByRole('dialog').count()) === 0);
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' }).first().click(); await p.locator('.hero-sub').waitFor();
  await group.click();
  ok(await until(async () => /5\.3 g/.test(await flat(group)) && (await parts.allTextContents()).join('|') === '12 g|21.5 g|30.9 g|40.9 g'), 'the recipe takes it, and keeps the other additions');
  ok(await until(async () => (await flat(p.locator('.version-banner'))).includes('Fermaid O 4.2 g, in 4 additions')), 'its changes since version 1 list it too');
  await p.screenshot({ path: out + '/groupadditions-changes.png', fullPage: true });
  ok(errors.length === 0, 'no errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
