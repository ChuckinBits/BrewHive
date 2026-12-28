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
// Wine and cider: the sample wine, Pressed and Malolactic entries, acid and SO2 on the pH entry, the
// sulfite and acid calculators, a Fermaid K and DAP schedule, and a daily reminder.
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const all = (store) => p.evaluate((s) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { r.result.close(); res(q.result.filter((x) => !x.deletedAt)); }; }; }), store);
  const sheet = () => p.getByRole('dialog').last();
  const grid = () => sheet().getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio');
  const addEntry = async (kind) => { await p.getByRole('button', { name: 'Add entry' }).click(); await grid().first().waitFor(); if (kind) await sheet().getByRole('radio', { name: kind, exact: true }).click(); };
  const save = async () => { await sheet().getByRole('button', { name: 'Save entry' }).click(); await p.waitForSelector('.sheet', { state: 'detached' }); };
  const timeline = async () => (await p.locator('.timeline').allTextContents()).join(' ').replace(/\s+/g, ' ');
  const batchId = async (name) => (await all('batches')).find((x) => x.name === name).id;
  const open = async (id) => { await p.goto(`${BASE}/#/batches/${id}`); await p.waitForSelector('.hero'); };
  const calc = async (id, which) => { await p.goto('about:blank'); await p.goto(`${BASE}/#/calculators?batch=${id}&show=${which}`); const c = p.locator(`section[aria-labelledby="calc-${which}"]`); await c.locator('.calc-body').waitFor(); return c; };
  const stat = (c, label) => text(c.locator('.stat').filter({ hasText: label }).locator('.stat-value'));
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click();
    await p.getByText('Sample data added').waitFor();

    // The sample wine
    const wine = await batchId('Backyard Merlot');
    await open(wine);
    const start = await timeline();
    ok(/Pressed off the skins/.test(start) && /Malolactic started/.test(start) && /pH 3\.55 · 6\.1 g\/L acid/.test(start), 'the sample wine is pressed, in malolactic, and its acid is on the timeline');
    ok(!/Nutrients due/.test(await text(p.locator('main, body').first())), 'its Fermaid K and DAP are all in');

    // Malolactic holds the sulfite, and then the sorbate
    let c = await calc(wine, 'sulfite');
    ok((await c.locator('input[name=ph]').inputValue()) === '3.55' && (await stat(c, 'Free SO₂ to reach')) === '28 ppm' && (await stat(c, 'K-meta')) === '0.9 g' && /still in malolactic/.test(await text(c)), 'a red at pH 3.55 needs 28 ppm, 0.9 g for 5 gal, but not during malolactic');
    ok((await c.getByRole('button', { name: /to the ingredients/ }).count()) === 0, 'so there is no button to add it');
    await c.getByRole('button', { name: 'Before the yeast' }).click();
    ok(await until(async () => (await stat(c, 'K-meta')) === '1.6 g' && (await stat(c, 'Or Campden')) === '4 tablets'), 'before the yeast: 50 ppm, 1.6 g or 4 tablets');
    await open(wine); await addEntry('Stabilized');
    ok(await until(async () => /still in malolactic/.test(await text(sheet()))), 'Stabilized says it is still in malolactic');
    await sheet().getByRole('radio', { name: 'Malolactic', exact: true }).click();
    await sheet().getByRole('button', { name: 'Finished' }).click();
    if (out) await p.screenshot({ path: out + '/winecider-malolactic.png' });
    await save();
    ok(await until(async () => /Malolactic finished/.test(await timeline())), 'malolactic finished is on the timeline');
    await addEntry('Stabilized');
    ok(await until(async () => /has been through malolactic/.test(await text(sheet()))), 'and Stabilized says to leave sorbate out');
    const picked = await until(async () => { const v = await sheet().locator('input[role=combobox]').evaluateAll((l) => l.map((i) => i.value)); return v.length && v; });
    ok(picked.length === 1 && /metabisulfite/i.test(picked[0]), 'with only the sulfite filled in: ' + picked);

    // The pH entry: any one of its three is enough, and it opens again as saved
    await sheet().getByRole('radio', { name: 'pH and acid', exact: true }).click();
    await sheet().getByRole('button', { name: 'Save entry' }).click();
    ok(await until(async () => /Enter a pH, an acid reading or free SO₂/.test(await text(sheet()))), 'an empty one asks for something');
    await sheet().locator('input[name=so2]').fill('12'); await save();
    ok(await until(async () => /Free SO₂ 12 ppm/.test(await timeline())), 'free SO₂ alone');
    await p.locator('.timeline').getByRole('button', { name: /Free SO₂/ }).first().click();
    ok((await sheet().locator('input[name=so2]').inputValue()) === '12' && (await sheet().locator('input[name=ta]').inputValue()) === '', 'it opens with what was saved');
    await sheet().locator('input[name=ta]').fill('6'); await sheet().getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.sheet', { state: 'detached' });
    ok(await until(async () => /Acid 6 g\/L · 12 ppm SO₂/.test(await timeline())), 'acid added to it');
    c = await calc(wine, 'sulfite');
    ok((await c.locator('input[name=free-so2]').inputValue()) === '12' && (await stat(c, 'K-meta')) === '0.5 g', 'the calculator starts from it: 0.5 g more');
    await c.getByRole('button', { name: /Add 0\.5 g K-meta/ }).click();
    ok(await until(async () => (await all('batches')).find((x) => x.id === wine).ingredients.some((l) => l.name === 'Potassium metabisulfite' && l.quantity === '0.5')), 'and adds it to the ingredients');

    // Acid
    c = await calc(wine, 'acid');
    ok((await c.locator('input[name=ta-now]').inputValue()) === '6' && (await stat(c, 'Tartaric acid')) === '9.5 g', '6 to 6.5 g/L in 5 gal: 9.5 g of tartaric');
    await c.getByRole('button', { name: 'Malic' }).click();
    ok(await until(async () => (await stat(c, 'Malic acid')) === '8.5 g'), 'or 8.5 g of malic');
    await c.locator('input[name=ta-now]').fill('8');
    ok(await until(async () => (await stat(c, 'Potassium bicarbonate')) === '19.0 g'), 'too sharp: 19 g of potassium bicarbonate');
    await c.getByRole('button', { name: /^Add 19(\.0)? g to the ingredients/ }).click();
    ok(await until(async () => (await all('batches')).find((x) => x.id === wine).ingredients.some((l) => l.name === 'Potassium bicarbonate' && Number(l.quantity) === 19)), 'which goes in the ingredients too');

    // A cider of your own: which entries it has, and a Fermaid K and DAP schedule
    await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form.form');
    await p.getByRole('textbox', { name: 'Name' }).fill('Check Cider');
    await p.locator('form.form select').filter({ has: p.locator('option[value=cider]') }).first().selectOption('cider');
    await p.getByLabel('Volume', { exact: false }).first().fill('5');
    await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
    const cider = await batchId('Check Cider');
    await addEntry();
    const names = await grid().evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')));
    ok(names.length === 13 && names.includes('Malolactic') && !names.includes('Pressed'), 'a cider has Malolactic but not Pressed');
    await p.keyboard.press('Escape');
    c = await calc(cider, 'nutrients');
    await c.getByLabel('Original gravity').fill('1.052');
    ok(await until(async () => (await stat(c, 'Fermaid K')) === '9.5 g' && (await stat(c, 'DAP')) === '5.9 g' && (await stat(c, 'YAN to add')) === '116 ppm'), 'a cider starts on Fermaid K and DAP: 9.5 g and 5.9 g');
    await c.locator('input[name=juice-yan]').fill('200');
    ok(await until(async () => /has enough of its own/.test(await text(c)) && (await c.getByRole('button', { name: /this schedule/ }).count()) === 0), 'a juice with enough of its own needs none');
    await c.locator('input[name=juice-yan]').fill('');
    await c.locator('input[name=with-go-ferm]').uncheck();
    await c.locator('input[type=datetime-local]').fill(await p.evaluate(() => { const d = new Date(Date.now() - 26 * 3600e3); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }));
    await c.getByRole('button', { name: /Add this schedule/ }).click();
    const up = p.locator('.reminders-card');
    ok(await until(async () => (await up.count()) && /Dose 1: 4\.7 g Fermaid K and 3 g DAP/.test(await text(up)) && !/2 doses due/.test(await text(up))), 'Coming up: one dose, both parts');
    ok((await p.locator('.staged-parts > li').count()) === 4 && !/TOSNA/.test(await text(p.locator('.staged-ingredients'))), 'two doses of each in the ingredients, not called TOSNA');
    if (out) await p.screenshot({ path: out + '/winecider-dose.png' });
    await up.getByRole('button', { name: 'Log it' }).click();
    ok(/Log Fermaid K and DAP/.test(await text(sheet())), 'Log it logs both');
    await sheet().getByRole('button', { name: 'Add to timeline' }).click();
    ok(await until(async () => (await all('events')).filter((e) => e.batchId === cider && e.type === 'ingredient' && ['Fermaid K', 'DAP'].includes(e.ingredient)).length === 2 && /Dose 2/.test(await text(up))), 'both are on the timeline, and dose 2 is next');
    // Changing it keeps what's logged, and removing it takes out only what isn't
    c = await calc(cider, 'nutrients');
    await c.getByRole('button', { name: 'Fermaid O', exact: true }).click(); await c.getByRole('button', { name: 'Update the nutrient schedule' }).click();
    ok(await until(async () => { const l = (await all('batches')).find((x) => x.id === cider).ingredients.map((x) => x.name); return l.filter((n) => n === 'Fermaid O').length === 4 && l.filter((n) => n === 'Fermaid K').length === 1 && l.filter((n) => n === 'DAP').length === 1; }), 'switched to Fermaid O: the dose already in stays, the other goes');

    // A daily reminder
    await open(cider);
    await p.locator('.reminders-card').getByRole('button', { name: 'Reminder', exact: true }).click();
    await sheet().getByRole('button', { name: 'Other' }).click();
    await sheet().getByPlaceholder('Order more Fermaid O').fill('Punch down the skins');
    await sheet().getByRole('button', { name: 'Daily' }).click();
    if (out) await p.screenshot({ path: out + '/winecider-daily.png' });
    await sheet().locator('button[type=submit]').click(); await p.waitForSelector('.sheet', { state: 'detached' });
    const before = (await all('reminders')).find((r) => r.text === 'Punch down the skins');
    ok(before.repeat === 'daily', 'a daily reminder is saved');
    await p.locator('.due-item', { hasText: 'Punch down the skins' }).getByRole('button', { name: 'Done' }).click();
    ok(await until(async () => { const r = (await all('reminders')).find((x) => x.id === before.id); return !r.doneAt && r.dueAt > before.dueAt && r.dueAt.slice(11) === before.dueAt.slice(11); }), 'Done brings it back the next day at the same time');
    ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
