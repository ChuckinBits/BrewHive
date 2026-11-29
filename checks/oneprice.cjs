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
// One price per ingredient: once bought with a price, its stock is its price. The ingredient page
// shows it in place of the Cost fields, and a batch uses it unless a price is typed in for that batch.
// The case reported: Black tea bought 12 oz for $12, with a Cost of $24 for 12 oz, 2 oz in a batch.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const sheets = p.getByRole('dialog');
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const batchCost = () => text(p.locator('dt', { hasText: 'Ingredient cost' }).locator('xpath=following-sibling::dd[1]'));

  // 1. A Cost of $24 for 12 oz first, then a purchase of 12 oz for $12
  await p.goto(BASE + '/#/ingredients'); await p.waitForTimeout(500);
  await p.locator('.library-row', { has: p.locator('.library-name', { hasText: /^Black tea$/ }) }).click();
  await p.getByLabel(/^Price/).fill('24'); await p.getByLabel('Amount').fill('12'); await p.getByLabel('Unit').last().selectOption('oz');
  await p.getByRole('button', { name: 'Save ingredient' }).click(); await p.waitForURL(/#\/ingredients$/);
  await p.locator('.library-row', { has: p.locator('.library-name', { hasText: /^Black tea$/ }) }).click();
  ok(await until(async () => (await p.getByLabel(/^Price \(/).count()) === 1), 'before any purchase, the Cost fields are there');
  await p.getByRole('button', { name: '+ Add purchase' }).click();
  await sheets.last().getByLabel('Amount bought').fill('12'); await sheets.last().getByLabel('Unit').selectOption('oz'); await sheets.last().getByLabel(/^Price paid/).fill('12');
  await sheets.last().getByRole('button', { name: 'Add purchase' }).click(); await sheets.last().waitFor({ state: 'detached' });

  // 2. The ingredient page now shows the price from stock in place of the Cost fields
  ok(await until(async () => (await p.getByLabel(/^Price \(/).count()) === 0), 'after a purchase with a price, the Cost fields are gone');
  const shown = await text(p.locator('.cost-from-stock'));
  ok(/Price ?\$1\.00 \/ oz the average of your purchases/.test(shown), 'in their place: $1.00 / oz, the average of your purchases');
  await p.screenshot({ path: out + '/oneprice-page.png', fullPage: true });
  // Saving the page keeps the old Cost underneath, unchanged
  await p.getByLabel('Notes').fill('Assam'); await p.getByRole('button', { name: 'Save ingredient' }).click(); await p.waitForURL(/#\/ingredients$/);

  // 3. A batch: the sheet shows the stock price, and the batch costs what the sheet said
  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByLabel('Name').fill('Tea test'); await p.getByRole('textbox', { name: 'Volume' }).fill('1');
  await p.getByRole('button', { name: 'Add ingredient' }).click();
  const add = sheets.first();
  await add.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Black tea');
  await add.getByRole('option', { name: /Black tea/ }).first().getByRole('button').click();
  await add.getByLabel('Quantity').fill('2'); await add.getByLabel('Unit').first().selectOption('oz');
  const useStock = add.getByRole('checkbox', { name: /Use the price from your stock/ });
  ok(await until(async () => (await useStock.count()) === 1 && (await useStock.isChecked())), 'the sheet offers the stock price, ticked');
  const said = await text(add.locator('label.check-field', { hasText: 'Use the price from your stock' }));
  ok(/\(\$1\.00 \/ oz = \$2\.00 in this batch\)/.test(said), 'it says $1.00 / oz = $2.00 in this batch');
  ok((await add.getByLabel(/^Price \(/).count()) === 0 && (await add.getByText('Also update the price').count()) === 0, 'no Price paid fields and no "Also update the price" while it is ticked');
  await p.screenshot({ path: out + '/oneprice-sheet.png' });
  await add.getByRole('button', { name: 'Add ingredient' }).click(); await add.waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await batchCost()) === '$2.00'), 'the batch costs $2.00, as the sheet said');

  // 4. A price typed in for this batch is what it costs
  await p.goto(p.url().replace(/#\/batches\/([^/?]+).*$/, '#/batches/$1/edit')); await p.waitForSelector('form');
  await p.locator('form .staged-row', { has: p.locator('.staged-name', { hasText: /^Black tea$/ }) }).click();
  const edit = sheets.last();
  await edit.getByRole('checkbox', { name: /Use the price from your stock/ }).uncheck();
  ok(await until(async () => (await edit.getByRole('group', { name: 'Price paid for this batch' }).count()) === 1), 'unticked: Price paid for this batch appears');
  ok((await edit.getByLabel(/^Price \(/).inputValue()) === '1', 'starting from the stock price');
  await edit.getByLabel(/^Price \(/).fill(''); await edit.getByRole('button', { name: 'Save ingredient' }).click();
  ok(await until(async () => /Enter what you paid for this batch/.test(await text(edit.getByRole('alert')))), 'an empty price is refused while unticked');
  await edit.getByLabel(/^Price \(/).fill('3'); await edit.getByLabel('Amount').fill('1'); await edit.getByLabel('Unit').last().selectOption('oz');
  ok(await until(async () => /= \$6\.00 in this batch/.test(await text(edit))), 'the sheet says $6.00 in this batch');
  await edit.getByRole('button', { name: 'Save ingredient' }).click(); await edit.waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await batchCost()) === '$6.00'), 'the batch costs $6.00: its own price wins over stock');

  // 5. Logging it on the timeline keeps its own price, and still takes it off stock
  await p.locator('.staged-row', { has: p.locator('.staged-name', { hasText: /^Black tea$/ }) }).click();
  await sheets.last().getByRole('button', { name: 'Add to timeline' }).click(); await p.waitForTimeout(600);
  ok(await until(async () => (await batchCost()) === '$6.00'), 'logged, it still costs $6.00');
  await p.goto(BASE + '/#/ingredients'); await p.waitForTimeout(500);
  ok(await until(async () => /10 oz/.test(await text(p.locator('.library-row', { has: p.locator('.library-name', { hasText: /^Black tea$/ }) })))), 'and 10 oz of Black tea are left');

  // 6. Bought just for a batch: with its own price, unticking "Take it out of your stock" leaves stock alone
  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByLabel('Name').fill('Tea bought for it'); await p.getByRole('textbox', { name: 'Volume' }).fill('1');
  await p.getByRole('button', { name: 'Add ingredient' }).click();
  const two = sheets.first();
  await two.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Black tea');
  await two.getByRole('option', { name: /Black tea/ }).first().getByRole('button').click();
  await two.getByLabel('Quantity').fill('4'); await two.getByLabel('Unit').first().selectOption('oz');
  const take = two.getByRole('checkbox', { name: /Take it out of your stock/ });
  ok((await take.count()) === 0, 'priced from stock, there is nothing to ask: it comes out of stock');
  await two.getByRole('checkbox', { name: /Use the price from your stock/ }).uncheck();
  ok(await until(async () => (await take.count()) === 1 && (await take.isChecked())), 'with its own price, "Take it out of your stock" appears, ticked');
  ok(/\(10 oz on hand\)/.test(await text(two.locator('label.check-field', { hasText: 'Take it out of your stock' }))), 'it says how much is on hand: 10 oz');
  await take.uncheck();
  await two.getByLabel(/^Price \(/).fill('5'); await two.getByLabel('Amount').fill('4'); await two.getByLabel('Unit').last().selectOption('oz');
  await p.screenshot({ path: out + '/oneprice-take.png' });
  await two.getByRole('button', { name: 'Add ingredient' }).click(); await two.waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  const teaRow = p.locator('.staged-row', { has: p.locator('.staged-name', { hasText: /^Black tea$/ }) });
  ok(await until(async () => (await teaRow.count()) === 1 && (await teaRow.locator('.stock-tag').count()) === 0), 'its batch line shows no Have / Short: it is not from stock');
  await teaRow.click(); await sheets.last().getByRole('button', { name: 'Add to timeline' }).click(); await p.waitForTimeout(600);
  ok(await until(async () => (await batchCost()) === '$5.00'), 'the batch costs what was paid: $5.00');
  await p.goto(BASE + '/#/ingredients'); await p.waitForTimeout(500);
  ok(await until(async () => /10 oz/.test(await text(p.locator('.library-row', { has: p.locator('.library-name', { hasText: /^Black tea$/ }) })))), 'logged, Black tea is still at 10 oz');

  // 6b. A timeline ingredient entry: priced from stock, with a heads-up when it's more than on hand
  await p.goto(BASE + '/'); await p.getByRole('link', { name: /^Tea test/ }).first().click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add entry' }).click();
  const entry = sheets.last();
  await entry.getByRole('radio', { name: 'Ingredient' }).click();
  await entry.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Black tea');
  await entry.getByRole('option', { name: /Black tea/ }).first().getByRole('button').click();
  await entry.getByLabel('Quantity').fill('3'); await entry.getByLabel('Unit').first().selectOption('oz');
  ok(await until(async () => (await text(entry)).includes('About $3.00 at the average price of your stock for Black tea.')), 'the entry says what it costs: about $3.00 at the stock average');
  ok((await entry.locator('.stock-warning').count()) === 0, 'no warning while there is enough (10 oz)');
  await entry.getByLabel('Quantity').fill('12');
  ok(await until(async () => (await text(entry.locator('.stock-warning'))) === 'You have 10 oz on hand, 2 oz short. Stock stops at 0 until you add a purchase.'), 'more than on hand: You have 10 oz on hand, 2 oz short');
  await p.screenshot({ path: out + '/oneprice-entry.png' });
  await entry.getByRole('button', { name: 'Close' }).click();

  // 7. Changing the default unit on its page changes the sheet's unit, until an amount is typed
  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByRole('button', { name: 'Add ingredient' }).click();
  const three = sheets.first();
  await three.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Hibiscus');
  await three.getByRole('option', { name: /Hibiscus/ }).first().getByRole('button').click();
  const before = await three.getByLabel('Unit').first().inputValue();
  const other = before === 'g' ? 'oz' : 'g';
  await three.getByRole('button', { name: 'Edit Hibiscus' }).click();
  await sheets.last().getByLabel('Default unit').selectOption(other); await sheets.last().getByRole('button', { name: 'Save ingredient' }).click();
  ok(await until(async () => (await sheets.count()) === 1 && (await three.getByLabel('Unit').first().inputValue()) === other), `a new default unit (${before} to ${other}) changes the unit while no amount is typed`);
  await three.getByLabel('Quantity').fill('5');
  await three.getByRole('button', { name: 'Edit Hibiscus' }).click();
  await sheets.last().getByLabel('Default unit').selectOption(before); await sheets.last().getByRole('button', { name: 'Save ingredient' }).click();
  ok(await until(async () => (await sheets.count()) === 1 && (await three.getByLabel('Unit').first().inputValue()) === other), 'with an amount typed, the unit stays as it is');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
