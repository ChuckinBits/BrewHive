// An addition on the timeline and the ingredient on the batch's list are one thing: an ingredient entry
// changed to Sugar added keeps its line, and one still waiting (Add) can be matched to an entry.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Waits for a condition that reads the page or the database: both can lag a moment behind a save.
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const head = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'fixtures', 'meadcorner-journal.csv'), 'utf8').split('\n')[0].replace('\ufeff', '').trim();
const row = (day, type, more = {}) => head.split(',').map((k) => ({ local_time: `${day} 10:00:00`, utc_time: `${day}T17:00:00.000Z`, type, ...more })[k] ?? '').join(',');
const honey = (day, amount, unit) => row(day, 'addition', { ingredient: 'Clover honey', amount, amount_unit: unit });
const journal = (...later) => [head, honey('2025-10-01', '3', 'lb'), row('2025-10-01', 'gravity', { gravity: '1.100' }), row('2025-10-25', 'gravity', { gravity: '1.000', final_reading: 'true' }), ...later].join('\n') + '\n';

(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const errors = [];
  const start = async (csv) => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE + '/#/batches/new');
    await p.getByRole('link', { name: 'Import from MeadCorner' }).click();
    await p.locator('input[name=import-file]').setInputFiles({ name: 'Clover.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await p.waitForSelector('.import-form');
    await p.getByRole('button', { name: /^Import/ }).last().click();
    await p.waitForSelector('.hero');
    return p;
  };
  // The batch's lines ("8 oz aging") and its live entries, from the database.
  const read = (p) => p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const all = (s) => new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); });
    const batch = (await all('batches'))[0];
    const events = (await all('events')).filter((e) => !e.deletedAt);
    db.close();
    return { batch, events, lines: batch.ingredients.map((l) => `${l.quantity} ${l.unit} ${l.stage}`).sort().join(', ') };
  });
  const write = (p, records) => p.evaluate(async ({ batch, events }) => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const t = db.transaction(['batches', 'events'], 'readwrite');
    if (batch) t.objectStore('batches').put(batch);
    for (const e of events || []) t.objectStore('events').put(e);
    await new Promise((r) => { t.oncomplete = r; });
    db.close();
  }, records);
  const reload = async (p) => { await p.reload(); await p.waitForSelector('.hero'); };
  const lines = (p, want) => until(async () => (await read(p)).lines === want);
  const editHoney = async (p, amount) => { await p.locator('.timeline-entry', { hasText: `Clover honey ${amount}` }).first().click(); await p.getByRole('dialog').waitFor(); };
  const pick = (p, name) => p.getByRole('dialog').getByRole('radio', { name, exact: true }).click();
  const save = async (p, name) => { await p.getByRole('dialog').getByRole('button', { name }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' }); };
  const what = (p) => p.getByRole('dialog').getByRole('combobox', { name: 'What you added (optional)' });
  const addButtons = (p) => p.getByRole('button', { name: /^Log Clover honey as added/ });

  // An ingredient entry changed to Sugar added.
  let p = await start(journal(honey('2025-11-10', '8', 'oz')));
  ok(await lines(p, '3 lb primary, 8 oz aging'), 'imported: 3 lb in Primary, 8 oz in Aging');
  await editHoney(p, '8 oz');
  await pick(p, 'Sugar added');
  const d = p.getByRole('dialog');
  ok((await what(p).inputValue()) === 'Clover honey' && (await d.getByLabel('Quantity').inputValue()) === '8' && (await d.getByLabel('Unit').inputValue()) === 'oz', 'Sugar added brings over Clover honey, 8, oz');
  const ferments = d.locator('input[name=fermenting-sugar]');
  if (await ferments.isChecked()) await ferments.uncheck();
  await d.getByLabel(/^Gravity after adding/).fill('1.015');
  await save(p, 'Save changes');
  ok(await until(async () => (await read(p)).events.some((e) => e.type === 'backsweeten' && e.value === 1.015 && !e.ingredientLineId)), 'saved as a backsweetening');
  ok(await lines(p, '3 lb primary, 8 oz aging'), 'the honey is still listed once');
  const part = (await read(p)).events.find((e) => e.partOf);
  ok(part && part.quantity === '8' && part.notFromStock === true, 'its entry is part of the backsweetening, and stays out of stock');
  ok((await addButtons(p).count()) === 0, 'nothing is left to add');
  await p.getByRole('button', { name: /^Edit Backsweetened/ }).click(); await what(p).waitFor();
  await d.getByLabel('Quantity').fill('10');
  await save(p, 'Save changes');
  ok(await lines(p, '10 oz aging, 3 lb primary'), 'changed to 10 oz: its line follows');

  // What the bug left: the honey retyped, on a second line, and the first one waiting. Add finds it.
  const was = await read(p);
  const orig = was.batch.ingredients.find((l) => l.stage === 'aging');
  await write(p, {
    batch: { ...was.batch, ingredients: [...was.batch.ingredients, { ...orig, id: 'repeat', stage: 'primary' }] },
    events: was.events.flatMap((e) => (e.partOf ? [{ ...e, ingredientLineId: 'repeat', notFromStock: undefined }] : e.type === 'backsweeten' ? [{ ...e, ingredientLineId: orig.id, notFromStock: true }] : [])),
  });
  await reload(p);
  ok(await until(async () => (await addButtons(p).count()) === 1), 'a repeat from before: the original shows Add');
  await addButtons(p).click();
  const already = p.getByRole('region', { name: 'Already on the timeline?' });
  ok(await until(async () => /10 oz, Nov 10/.test(await already.innerText().catch(() => ''))), 'Add asks if it is already on the timeline, with the entry');
  ok(/The extra 10 oz line in Primary comes off the list/.test(await already.innerText()), 'and says the extra line comes off');
  await p.waitForTimeout(500);
  await p.screenshot({ path: out + '/matchaddition-add.png' });
  await already.getByRole('button', { name: 'Use this one' }).click();
  ok(await lines(p, '10 oz aging, 3 lb primary'), 'Use this one: listed once again, in its own stage');
  ok(await until(async () => (await read(p)).events.some((e) => e.partOf && e.ingredientLineId === orig.id && e.notFromStock === true)), 'ticked off by that entry, out of stock again');
  ok(await until(async () => (await addButtons(p).count()) === 0), 'and the Add button is gone');

  // An entry that isn't on the list, with its ingredient waiting: editing it offers that one.
  const now = await read(p);
  await write(p, { events: now.events.filter((e) => e.partOf).map((e) => ({ ...e, partOf: undefined, ingredientLineId: undefined })) });
  await reload(p);
  await editHoney(p, '10 oz');
  const listing = d.locator('select[name=listing]');
  ok(await until(async () => (await listing.count()) === 1 && (await listing.inputValue()) === orig.id), 'an unmatched entry: the waiting 10 oz is picked');
  await listing.selectOption('off');
  ok((await d.getByRole('combobox', { name: 'Stage' }).count()) === 0, 'left off the list: no stage to pick');
  await listing.selectOption(orig.id);
  await p.waitForTimeout(500);
  await listing.scrollIntoViewIfNeeded(); await p.screenshot({ path: out + '/matchaddition-entry.png' });
  await save(p, 'Save changes');
  ok(await until(async () => (await read(p)).events.some((e) => e.type === 'ingredient' && e.quantity === '10' && e.ingredientLineId === orig.id)), 'saved: matched to it');
  ok(await lines(p, '10 oz aging, 3 lb primary'), 'with nothing listed twice');

  // A new entry: the same amount waiting is ticked off; another amount is a new addition unless picked.
  const again = await read(p);
  await write(p, { events: again.events.filter((e) => e.ingredientLineId === orig.id).map((e) => ({ ...e, deletedAt: new Date().toISOString() })) });
  await reload(p);
  await p.getByRole('button', { name: 'Add entry' }).click(); await d.waitFor(); await pick(p, 'Ingredient');
  await d.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Clover honey'); await d.getByRole('option', { name: /^Clover honey/ }).first().click();
  await d.getByLabel('Quantity').fill('2'); await d.getByLabel('Unit').first().selectOption('oz');
  ok(await until(async () => (await listing.count()) === 1 && (await listing.inputValue()) === 'new'), 'a new entry of 2 oz with 10 oz waiting: a new addition to start');
  await d.getByLabel('Quantity').fill('10');
  ok(await until(async () => (await listing.inputValue()) === orig.id), 'of 10 oz: the waiting one');
  await save(p, 'Save entry');
  ok(await until(async () => (await read(p)).events.some((e) => e.quantity === '10' && e.ingredientLineId === orig.id)), 'saved: it ticks that one off');
  ok(await lines(p, '10 oz aging, 3 lb primary'), 'and the list is as it was');

  // A new Sugar added entry with the honey that's waiting: ticked off, not listed again.
  const third = await read(p);
  await write(p, { events: third.events.filter((e) => e.ingredientLineId === orig.id).map((e) => ({ ...e, deletedAt: new Date().toISOString() })) });
  await reload(p);
  await p.getByRole('button', { name: 'Add entry' }).click(); await d.waitFor(); await pick(p, 'Sugar added');
  await what(p).fill('Clover honey'); await d.getByRole('option', { name: /^Clover honey/ }).first().click();
  await d.getByLabel('Quantity').fill('2'); await d.getByLabel('Unit').selectOption('oz');
  const sugarListing = d.locator('select[name=sugar-listing]');
  ok(await until(async () => (await sugarListing.count()) === 1 && (await sugarListing.inputValue()) === 'new'), 'new Sugar added, 2 oz with 10 oz waiting: a new addition to start');
  await d.getByLabel('Quantity').fill('10');
  ok(await until(async () => (await sugarListing.inputValue()) === orig.id), 'of 10 oz: the waiting one');
  await sugarListing.scrollIntoViewIfNeeded(); await p.waitForTimeout(500);
  await p.screenshot({ path: out + '/matchaddition-sugar.png' });
  await save(p, 'Save entry');
  ok(await until(async () => (await read(p)).events.some((e) => e.partOf && e.quantity === '10' && e.ingredientLineId === orig.id)), 'saved: the honey ticks that one off');
  ok(await lines(p, '10 oz aging, 3 lb primary'), 'and it is still listed once');

  // A new entry changed to Sugar added before it's saved.
  await p.getByRole('button', { name: 'Add entry' }).click(); await d.waitFor(); await pick(p, 'Ingredient');
  await d.getByRole('combobox', { name: 'Ingredient', exact: true }).fill('Cane sugar'); await d.getByRole('option', { name: /^Cane sugar/ }).first().click();
  await d.getByLabel('Quantity').fill('4'); await d.getByLabel('Unit').first().selectOption('oz');
  await pick(p, 'Sugar added');
  ok((await what(p).inputValue()) === 'Cane sugar' && (await d.getByLabel('Quantity').inputValue()) === '4', 'a new entry: the ingredient picked first comes along too');

  // Repeat additions an import lists as one total.
  p = await start(journal(honey('2025-11-05', '4', 'oz'), honey('2025-11-10', '8', 'oz')));
  ok(await lines(p, '12 oz aging, 3 lb primary'), 'imported: 4 oz and 8 oz are listed as 12 oz');
  await editHoney(p, '4 oz');
  await p.getByRole('dialog').getByLabel('Quantity').fill('5');
  await save(p, 'Save changes');
  ok(await lines(p, '13 oz aging, 3 lb primary'), 'one changed to 5 oz: the total is 13 oz');
  await editHoney(p, '8 oz'); await pick(p, 'Sugar added');
  await save(p, 'Save changes');
  ok(await until(async () => (await read(p)).events.some((e) => e.partOf)) && await lines(p, '13 oz aging, 3 lb primary'), 'the other changed to Sugar added: the total stays');
  await p.getByRole('button', { name: /^Edit (Step|Backsweetened)/ }).first().click(); await p.getByRole('dialog').waitFor();
  await p.getByRole('dialog').getByRole('button', { name: 'Remove entry' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  ok(await lines(p, '3 lb primary, 5 oz aging'), 'removed with its honey: the other 5 oz stays listed');

  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
  await b.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e.message); process.exit(1); });
