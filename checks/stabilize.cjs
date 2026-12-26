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
// Stabilizing with chemicals, all at once or in two steps (sulfite now, sorbate a day later, with a
// reminder), each stabilizer an ingredient with any amount; and backsweetening with the honey as an
// ingredient, with the gravity it should come to.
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
  const addition = (i) => sheet().locator('.addition').nth(i);
  const qty = (i) => addition(i).getByLabel('Quantity');

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.locator('.shelf-item', { hasText: 'Bramble Melomel #2' }).first().click(); await p.waitForSelector('.hero');
  const batchId = p.url().match(/#\/batches\/([^/?]+)/)[1];
  const mine = async (store) => (await all(store)).filter((r) => r.batchId === batchId && !r.deletedAt);

  // 1. Chemical: the usual stabilizers for a gallon, with any amount
  await addEntry('Stabilized');
  ok(await until(async () => (await sheet().locator('.addition').count()) === 2), 'Chemical starts with two stabilizers');
  ok((await sheet().getByRole('group', { name: 'Steps' }).getByRole('button', { name: 'All at once' }).getAttribute('aria-pressed')) === 'true', 'all at once to start');
  ok((await addition(0).locator('input[role=combobox]').inputValue()) === 'Campden tablets' && (await qty(0).inputValue()) === '1', 'a 1 gal batch: 1 Campden tablet');
  ok(/Usual for 1 gal: 1 tablet\./.test(await addition(0).textContent()), 'with the usual dose under it');
  ok((await addition(1).locator('input[role=combobox]').inputValue()) === 'Potassium sorbate' && (await qty(1).inputValue()) === '0.5', 'and ½ tsp potassium sorbate');
  await addition(0).locator('input[role=combobox]').click();
  ok(await until(async () => (await addition(0).locator('.picker').count()) > 0), 'tapping a stabilizer opens the picker');
  const right = await addition(0).locator('.picker').evaluate((el) => el.getBoundingClientRect().right);
  ok(right <= 390 && (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'and it fits on a phone');
  // A short list: the three stabilizers, then "Other ingredient…" for the full picker
  const options = async (i) => (await addition(i).locator('.picker').getByRole('option').allTextContents()).map((t) => t.trim());
  ok((await options(0)).map((t) => t.replace(/not in stock$/, '')).join('|') === 'Campden tablets|Potassium metabisulfite|Potassium sorbate', 'the picker lists the three stabilizers: ' + (await options(0)).join(', '));
  ok((await options(0)).every((t) => /not in stock$/.test(t)), 'each with what you have (none here)');
  await addition(0).getByRole('button', { name: /^Potassium metabisulfite/ }).click();
  ok((await qty(0).inputValue()) === '0.3' && (await addition(0).getByLabel('Unit').inputValue()) === 'g', 'picking K-meta sets its usual dose, by weight: 0.3 g');
  ok(/Usual for 1 gal: 0\.3 g\./.test(await addition(0).textContent()), 'and the hint says so');
  await addition(0).locator('input[role=combobox]').click();
  await addition(0).getByRole('button', { name: /^Campden tablets/ }).click();
  ok((await qty(0).inputValue()) === '1' && (await addition(0).getByLabel('Unit').inputValue()) === '', 'and back to Campden: 1 tablet');
  await addition(0).locator('input[role=combobox]').click();
  await addition(0).getByRole('button', { name: 'Other ingredient…' }).click();
  ok(await until(async () => (await addition(0).getByRole('listbox', { name: 'Your ingredients' }).count()) === 1), 'Other ingredient… opens the full picker');
  await sheet().getByRole('heading', { name: 'Add to timeline' }).click();

  // 2. Two steps: the sorbate moves after the wait; its amount is yours
  await sheet().getByRole('group', { name: 'Steps' }).getByRole('button', { name: 'Two steps' }).click();
  ok(await until(async () => (await sheet().locator('.additions-then').count()) === 1 && (await sheet().getByLabel('Hours until the second step').inputValue()) === '24'), 'Two steps: "Then, after 24 hours"');
  ok(/Second step/.test(await addition(1).textContent()) && (await qty(1).inputValue()) === '0.5', 'the sorbate is the second step, its amount kept');
  await qty(1).fill('0.75');
  await qty(0).fill('lots');
  await sheet().getByRole('button', { name: 'Save entry' }).click();
  ok(await until(async () => /Enter how much Campden tablets you added/.test(await sheet().textContent())), 'an amount that isn\'t a number asks for one');
  await qty(0).fill('2');
  await sheet().screenshot({ path: `${out}/stabilize-two.png` });
  await sheet().getByRole('button', { name: 'Save entry' }).click();
  // Stabilizing ends fermentation: from Primary it can go to Aging or Secondary, or stay; kept here.
  ok(await until(async () => (await p.getByRole('button', { name: 'Move to Secondary', exact: true }).count()) === 1), 'from Primary, Move to Secondary is offered too');
  ok((await sheet().getByRole('button', { name: 'Move to Aging', exact: true }).count()) === 1, 'beside Move to Aging');
  const keep = p.getByRole('button', { name: /^Keep it in / }); await keep.waitFor({ timeout: 5000 }); await keep.click();

  let entries = await mine('events');
  const first = entries.find((e) => e.type === 'stabilize');
  ok(first && first.stabilizeStep === 1 && first.method === 'Chemical' && first.laterHours === 24, 'saved as step 1 of 2');
  ok(first.later?.length === 1 && first.later[0].name === 'Potassium sorbate' && first.later[0].quantity === '0.75' && first.later[0].unit === 'tsp', 'with the second step planned: 0.75 tsp potassium sorbate');
  const campden = entries.find((e) => e.type === 'ingredient' && e.partOf === first.id);
  ok(campden && campden.ingredient === 'Campden tablets' && campden.quantity === '2' && campden.note === 'Stabilizing', 'the Campden tablets are an ingredient entry of it: 2, as typed');
  let batch = (await all('batches')).find((x) => x.id === batchId);
  ok(batch.ingredients.some((l) => l.id === campden.ingredientLineId && l.name === 'Campden tablets' && l.quantity === '2'), 'and on the batch\'s ingredients, so they come from stock and count in costs');
  let rem = (await mine('reminders')).find((r) => r.id === first.followUpId);
  const hoursLater = rem ? (Date.parse(rem.dueAt) - Date.parse(first.date)) / 3_600_000 : -1;
  ok(rem && rem.kind === 'stabilize' && rem.text === 'Add the potassium sorbate' && !rem.doneAt && hoursLater === 24, 'a reminder: "Add the potassium sorbate", 24 hours later, still open');
  ok(await until(async () => (await p.locator('.timeline').textContent()).includes('Chemical · step 1 of 2')), 'the timeline says Chemical · step 1 of 2');
  ok(!(await p.getByText(/Backsweeten or bottle in 2 days/).count()), 'no "Backsweeten or bottle" yet: the sorbate isn\'t in');

  // 3. The second step: offered next, with the planned amount, which can still change
  await addEntry('Stabilized');
  ok(await until(async () => (await sheet().getByRole('group', { name: 'Steps' }).getByRole('button', { name: 'Second step' }).getAttribute('aria-pressed').catch(() => null)) === 'true'), 'Stabilized again: the second step');
  ok(/The second step, after the campden tablets on/.test(await sheet().textContent()), 'saying what it follows');
  ok(await until(async () => (await sheet().locator('.addition').count()) === 1 && (await qty(0).inputValue()) === '0.75'), 'with the 0.75 tsp of sorbate planned');
  await qty(0).fill('0.7');
  await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
  ok((await p.getByRole('button', { name: /^Keep it in / }).count()) === 0, 'no second "Move to Aging?": it was asked at the first step');
  entries = await mine('events');
  const second = entries.find((e) => e.type === 'stabilize' && e.stabilizeStep === 2);
  ok(second && second.firstStepId === first.id, 'saved as step 2, of the first');
  const sorbate = entries.find((e) => e.type === 'ingredient' && e.partOf === second.id);
  ok(sorbate && sorbate.ingredient === 'Potassium sorbate' && sorbate.quantity === '0.7' && sorbate.note === 'Stabilizing, second step', 'the sorbate, 0.7 tsp as changed, is its ingredient entry');
  rem = (await mine('reminders')).find((r) => r.id === first.followUpId);
  ok(rem && rem.doneAt, 'and its reminder is done, though it was due tomorrow');
  ok(await until(async () => (await p.locator('.timeline').textContent()).includes('Chemical · step 2 of 2')), 'the timeline says step 2 of 2');

  // 4. After that, a new one starts all at once again
  await addEntry('Stabilized');
  ok(await until(async () => (await sheet().getByRole('group', { name: 'Steps' }).getByRole('button', { name: 'All at once' }).getAttribute('aria-pressed').catch(() => null)) === 'true') && (await sheet().getByRole('button', { name: 'Second step' }).count()) === 0, 'with both steps done, a new one is all at once');
  await sheet().getByLabel('Method').selectOption('Pasteurization');
  ok(await until(async () => (await sheet().locator('.addition').count()) === 0), 'pasteurizing has no stabilizers');
  await p.keyboard.press('Escape'); await sheet().waitFor({ state: 'detached' });

  // 5. Backsweetening with honey: an ingredient, and the gravity it should come to
  await addEntry('Sugar added');
  await sheet().getByLabel(/^This will ferment/).uncheck();
  const honey = addition(0);
  await honey.locator('input[role=combobox]').fill('Clover honey');
  await honey.getByLabel('Quantity').fill('8'); await honey.getByLabel('Unit').selectOption('oz');
  ok(await until(async () => /About 1\.\d{3} from 8 oz in 1 gal\./.test(await sheet().textContent())), 'it estimates the gravity after: "About 1.0… from 8 oz in 1 gal"');
  await sheet().screenshot({ path: `${out}/backsweeten-honey.png` });
  await sheet().getByLabel(/^Gravity after adding/).fill('1.012');
  await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
  entries = await mine('events');
  const sweet = entries.find((e) => e.type === 'backsweeten');
  const honeyEntry = entries.find((e) => e.type === 'ingredient' && e.partOf === sweet?.id);
  ok(sweet && sweet.value === 1.012 && honeyEntry && honeyEntry.ingredient === 'Clover honey' && honeyEntry.quantity === '8' && honeyEntry.unit === 'oz' && honeyEntry.note === 'Backsweetening', 'Backsweetened 1.012, with 8 oz clover honey as its ingredient entry');
  batch = (await all('batches')).find((x) => x.id === batchId);
  ok(batch.ingredients.some((l) => l.id === honeyEntry.ingredientLineId), 'on the batch\'s ingredients too');

  // 5b. Removing it can take its honey too: off the timeline and the batch's ingredients
  await p.locator('.timeline-entry', { hasText: 'Backsweetened' }).first().click();
  await sheet().getByRole('button', { name: 'Remove entry' }).click();
  const alsoHoney = sheet().getByLabel(/^Also remove its Clover honey/);
  ok((await alsoHoney.count()) === 1 && (await alsoHoney.isChecked()), 'removing it offers its Clover honey too, ticked');
  await sheet().getByRole('button', { name: 'Remove', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  entries = await mine('events');
  batch = (await all('batches')).find((x) => x.id === batchId);
  ok(!entries.some((e) => e.id === sweet.id || e.id === honeyEntry.id) && !batch.ingredients.some((l) => l.id === honeyEntry.ingredientLineId), 'both gone, and the honey is off the batch\'s ingredients');

  // 6. Without an ingredient, a sugar entry is as before
  await addEntry('Sugar added');
  await sheet().getByLabel(/^Gravity after adding/).fill('1.020');
  await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
  const before = entries.length; entries = await mine('events');
  ok(entries.length === before + 1, 'no ingredient: just the entry');

  // 7. Stabilized from Primary, then on to Secondary (with its final reading)
  await p.goto(BASE + '/'); await p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' }).first().click(); await p.waitForSelector('.hero');
  const obId = p.url().match(/#\/batches\/([^/?]+)/)[1];
  await addEntry('Stabilized');
  await sheet().getByRole('button', { name: 'Save entry' }).click();
  const toSecondary = p.getByRole('button', { name: 'Move to Secondary', exact: true }); await toSecondary.waitFor({ timeout: 5000 });
  const fg = p.getByLabel(/^Final gravity/); if (await fg.count()) await fg.fill('0.998');
  await toSecondary.click();
  ok(await until(async () => (await all('batches')).find((x) => x.id === obId)?.status === 'secondary'), 'Move to Secondary moves it');
  ok(await until(async () => (await p.locator('.sheet').count()) === 0 || !/Done fermenting/.test(await sheet().textContent())), 'and the question is gone');

  // 8. Stabilizers you didn't have are saved to your ingredients once, as additives
  const lib = (await all('ingredients')).filter((i) => !i.deletedAt);
  const named = (n) => lib.filter((i) => i.name === n);
  ok(named('Campden tablets').length === 1 && named('Campden tablets')[0].category === 'additive' && named('Campden tablets')[0].defaultUnit === '', 'Campden tablets saved to your ingredients, once, as an additive');
  ok(named('Potassium sorbate').length === 1 && named('Potassium sorbate')[0].defaultUnit === 'tsp', 'and Potassium sorbate');
  const sorbateEntries = (await all('events')).filter((e) => e.type === 'ingredient' && e.ingredient === 'Potassium sorbate' && !e.deletedAt);
  ok(sorbateEntries.length > 0 && sorbateEntries.every((e) => e.ingredientId === named('Potassium sorbate')[0].id), 'its entries are linked to it');

  const notNow = p.getByRole('button', { name: 'Not now' }); if (await notNow.count()) await notNow.click();
  await p.waitForTimeout(300);

  // 9. The sugar list: this batch's honey, then what's in stock
  await addEntry('Sugar added');
  await sheet().getByLabel(/^This will ferment/).uncheck();
  await addition(0).locator('input[role=combobox]').click();
  const groups = async () => (await addition(0).locator('.picker-group').allTextContents()).map((t) => t.trim());
  ok((await groups()).join('|') === 'In this batch|In stock', 'sugars: In this batch, then In stock');
  ok(/^Orange blossom honey/.test((await options(0))[0]) && (await options(0)).some((t) => /^Clover honey.*on hand$/.test(t)), 'the batch\'s own honey first, then Clover honey with how much is on hand: ' + (await options(0)).join(', '));
  await addition(0).getByRole('button', { name: /^Orange blossom honey/ }).click();
  ok((await addition(0).locator('input[role=combobox]').inputValue()) === 'Orange blossom honey', 'picked');
  await sheet().getByRole('button', { name: /^Close/ }).first().click(); await sheet().waitFor({ state: 'detached' }).catch(() => {});

  // 10. Simple mode, without stock: no amounts on hand, and sugars used recently instead
  await p.goto(BASE + '/#/settings'); await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Simple' }).click();
  ok(await until(async () => (await all('settings')).some((x) => x.mode === 'simple')), 'Mode: Simple');
  await p.goto(BASE + '/'); await p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' }).first().click(); await p.waitForSelector('.hero');
  await addEntry('Sugar added');
  const ferments = sheet().getByLabel(/^This will ferment/); if (await ferments.count()) await ferments.uncheck();
  await addition(0).locator('input[role=combobox]').click();
  ok(await until(async () => (await groups()).join('|') === 'In this batch|Used recently'), 'Simple: In this batch, then Used recently');
  ok(!(await options(0)).some((t) => /on hand|in stock/.test(t)), 'with no amounts on hand: ' + (await options(0)).join(', '));
  ok((await addition(0).locator('.picker-group', { hasText: 'Used recently' }).count()) === 1 && (await options(0)).length >= 2, 'used recently lists your other sugars, by the batch they went in');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
