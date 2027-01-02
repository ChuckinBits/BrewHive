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
// Bottling a sub-batch gives the bottles the ABV its page shows, counting the OG and the final
// reading from before the split, not a backsweetened reading taken after it.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const abvTile = () => p.locator('.stat', { has: p.locator('.stat-label', { hasText: /^ABV$/ }) }).locator('.stat-value').first().textContent();
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // A batch at 1.100 that finishes at 1.000: 13.1%
  await p.goto(BASE + '/#/batches/new');
  await p.getByLabel('Name').fill('Split ABV'); await p.getByLabel(/^Original gravity/).fill('1.100');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Gravity reading', exact: true }).click();
  await p.getByRole('textbox', { name: 'Specific gravity' }).fill('1.000');
  await p.getByLabel(/final/i).first().check();
  await p.getByRole('button', { name: 'Save entry' }).click(); await p.waitForTimeout(400);
  const keep = p.getByRole('button', { name: /^Keep it in / }); if (await keep.count()) await keep.click();
  ok(await until(async () => (await abvTile()) === '13.1%'), 'the batch is at 13.1% after its final reading');

  // Racked into two jars and split into A and B
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Secondary' }).click();
  const rack = p.getByRole('dialog', { name: 'Racked into a new vessel?' });
  await rack.waitFor();
  await rack.getByLabel('Racked into').selectOption({ label: 'Jar C · 1 gal · free' });
  await rack.getByRole('button', { name: 'Add another vessel' }).click();
  await rack.getByLabel('Racked into 2').selectOption({ label: 'Jar D · 1 gal · free' });
  await rack.getByRole('button', { name: 'Log racking' }).click();
  const split = p.getByRole('dialog', { name: 'Make sub-batches?' });
  await split.getByRole('button', { name: /^Split into 2 batches/ }).click();
  await p.waitForFunction(() => document.querySelector('.topbar')?.textContent?.includes('Split ABV A'));

  // B is backsweetened to 1.020 (the sugar won't ferment): still 13.1%
  await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Split ABV B/ }).first().click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Sugar added', exact: true }).click();
  await p.getByLabel(/^This will ferment/).uncheck();
  await p.getByLabel(/^Gravity after adding/).fill('1.020');
  await p.getByRole('button', { name: 'Save entry' }).click(); await p.waitForTimeout(400);
  ok(await until(async () => (await abvTile()) === '13.1%'), 'B, backsweetened to 1.020, still shows 13.1%');

  // Bottled: the bottles get 13.1% too, not 10.5% from the backsweetened reading
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Bottled' }).click();
  const bottle = p.getByRole('dialog').last();
  await bottle.waitFor();
  await bottle.getByRole('textbox', { name: 'Bottles filled' }).fill('5');
  await p.screenshot({ path: `${out}/splitabv-bottle.png` });
  await bottle.getByRole('button', { name: 'Add to cellar' }).click(); await p.waitForURL(/#\/cellar/);
  const stored = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('cellar').objectStore('cellar').getAll(); q.onsuccess = () => res(q.result.find((c) => c.name === 'Split ABV B' && !c.deletedAt)?.abv ?? null); }; }));
  ok(await until(async () => (await stored()) === 13.1), `and B's bottles in the cellar get 13.1%, not 10.5% from the backsweetened reading (got ${await stored()}%)`);
  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
