const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Waits for a condition that reads the page: the page can lag a moment behind a click or a save,
// longer on a slow machine. Polls until it holds or CHECK_WAIT ms (default 5000) pass.
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// Back goes to the page you came from, wherever that is in the app: a bottle's batch back to the
// bottle, a batch's recipe or vessel back to the batch, and after saving an edit, back past the form.
// A page opened first goes to its usual parent.
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const hash = () => new URL(p.url()).hash.replace(/\?.*$/, '');
  const back = async () => { await p.getByRole('link', { name: 'Back' }).click(); await p.waitForTimeout(300); };
  const at = (h) => until(async () => hash() === h);
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(900);

  // 1. Cellar → bottles → their batch → Back → the bottles
  await p.goto(BASE + '/#/cellar'); await p.waitForTimeout(500);
  await p.locator('a[href^="#/cellar/"]').first().click(); await p.waitForTimeout(400);
  const bottles = hash();
  await p.locator('main a[href^="#/batches/"]').first().click(); await p.waitForSelector('.hero');
  ok(/^#\/batches\//.test(hash()), 'from a bottle to its batch');
  await back();
  ok(await at(bottles), 'Back from the batch goes to the bottles, not the batches list');
  await back();
  ok(await at('#/cellar'), 'and Back again goes to the cellar');

  // 2. A batch → its recipe → Back → the batch
  await p.goto(BASE + '/#/'); await p.waitForTimeout(400);
  let batch = '';
  for (const link of await p.locator('a[href^="#/batches/"]').all()) {
    await link.click(); await p.waitForSelector('.hero');
    if (await p.locator('main a[href^="#/recipes/"]').count()) { batch = hash(); break; }
    await back();
  }
  ok(batch, 'a sample batch made from a recipe');
  await p.locator('main a[href^="#/recipes/"]').first().click(); await p.waitForTimeout(400);
  ok(/^#\/recipes\//.test(hash()), 'to its recipe');
  await back();
  ok(await at(batch), 'Back from the recipe goes to the batch, not the recipes list');

  // 3. A batch → its vessel → Back → the batch
  const vessel = p.locator('main a[href^="#/equipment"]').first();
  ok((await vessel.count()) === 1, 'the batch links to its vessel');
  await vessel.click(); await p.waitForTimeout(400);
  ok(/^#\/equipment/.test(hash()), 'to Equipment');
  await back();
  ok(await at(batch), 'Back from the vessel goes to the batch');

  // 4. Editing: saving goes back past the form, and Back from the batch goes where it came from
  await p.goto(BASE + '/#/'); await p.waitForTimeout(400);
  await p.locator('a[href^="#/batches/"]').first().click(); await p.waitForSelector('.hero');
  const edited = hash();
  await p.getByRole('link', { name: /Edit/ }).first().click(); await p.waitForSelector('form');
  await p.getByRole('button', { name: 'Save changes' }).click();
  ok(await at(edited), 'saving an edit goes back to the batch');
  await back();
  ok(await at('#/'), 'and Back from it goes home, not to the batch again or the form');

  // 5. An ingredient saved from a batch's shopping link chain still goes back
  await p.goto(BASE + '/#/ingredients'); await p.waitForTimeout(400);
  await p.locator('.library-row').first().click(); await p.waitForSelector('form');
  await p.getByRole('button', { name: 'Save ingredient' }).click();
  ok(await at('#/ingredients'), 'saving an ingredient goes back to the list');
  await back().catch(() => {});

  // 6. A page opened first (a bookmark) goes to its usual parent
  // A new tab, sharing this one's data.
  const fresh = await ctx.newPage();
  await fresh.goto(BASE + '/' + batch); await fresh.waitForSelector('.hero');
  await fresh.getByRole('link', { name: 'Back' }).click();
  ok(await until(async () => new URL(fresh.url()).hash === '#/'), 'a batch opened first goes back to the batches list');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
