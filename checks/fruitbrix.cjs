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
// Sugar from fruit and juice (a new must, the OG estimate, fruit added later), yeast tolerance, and
// gravity readings typed in Brix.
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', ...(out ? { deviceScaleFactor: 2 } : {}) })).newPage();
  p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const all = (store) => p.evaluate((s) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { r.result.close(); res(q.result.filter((x) => !x.deletedAt)); }; }; }), store);
  const shot = async (name) => { if (out) await p.screenshot({ path: `${out}/${name}.png` }); };
  const sheet = () => p.getByRole('dialog').last();
  const batchId = async (name) => (await all('batches')).find((x) => x.name === name).id;
  const itemId = async (name) => (await all('ingredients')).find((x) => x.name === name).id;
  const go = async (path) => { await p.goto('about:blank'); await p.goto(`${BASE}/#${path}`); };
  const open = async (id) => { await go(`/batches/${id}`); await p.waitForSelector('.hero'); };
  const calc = async (query) => { const which = /show=(\w+)/.exec(query)[1]; await go(`/calculators?${query}`); const c = p.locator(`section[aria-labelledby="calc-${which}"]`); await c.locator('.calc-body').waitFor(); return c; };
  const stat = (c, label) => text(c.locator('.stat').filter({ hasText: label }).locator('.stat-value'));
  const add = async (kind) => { await p.getByRole('button', { name: 'Add entry' }).click(); await sheet().getByRole('radiogroup', { name: 'What happened?' }).waitFor(); if (kind) await sheet().getByRole('radio', { name: kind, exact: true }).click(); };
  const save = async () => { await sheet().getByRole('button', { name: 'Save entry' }).click(); await p.waitForSelector('.sheet', { state: 'detached' }); };
  const abvTile = () => text(p.locator('.stats .stat').filter({ hasText: /^.*ABV/ }).first().locator('.stat-value'));
  const sum = async () => (await sheet().locator('.fruit-sum').count()) ? text(sheet().locator('.fruit-sum')) : '';
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.getByText('Sample data added').waitFor();
    await until(async () => (await all('batches')).some((x) => x.name === 'Orchard Cyser'));

    // The library: a fruit's sugar and a yeast's tolerance, starting at the usual
    await go(`/ingredients/${await itemId('Raspberries')}`);
    ok(await until(async () => (await p.locator('input[name=sugar]').count()) && (await p.locator('input[name=sugar]').inputValue()) === '4.4'), 'raspberries start at 4.4% sugar');
    await p.locator('input[name=sugar]').fill('200'); await p.getByRole('button', { name: /^Save/ }).click();
    ok(await until(async () => (await p.getByText(/Enter the sugar as a percentage/).count()) === 1), 'sugar past 90% is refused');
    await p.locator('input[name=sugar]').fill('4.4'); await p.getByRole('button', { name: /^Save/ }).click(); await p.getByText('Ingredient saved').waitFor();
    ok((await all('ingredients')).find((x) => x.name === 'Raspberries').sugar === undefined, 'the usual figure is not kept as yours');
    await go(`/ingredients/${await itemId('Lalvin 71B')}`);
    ok(await until(async () => (await p.locator('input[name=tolerance]').count()) && (await p.locator('input[name=tolerance]').inputValue()) === '14'), '71B starts at 14%, from its notes');
    await p.locator('input[name=tolerance]').fill('14.5'); await p.getByRole('button', { name: /^Save/ }).click(); await p.getByText('Ingredient saved').waitFor();
    ok(await until(async () => (await all('ingredients')).find((x) => x.name === 'Lalvin 71B').tolerance === 14.5), 'and yours is kept');

    // A new must with fruit in it
    let c = await calc('show=honey');
    await c.getByLabel('Honey or sugar').selectOption({ label: 'Honey' });
    await c.getByLabel('Volume (gal)').fill('1'); await c.getByLabel('Target gravity').fill('1.105');
    ok(await until(async () => (await stat(c, 'Honey')) === '3 lb'), 'without fruit: 3 lb of honey');
    await c.getByRole('button', { name: 'Add fruit or juice' }).click();
    await c.getByLabel('Fruit or juice', { exact: true }).selectOption({ label: 'Apple juice' });
    await c.getByLabel('Amount of fruit').fill('0.5');
    ok(await until(async () => (await stat(c, 'Honey')) === '2.34 lb' && (await stat(c, 'Water')) === '0.31 gal'), 'half a gallon of apple juice: 2.34 lb of honey and 0.31 gal of water: ' + (await stat(c, 'Honey')) + ', ' + (await stat(c, 'Water')));
    ok(/11\.5 °Brix · adds about 23 points/.test(await text(c)), 'and the juice says what it brings');
    await shot('must');
    await c.getByRole('button', { name: 'Remove' }).click();
    ok(await until(async () => (await stat(c, 'Honey')) === '3 lb'), 'taken out again: 3 lb');

    // Fruit added later, in the calculator
    c = await calc('show=fruit');
    ok(await until(async () => /4\.4% sugar/.test(await text(c))), 'the fruit calculator starts at raspberries');
    await c.getByLabel('Amount', { exact: true }).fill('2'); await c.getByLabel('Volume now (gal)').fill('1'); await c.getByLabel('ABV now (%)').fill('10');
    ok(await until(async () => /ABV now10\.0%Thinned by its juice−1\.7%Alcohol from its sugar\+0\.4%ABV afterabout 8\.7%/.test(await text(c))), '2 lb of raspberries in a gallon at 10%: about 8.7%');
    await shot('fruit-calculator');
    await c.getByLabel('Its sugar will ferment').uncheck();
    ok(await until(async () => /Its sugar only sweetens\+0\.0%ABV afterabout 8\.3%/.test(await text(c))), 'stabilized: 8.3%, and only sweeter');

    // Logged on a batch in secondary: the same sum, and the batch's ABV follows
    const cyser = await batchId('Orchard Cyser');
    await open(cyser);
    const before = await abvTile();
    await add('Ingredient');
    await sheet().getByRole('combobox', { name: 'Ingredient' }).fill('Raspberries');
    await sheet().getByLabel('Quantity').fill('2'); await sheet().getByLabel('Unit').selectOption('lb');
    const sumText = await until(sum);
    ok(sumText.includes(`ABV now${before}`) && /BrewHive uses your reading instead/.test(sumText), 'logging raspberries shows what they do: ' + sumText);
    const after = /about ([\d.]+%)/.exec(sumText)[1];
    const thinned = async () => /juice−([\d.]+%)/.exec(await sum())[1];
    const thinnedBy = await thinned();
    await sheet().getByLabel('Its sugar will ferment').uncheck();
    ok(await until(async () => /only sweetens/.test(await sum())) && (await thinned()) === thinnedBy, 'its juice thins it the same whether or not the sugar ferments: ' + thinnedBy);
    await sheet().getByLabel('Its sugar will ferment').check();
    await sheet().locator('.fruit-sum').scrollIntoViewIfNeeded(); await shot('fruit-entry');
    await sheet().getByLabel('Its sugar will ferment').check();
    await save();
    ok(await until(async () => (await abvTile()) === after), `the batch goes from ${before} to ${after}`);
    // A reading that shows the gravity went up is used instead
    await add();
    await sheet().getByRole('textbox', { name: 'Specific gravity' }).fill('1.015'); await save();
    ok(await until(async () => parseFloat(await abvTile()) < parseFloat(after)), 'a higher reading after it replaces the estimate: ' + (await abvTile()));

    // A reading in Brix
    const trad = await batchId('Orange Blossom Traditional');
    await open(trad); await add();
    await sheet().getByRole('button', { name: 'Brix', exact: true }).click();
    await sheet().getByRole('textbox', { name: 'Reading (°Brix)' }).fill('20.5');
    ok(await until(async () => /= 1\.085\. Saved as a gravity, with the Brix beside it/.test(await text(sheet()))), '20.5 °Brix is 1.085');
    await sheet().getByLabel('I used a refractometer').check();
    await sheet().getByRole('textbox', { name: 'Reading (°Brix)' }).fill('17');
    ok(await until(async () => /= 1\.090, corrected for the alcohol using your OG of 1\.105/.test(await text(sheet()))), 'and 17 from a refractometer is corrected to 1.090');
    await shot('brix'); await save();
    ok(await until(async () => /1\.090 · 17 °Brix/.test(await text(p.locator('.timeline')))), 'the timeline shows both');
    const saved = (await all('events')).find((e) => e.brix === 17);
    ok(saved.value === 1.09 && saved.refractometer === true, 'saved as a gravity');
    await p.locator('.timeline').getByText('1.090 · 17 °Brix').click();
    ok(await until(async () => (await sheet().getByRole('textbox', { name: 'Reading (°Brix)' }).inputValue()) === '17' && (await sheet().getByLabel('I used a refractometer').isChecked())), 'and it opens again as typed');
    await sheet().getByRole('button', { name: 'SG', exact: true }).click();
    ok((await sheet().getByRole('textbox', { name: 'Specific gravity' }).inputValue()) === '1.090', 'switching to SG carries it over');
    await p.keyboard.press('Escape');

    // Yeast tolerance on a batch, and on its form
    await open(trad);
    ok(await until(async () => /Yeast\s*Lalvin D47\s*Up to about 14%\s*Likely finish/.test(await text(p.locator('main')))), 'Details say the yeast and how it should finish');
    await shot('details');
    await go(`/batches/${trad}/edit`); await p.getByLabel('Original gravity').waitFor();
    await p.getByLabel('Original gravity').fill('1.140');
    ok(await until(async () => /Lalvin D47 usually stops around 14%, so expect it to finish near 1\.033, sweet/i.test(await text(p.locator('main')))), 'a must too strong for its yeast says where it stops');
    ok(/Potential 14\.0% \(Lalvin D47's limit\)/.test(await text(p.locator('main'))), 'and the potential stops there too');
    await p.getByRole('button', { name: 'Target ABV' }).click(); await p.getByRole('textbox', { name: 'Target' }).fill('16');
    ok(await until(async () => /pick a stronger yeast, like .*\(16%\)/.test(await text(p.locator('main')))), 'a target past the yeast names stronger ones');
    await shot('target');
    await p.getByLabel('Original gravity').fill('');
    const use = p.getByRole('button', { name: /^Use 1\./ });
    ok(await until(async () => (await use.count()) === 1), 'with no OG, one is worked out from the ingredients: ' + (await text(p.locator('.og-note').first())));
    await shot('og');
    const og = (await text(use)).replace('Use ', '');
    await use.click();
    ok((await p.getByLabel('Original gravity').inputValue()) === og && (await use.count()) === 0, 'and Use fills it in');

    // The OG in Brix: on the form, and on its timeline entry
    const ogField = () => p.getByRole('textbox', { name: /^Original gravity/ });
    await p.getByRole('button', { name: 'Brix', exact: true }).click();
    ok((await ogField().inputValue()) === '24.9', 'the OG in Brix: 1.105 is 24.9');
    await ogField().fill('60'); await p.getByRole('button', { name: /^Save/ }).click();
    ok(await until(async () => /between 0 and 45 °Brix/.test(await text(p.locator('main')))), '60 °Brix is refused');
    await ogField().fill('26');
    ok(await until(async () => /= 1\.110\. Saved as a gravity/.test(await text(p.locator('main')))), '26 °Brix is 1.110');
    await ogField().evaluate((el) => { document.activeElement.blur(); el.scrollIntoView({ block: 'center' }); }); await shot('og-brix');
    await p.getByRole('button', { name: /^Save/ }).click(); await p.waitForSelector('.hero');
    ok(await until(async () => /1\.110 · 26 °Brix/.test(await text(p.locator('.timeline')))), 'the OG on the timeline shows both');
    const ogSaved = (await all('events')).find((e) => e.og && e.batchId === trad);
    ok(ogSaved.value === 1.11 && ogSaved.brix === 26 && (await all('batches')).find((x) => x.id === trad).og === 1.11, 'and the batch has it as a gravity');
    await go(`/batches/${trad}/edit`); await ogField().waitFor();
    ok((await ogField().inputValue()) === '26', 'its form opens in Brix again');
    await open(trad);
    await p.getByRole('button', { name: /^Edit Original gravity/ }).click();
    ok((await sheet().getByRole('textbox', { name: 'Original gravity (°Brix)' }).inputValue()) === '26' && (await sheet().getByLabel('I used a refractometer').count()) === 0, 'so does its entry, with no alcohol to correct for');
    await p.waitForTimeout(500); await shot('og-entry');
    await sheet().getByRole('textbox', { name: /^Original gravity/ }).fill('25'); await sheet().getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.sheet', { state: 'detached' });
    ok(await until(async () => { const e = (await all('events')).find((x) => x.og && x.batchId === trad); const b = (await all('batches')).find((x) => x.id === trad); return e.brix === 25 && e.value === b.og && b.og.toFixed(3) === '1.106'; }), 'changed there, the batch\'s OG follows');
    await p.getByRole('button', { name: /^Edit Original gravity/ }).click();
    await sheet().getByRole('button', { name: 'SG', exact: true }).click(); await sheet().getByRole('textbox', { name: 'Original gravity' }).fill('1.108');
    await sheet().getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.sheet', { state: 'detached' });
    ok(await until(async () => { const e = (await all('events')).find((x) => x.og && x.batchId === trad); return e.value === 1.108 && e.brix === undefined; }), 'typed as a gravity again, the Brix goes');

    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
