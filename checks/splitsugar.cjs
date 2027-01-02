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
// Sugar added on a sub-batch: the gravity estimate starts from the last reading before the split,
// which the sub-batch inherits, not from the OG it carried over.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // A 2 gallon batch at 1.050 that finishes at 1.000
  await p.goto(BASE + '/#/batches/new');
  await p.getByLabel('Name').fill('Split sugar'); await p.getByLabel(/^Original gravity/).fill('1.050');
  await p.getByLabel(/^Volume/).first().fill('2');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Gravity reading', exact: true }).click();
  await p.getByRole('textbox', { name: 'Specific gravity' }).fill('1.000');
  await p.getByRole('button', { name: 'Save entry' }).click(); await p.waitForTimeout(400);

  // Racked into two 1 gallon jars and split into A and B
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Secondary' }).click();
  const rack = p.getByRole('dialog', { name: 'Racked into a new vessel?' });
  await rack.waitFor();
  await rack.getByLabel('Racked into').selectOption({ label: 'Jar C · 1 gal · free' });
  await rack.getByRole('button', { name: 'Add another vessel' }).click();
  await rack.getByLabel('Racked into 2').selectOption({ label: 'Jar D · 1 gal · free' });
  await rack.getByRole('button', { name: 'Log racking' }).click();
  const split = p.getByRole('dialog', { name: 'Make sub-batches?' });
  await split.getByRole('button', { name: /^Split into 2 batches/ }).click();
  await p.waitForFunction(() => document.querySelector('.topbar')?.textContent?.includes('Split sugar A'));

  // A, backsweetened with 9 oz of honey: about 1.019 from the 1.000 reading, not 1.067 from the OG
  await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Split sugar A/ }).first().click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Sugar added', exact: true }).click();
  const what = p.getByRole('combobox', { name: 'What you added (optional)' });
  await what.fill('Clover honey'); await p.getByRole('option', { name: /^Clover honey/ }).first().click();
  await p.getByLabel('Quantity').fill('9'); await p.getByLabel('Unit').selectOption('oz');
  const estimate = () => p.getByText(/^About 1\.\d{3} from 9 oz in 1 gal/).textContent().catch(() => '');
  ok(await until(async () => /About 1\.019 /.test(await estimate())), `the estimate is about 1.019 from the reading before the split (got "${await estimate()}")`);
  ok((await p.getByLabel(/^Gravity after adding/).getAttribute('placeholder')) === '1.019', 'and the gravity field suggests 1.019');
  await p.screenshot({ path: `${out}/splitsugar.png` });
  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
