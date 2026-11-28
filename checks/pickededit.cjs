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
// Editing a picked ingredient from a batch: "Edit <name>" opens its page on top (stock, purchases,
// price, details) without leaving the batch form, and what's changed there shows right away.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const sheets = p.getByRole('dialog');
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();

  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByLabel('Name').fill('Edit from batch');
  await p.getByRole('button', { name: 'Add ingredient' }).click();
  const add = sheets.first();
  await add.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Clover');
  await add.getByRole('option', { name: /Clover honey/ }).getByRole('button').click();
  await add.getByLabel('Quantity').fill('3');

  // 1. A picked ingredient offers its page; a typed new name doesn't
  ok(await until(async () => (await add.getByRole('button', { name: 'Edit Clover honey' }).count()) === 1), 'picking Clover honey shows Edit Clover honey');
  ok((await add.locator('.picked-actions .stock-amount').count()) === 0, 'no on-hand amount while it is not tracked');

  // 2. Its page opens on top, with stock and details
  await add.getByRole('button', { name: 'Edit Clover honey' }).click();
  const page = sheets.last();
  ok(await until(async () => (await sheets.count()) === 2 && (await page.getAttribute('aria-label')) === 'Clover honey'), 'its page opens on top of the ingredient sheet');
  ok(await until(async () => (await page.getByRole('region', { name: 'Stock' }).count()) === 1 && (await page.getByLabel('Name').inputValue()) === 'Clover honey'), 'with its stock and its details');
  ok((await page.getByRole('button', { name: /^Delete/ }).count()) === 0, 'no Delete from inside a batch');

  // 3. Log a purchase there
  await page.getByRole('button', { name: '+ Add purchase' }).click();
  const buy = sheets.last();
  await buy.getByLabel('Amount bought').fill('12'); await buy.getByLabel('Unit').selectOption('lb'); await buy.getByLabel(/^Price paid/).fill('24');
  await buy.getByRole('button', { name: 'Add purchase' }).click();
  ok(await until(async () => (await sheets.count()) === 2), 'the purchase sheet closes back to the ingredient page');
  ok(await until(async () => (await text(page.locator('.stock-big'))) === '12 lb on hand'), 'the page shows 12 lb on hand');

  // 4. Escape closes only the top sheet
  await p.keyboard.press('Escape');
  ok(await until(async () => (await sheets.count()) === 1), 'Escape closes only the ingredient page');
  ok(await until(async () => (await text(add.locator('.picked-actions .stock-amount'))) === '12 lb on hand'), 'back in the batch, it shows 12 lb on hand');
  ok((await add.getByLabel('Quantity').inputValue()) === '3', 'what was typed in the sheet is still there');

  // 5. A price set on its page fills in Price paid; a rename follows
  await add.getByRole('button', { name: 'Edit Clover honey' }).click();
  const again = sheets.last();
  await again.getByLabel('Name').fill('Clover honey (local)');
  await again.getByLabel(/^Price/).fill('22'); await again.getByLabel('Amount').fill('12'); await again.getByLabel('Unit').last().selectOption('lb');
  await again.getByRole('button', { name: 'Save ingredient' }).click();
  ok(await until(async () => (await sheets.count()) === 1), 'Save ingredient closes its page');
  ok(await until(async () => (await add.getByRole('combobox', { name: 'Ingredient', exact: true }).inputValue()) === 'Clover honey (local)'), 'the renamed ingredient follows in the batch');
  ok(await until(async () => (await add.getByLabel(/^Price \(/).inputValue()) === '22'), 'Price paid picks up the new price');
  await p.screenshot({ path: out + '/picked-edit.png' });

  // 6. Adding it, then saving the batch, keeps the batch form intact
  await add.getByRole('button', { name: 'Add ingredient' }).click(); await add.waitFor({ state: 'detached' });
  ok((await p.getByLabel('Name').inputValue()) === 'Edit from batch', 'the batch form kept its name');
  ok(/Clover honey \(local\)/.test(await text(p.locator('form'))), 'and lists the ingredient');
  ok(!(await p.evaluate(() => document.body.classList.contains('sheet-open'))), 'the page scrolls again once every sheet is closed');

  // 7. The timeline's ingredient entry offers it too
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await sheets.last().getByRole('radio', { name: 'Ingredient' }).click();
  await sheets.last().getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Fermaid');
  await sheets.last().getByRole('option', { name: /Fermaid O/ }).getByRole('button').click();
  ok(await until(async () => (await sheets.last().getByRole('button', { name: 'Edit Fermaid O' }).count()) === 1), 'a timeline ingredient entry offers Edit Fermaid O');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
