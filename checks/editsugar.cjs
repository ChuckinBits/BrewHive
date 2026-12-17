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
// Sugar added: several sweeteners, and editing them. What's logged with it can be changed, added to or
// cleared, as when it was added, and its Ingredient entries and the batch's ingredients follow.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const what = () => p.getByRole('combobox', { name: 'What you added (optional)' });
  const ingredientEntries = () => p.locator('.timeline').getByText(/^Ingredient/);
  const pageText = () => p.locator('main').innerText();
  const save = async (name) => { await p.getByRole('button', { name }).click(); await p.waitForTimeout(400); };
  const editSugar = async () => { await p.getByRole('button', { name: /^Edit Backsweetened/ }).click(); await what().waitFor(); };

  await p.goto(BASE + '/#/batches/new');
  await p.getByLabel('Name').fill('Edit sugar'); await p.getByLabel(/^Original gravity/).fill('1.100');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Aging' }).click();
  await p.getByRole('textbox', { name: 'Final gravity (optional)' }).fill('1.000');
  await p.getByRole('button', { name: 'Move to Aging' }).click(); await p.waitForTimeout(400);

  // Backsweetened with nothing picked, then the honey added by editing it.
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Sugar added', exact: true }).click();
  await p.getByLabel(/^Gravity after adding/).fill('1.015');
  await save('Save entry');
  ok(!(await pageText()).includes('Clover honey'), 'backsweetened with nothing picked: no honey on the batch');
  await editSugar();
  ok((await what().inputValue()) === '', 'editing it: the picker is there, empty');
  await what().fill('Clover honey'); await p.getByRole('option', { name: /^Clover honey/ }).first().click();
  await p.getByLabel('Quantity').fill('1'); await p.getByLabel('Unit').selectOption('lb');
  await save('Save changes');
  ok(await until(async () => (await pageText()).includes('Clover honey')), 'honey picked while editing: on the batch');
  ok(await until(async () => (await p.getByText(/Clover honey.*1 lb|1 lb.*Clover honey/).count()) >= 1), 'with its amount, 1 lb');

  // Changed: the same entry and line, with the new amount.
  await editSugar();
  ok((await what().inputValue()) === 'Clover honey' && (await p.getByLabel('Quantity').inputValue()) === '1', 'editing again: the picker starts with Clover honey, 1');
  ok((await p.getByLabel('Unit').inputValue()) === 'lb', 'in lb');
  await p.getByLabel('Quantity').fill('2');
  await save('Save changes');
  ok(await until(async () => (await p.getByText(/Clover honey.*2 lb|2 lb.*Clover honey/).count()) >= 1), 'amount changed to 2 lb');
  ok((await p.getByText(/Clover honey.*1 lb|1 lb.*Clover honey/).count()) === 0, 'and the 1 lb is gone, not added twice');

  // Cleared: off the timeline and the batch's ingredients.
  await editSugar();
  await what().fill('');
  await save('Save changes');
  ok(await until(async () => !(await pageText()).includes('Clover honey')), 'honey cleared: off the timeline and the batch ingredients');
  ok(await until(async () => (await p.getByRole('button', { name: /^Edit Backsweetened/ }).count()) === 1), 'the backsweetening itself stays');


  // Several sweeteners: two on a new entry, with the estimate from both; then one removed and another added by editing.
  await p.goto(BASE + '/#/batches/new');
  await p.getByLabel('Name').fill('Two sugars'); await p.getByLabel(/^Original gravity/).fill('1.100');
  await p.getByLabel(/^Volume/).first().fill('1');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Aging' }).click();
  await p.getByRole('textbox', { name: 'Final gravity (optional)' }).fill('1.000');
  await p.getByRole('button', { name: 'Move to Aging' }).click(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Sugar added', exact: true }).click();
  ok((await p.getByRole('button', { name: /^Remove / }).count()) === 0, 'one sweetener line: no Remove button');
  await what().fill('Clover honey'); await p.getByRole('option', { name: /^Clover honey/ }).first().click();
  await p.getByLabel('Quantity').fill('1'); await p.getByLabel('Unit').selectOption('lb');
  await p.getByRole('button', { name: 'Add another sweetener' }).click();
  const also = p.getByRole('combobox', { name: 'And' });
  await also.fill('Cane sugar'); await p.getByRole('option', { name: /^Cane sugar/ }).first().click();
  await p.getByLabel('Quantity').nth(1).fill('4'); await p.getByLabel('Unit').nth(1).selectOption('oz');
  ok(await until(async () => (await p.getByText(/About 1\.04\d from 1 lb Clover honey and 4 oz Cane sugar in 1 gal/).count()) === 1), 'two sweeteners: the gravity estimate counts both');
  ok((await p.getByRole('button', { name: /^Remove / }).count()) === 2, 'with a Remove button on each');
  await save('Save entry');
  ok(await until(async () => (await p.getByText(/Clover honey.*1 lb|1 lb.*Clover honey/).count()) >= 1 && (await p.getByText(/Cane sugar.*4 oz|4 oz.*Cane sugar/).count()) >= 1), 'both logged, each with its amount');
  await editSugar();
  ok((await what().inputValue()) === 'Clover honey' && (await also.inputValue()) === 'Cane sugar', 'editing: both sweeteners are there');
  await p.getByRole('button', { name: 'Remove Cane sugar' }).click();
  await p.getByRole('button', { name: 'Add another sweetener' }).click();
  // Typed in full: the short list here offers this batch's sugars first, and the name matches your ingredients as it's saved.
  await also.fill('Maple syrup'); await p.getByLabel('Quantity').nth(1).click();
  await p.getByLabel('Quantity').nth(1).fill('8'); await p.getByLabel('Unit').nth(1).selectOption('oz');
  await save('Save changes');
  ok(await until(async () => !(await pageText()).includes('Cane sugar')), 'the removed one is off the timeline and the ingredients');
  ok(await until(async () => (await p.getByText(/Maple syrup.*8 oz|8 oz.*Maple syrup/).count()) >= 1), 'the added one is logged');
  ok((await p.getByText(/Clover honey.*1 lb|1 lb.*Clover honey/).count()) >= 1, 'the honey stays as it was');

  // Maple syrup by volume: weighed from its volume for the estimate (it's measured in fl oz).
  await p.goto(BASE + '/#/batches/new');
  await p.getByLabel('Name').fill('Maple'); await p.getByLabel(/^Original gravity/).fill('1.100');
  await p.getByLabel(/^Volume/).first().fill('1');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Aging' }).click();
  await p.getByRole('textbox', { name: 'Final gravity (optional)' }).fill('1.000');
  await p.getByRole('button', { name: 'Move to Aging' }).click(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Sugar added', exact: true }).click();
  await what().fill('Maple syrup'); await p.getByRole('option', { name: /^Maple syrup/ }).first().click();
  await p.getByLabel('Quantity').fill('16'); await p.getByLabel('Unit').selectOption('fl oz');
  ok(await until(async () => (await p.getByText(/About 1\.037 from 16 fl oz in 1 gal/).count()) === 1), 'maple syrup in fl oz: an estimate, about 1.037');
  await p.getByLabel('Unit').selectOption('cup'); await what().fill('Cane sugar'); await p.getByRole('option', { name: /^Cane sugar/ }).first().click();
  await p.getByLabel('Unit').selectOption('cup');
  ok(await until(async () => (await p.getByText(/^About 1\./).count()) === 0), 'cane sugar by the cup: no estimate, as its weight is unknown');

  // A new sweetener saved from the entry: "Save as a new ingredient" opens the New ingredient sheet,
  // whose Save adds it to your ingredients (it did nothing when its form sat inside the entry's).
  await p.getByRole('button', { name: 'Close' }).last().click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Sugar added', exact: true }).click();
  await what().fill('Agave nectar');
  await p.getByRole('button', { name: /Save "Agave nectar" as a new ingredient/ }).click();
  const newSheet = p.getByRole('dialog', { name: 'New ingredient' });
  await newSheet.getByRole('button', { name: 'Save new ingredient' }).click();
  ok(await until(async () => (await newSheet.count()) === 0), 'New ingredient saved: its sheet closes');
  ok((await p.getByRole('dialog', { name: 'Add to timeline' }).count()) === 1 && (await what().inputValue()) === 'Agave nectar', 'back on the entry, not saved yet, with Agave nectar picked');
  await p.getByLabel('Quantity').fill('6'); await p.getByLabel('Unit').selectOption('oz');
  await save('Save entry');
  ok(await until(async () => (await p.getByText(/Agave nectar.*6 oz|6 oz.*Agave nectar/).count()) >= 1), 'logged on the batch, 6 oz');
  await p.goto(BASE + '/#/ingredients');
  ok(await until(async () => (await p.getByText('Agave nectar', { exact: true }).count()) >= 1), 'and in your ingredients');

  console.log(errors.length ? 'CONSOLE ERRORS:\n' + errors.join('\n') : 'no console errors');
  await b.close();
  if (errors.length) process.exit(1);
})().catch(e => { console.error(e.message); process.exit(1); });
