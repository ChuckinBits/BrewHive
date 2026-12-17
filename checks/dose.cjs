const { chromium } = require('playwright');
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
// Doses by concentration (mg/L): Nagardo when stabilizing, at 20 mg/L, worked out for the batch's
// volume; any ingredient dosed in mg/L; and a total that waits for a volume, then fills in.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const sheet = () => p.locator('.sheet').last();
  const all = (store) => p.evaluate((store) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).getAll(); q.onsuccess = () => { res(q.result); r.result.close(); }; }; }), store);
  const addEntry = async (label) => {
    await p.getByRole('button', { name: 'Add entry' }).click();
    await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: label, exact: true }).click();
  };
  // After stabilizing, "Done fermenting": kept in its stage.
  const closeAfter = async () => {
    const keep = p.getByRole('button', { name: /^Keep it in/ });
    await keep.first().waitFor({ timeout: 5000 });
    await keep.first().click();
    await until(async () => (await p.locator('.sheet').count()) === 0);
  };
  const open = async (name) => { await p.goto(BASE + '/'); await p.locator('.shelf-item', { hasText: name }).first().click(); await p.waitForSelector('.hero'); return p.url().match(/#\/batches\/([^/?]+)/)[1]; };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // 1. Stabilized with Nagardo: 20 mg/L, and what it comes to in this 1 gal batch
  let id = await open('Bramble Melomel #2');
  await addEntry('Stabilized');
  await sheet().getByLabel('Method').selectOption('Nagardo');
  const line = sheet().locator('.addition').first();
  ok(await until(async () => (await line.count()) === 1 && (await line.locator('input[role=combobox]').inputValue()) === 'Nagardo'), 'Nagardo adds its ingredient line');
  ok((await line.getByLabel('Dose', { exact: true }).inputValue()) === '20' && (await line.getByLabel('Unit').inputValue()) === 'mg/L', 'at 20 mg/L');
  ok((await line.getByLabel('Total (g)').inputValue()) === '0.076', 'which is 0.076 g in 1 gal');
  ok(!/Usually/.test(await line.textContent()) && /comes to in 1 gal/.test(await line.textContent()), 'no "usual" dose (there is no standard yet), and what the total is');
  await line.getByLabel('Total (g)').fill('0.1');
  ok((await line.getByLabel('Dose', { exact: true }).inputValue()) === '26.4', 'typing a total works the dose out: 26.4 mg/L');
  await line.getByLabel('Dose', { exact: true }).fill('20');
  ok((await line.getByLabel('Total (g)').inputValue()) === '0.076', 'and the dose, the total');
  await sheet().screenshot({ path: `${out}/dose-nagardo.png` });
  await sheet().getByRole('button', { name: 'Save entry' }).click(); await closeAfter();
  let entries = (await all('events')).filter((e) => e.batchId === id && !e.deletedAt);
  const stab = entries.find((e) => e.type === 'stabilize' && e.method === 'Nagardo');
  const nag = entries.find((e) => e.type === 'ingredient' && e.ingredient === 'Nagardo');
  ok(stab && nag && nag.partOf === stab.id, 'Stabilized Nagardo, with Nagardo as its ingredient entry');
  ok(nag.quantity === '0.076' && nag.unit === 'g' && nag.dose && nag.dose.quantity === '20' && nag.dose.unit === 'mg/L' && nag.amount === '20 mg/L (0.076 g)', 'logged as 0.076 g, with its dose: ' + nag.amount);
  ok(nag.ingredientId === 'starter-nagardo', 'linked to your Nagardo');
  let batch = (await all('batches')).find((x) => x.id === id);
  ok(batch.ingredients.some((l) => l.name === 'Nagardo' && l.dose && l.quantity === '0.076'), "on the batch's ingredients too");
  ok(await until(async () => (await p.getByText('20 mg/L (0.076 g)').count()) > 0), 'the timeline says 20 mg/L (0.076 g)');

  // 2. Any ingredient can be dosed in mg/L
  await addEntry('Ingredient');
  await sheet().getByRole('combobox', { name: 'Ingredient' }).fill('Wine tannin');
  const units = await sheet().getByLabel('Unit').locator('option').allTextContents();
  ok(units.includes('mg/L'), 'mg/L is a unit for any ingredient');
  await sheet().getByLabel('Unit').selectOption('mg/L');
  await sheet().getByLabel('Dose', { exact: true }).fill('100');
  ok((await sheet().getByLabel('Total (g)').inputValue()) === '0.38', '100 mg/L of tannin is 0.38 g in 1 gal');
  await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
  entries = (await all('events')).filter((e) => e.batchId === id && !e.deletedAt);
  ok(entries.some((e) => e.ingredient === 'Wine tannin' && e.amount === '100 mg/L (0.38 g)' && e.quantity === '0.38'), 'logged with its dose');

  // 3. No volume: the total waits, then fills in when the volume is set
  id = await open('Orange Blossom Traditional');
  await p.getByRole('link', { name: 'Edit batch' }).click(); await p.waitForSelector('form');
  await p.getByLabel('Volume', { exact: true }).fill('');
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await all('batches')).find((x) => x.id === id).volumeL == null), 'a batch with no volume');
  await addEntry('Stabilized');
  await sheet().getByLabel('Method').selectOption('Nagardo');
  const blank = sheet().locator('.addition').first();
  ok(await until(async () => (await blank.count()) === 1), 'Nagardo line');
  ok((await blank.getByLabel('Total (g)').inputValue()) === '' && (await blank.getByLabel('Total (g)').isDisabled()) && /Worked out once there's a volume\./.test(await blank.textContent()), 'the total is blank until there is a volume');
  await sheet().getByRole('button', { name: 'Save entry' }).click(); await closeAfter();
  entries = (await all('events')).filter((e) => e.batchId === id && !e.deletedAt);
  let waiting = entries.find((e) => e.type === 'ingredient' && e.ingredient === 'Nagardo');
  ok(waiting && waiting.quantity === '' && waiting.amount === '20 mg/L', 'logged as 20 mg/L, no total yet');
  await p.getByRole('link', { name: 'Edit batch' }).click(); await p.waitForSelector('form');
  await p.getByLabel('Volume', { exact: true }).fill('5');
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await all('events')).find((e) => e.id === waiting.id).quantity === '0.38'), 'setting 5 gal fills in the total: 0.38 g');
  waiting = (await all('events')).find((e) => e.id === waiting.id);
  batch = (await all('batches')).find((x) => x.id === id);
  ok(waiting.amount === '20 mg/L (0.38 g)' && batch.ingredients.some((l) => l.name === 'Nagardo' && l.quantity === '0.38' && l.amount === '20 mg/L (0.38 g)'), 'on the entry and the batch line');

  // 4. Editing the batch's Nagardo line keeps it a dose
  await p.getByRole('link', { name: 'Edit batch' }).click(); await p.waitForSelector('form');
  await p.locator('form').getByRole('button', { name: /Nagardo/ }).first().click();
  ok(await until(async () => (await p.getByRole('dialog').getByLabel('Dose', { exact: true }).count()) === 1), 'the line opens as a dose');
  ok((await p.getByRole('dialog').getByLabel('Dose', { exact: true }).inputValue()) === '20' && (await p.getByRole('dialog').getByLabel('Total (g)').inputValue()) === '0.38', '20 mg/L, 0.38 g');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
