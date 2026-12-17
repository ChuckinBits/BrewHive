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
// Editing a Sugar added entry: the honey or sugar logged with it can be changed, added or cleared,
// as when it was added, and its Ingredient entry and the batch's ingredients follow.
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

  console.log(errors.length ? 'CONSOLE ERRORS:\n' + errors.join('\n') : 'no console errors');
  await b.close();
  if (errors.length) process.exit(1);
})().catch(e => { console.error(e.message); process.exit(1); });
