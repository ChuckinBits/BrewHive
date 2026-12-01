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
// Calculators: ABV, hydrometer temperature correction and refractometer, from More (empty) and from a
// batch (its gravity filled in, and a corrected reading added to its timeline).
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const abvCalc = p.locator('section[aria-labelledby="calc-abv"]');
  const stat = (section, label) => p.locator(`section[aria-labelledby="calc-${section}"] .stat`).filter({ hasText: label }).locator('.stat-value');
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // From More: empty
    await p.goto(BASE + '/#/more'); await p.getByRole('link', { name: /Calculators/ }).click();
    await p.waitForSelector('.calc');
    ok((await abvCalc.getByLabel('Original gravity').inputValue()) === '', 'from More, the ABV calculator starts empty');
    await abvCalc.getByLabel('Original gravity').fill('1.100'); await abvCalc.getByLabel('Final or current gravity').fill('1.010');
    ok(await until(async () => (await text(stat('abv', 'ABV'))) === '11.8%'), 'ABV: 1.100 to 1.010 is 11.8%');
    ok((await text(stat('abv', 'Attenuation'))) === '90%', 'attenuation 90%');
    await abvCalc.getByLabel('Final or current gravity').fill('1010');
    ok(await until(async () => (await text(stat('abv', 'ABV'))) === '11.8%'), 'a gravity typed as 1010 works too');

    await p.getByLabel('Reading', { exact: true }).fill('1.050'); await p.getByLabel(/Sample temperature/).fill('80');
    ok(await until(async () => (await text(stat('hydrometer', 'Corrected'))) === '1.052'), 'hydrometer: 1.050 at 80 °F reads 1.052 at 60 °F');
    await p.getByRole('button', { name: '68 °F' }).click();
    ok(await until(async () => (await text(stat('hydrometer', 'Corrected'))) === '1.052'), 'calibrated at 68 °F: 1.052 (1.0516)');
    ok((await p.getByRole('button', { name: /as a gravity reading/ }).count()) === 0, 'from More, nothing to add to');

    await p.getByLabel('Reading (°Brix)').fill('20');
    ok(await until(async () => (await text(stat('refractometer', 'Gravity'))) === '1.083'), 'refractometer: 20 °Brix is 1.083');
    await p.getByRole('checkbox', { name: 'Fermentation has started' }).check();
    await p.getByLabel('Brix at the start').fill('20'); await p.getByLabel('Reading (°Brix)').fill('8');
    ok(await until(async () => (await text(stat('refractometer', 'Gravity'))) === '1.007'), 'after fermentation starts: 20 then 8 °Brix is 1.007');
    ok((await text(stat('refractometer', 'ABV'))) === '9.9%', 'with the ABV: 9.9%');

    // Honey and sugar, from More
    const honey = p.locator('section[aria-labelledby="calc-honey"]');
    await honey.getByLabel('Honey or sugar').selectOption({ label: 'Honey' });
    await honey.getByRole('button', { name: 'New must' }).click();
    await honey.getByLabel('Volume (gal)').fill('1'); await honey.getByLabel('Target gravity').fill('1.105');
    ok(await until(async () => (await text(stat('honey', 'Honey'))) === '3 lb'), 'new must: 1 gal at 1.105 takes 3 lb of honey');
    ok((await text(stat('honey', 'Water'))) === '0.75 gal' && (await text(stat('honey', 'Potential ABV'))) === '13.8%', 'with about 0.75 gal of water, 13.8% potential');
    ok((await honey.getByRole('button', { name: /to the ingredients/ }).count()) === 0, 'from More, no batch to add it to');
    await honey.getByRole('button', { name: 'Adjust' }).click();
    await honey.getByLabel('Volume now (gal)').fill('1'); await honey.getByLabel('Gravity now').fill('1.080'); await honey.getByLabel('Target gravity').fill('1.100');
    ok(await until(async () => (await text(stat('honey', 'Honey to add'))) === '0.75 lb' && (await text(stat('honey', 'Volume after'))) === '1.06 gal'), 'adjust: 1.080 to 1.100 takes 0.75 lb more, 1.06 gal after');
    await honey.getByLabel('Gravity now').fill('1.120');
    ok(await until(async () => (await text(stat('honey', 'Water to add'))) === '0.2 gal' && (await text(stat('honey', 'Volume after'))) === '1.2 gal'), 'lowering 1.120 to 1.100: 0.2 gal of water');
    await honey.getByRole('button', { name: 'From an amount' }).click();
    await honey.getByLabel('Amount (lb)').fill('3');
    ok(await until(async () => (await text(stat('honey', 'Gravity'))) === '1.105'), 'from an amount: 3 lb in 1 gal is 1.105');
    await honey.getByLabel('Honey or sugar').selectOption({ label: 'Cane sugar' });
    ok(await until(async () => (await text(stat('honey', 'Gravity'))) === '1.138'), 'cane sugar goes further: 1.138');

    // From a batch: its gravity filled in, and a reading added to it
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Winter Spice/ }).click(); await p.waitForSelector('.hero');
    const batchUrl = p.url();
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('.calc');
    ok(/For Winter Spice/.test(await text(p.locator('main'))), 'from a batch, it says which');
    ok((await abvCalc.getByLabel('Original gravity').inputValue()) === '1.105' && (await abvCalc.getByLabel('Final or current gravity').inputValue()) === '1.002', "its OG and latest gravity are filled in");
    ok(await p.getByRole('checkbox', { name: 'Fermentation has started' }).isChecked() && (await p.getByLabel('Brix at the start').inputValue()) === '24.9', 'the refractometer knows it started, at 24.9 °Brix');
    await p.getByLabel('Reading', { exact: true }).fill('1.000'); await p.getByLabel(/Sample temperature/).fill('80');
    await p.locator('section[aria-labelledby="calc-hydrometer"]').getByRole('button', { name: 'Add 1.002 as a gravity reading' }).click();
    ok(await until(async () => (await p.getByText('Gravity reading 1.002 added to Winter Spice').count()) === 1), 'a corrected reading goes on the batch');
    await p.getByRole('link', { name: 'Back' }).click();
    ok(await until(async () => p.url() === batchUrl), 'Back returns to the batch');
    ok(await until(async () => /Corrected from 1\.000 at 80 °F/.test(await text(p.locator('main')))), 'and its timeline has the reading, with how it was corrected');
    // Honey to step feed it, added to its ingredients
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('.calc');
    const feed = p.locator('section[aria-labelledby="calc-honey"]');
    ok((await feed.getByRole('button', { name: 'Adjust', pressed: true }).count()) === 1 && (await feed.getByLabel('Gravity now').inputValue()) === '1.002', 'under way, it starts at Adjust, from its gravity now');
    ok((await feed.getByLabel('Volume now (gal)').inputValue()) === '1', "and the batch's volume");
    ok(/honey/i.test(await feed.getByLabel('Honey or sugar').locator('option:checked').textContent()), "starting at the batch's own honey: " + (await feed.getByLabel('Honey or sugar').locator('option:checked').textContent()));
    await feed.getByLabel('Target gravity').fill('1.020');
    const add = feed.getByRole('button', { name: /to the ingredients/ });
    ok(await until(async () => (await add.count()) === 1), 'a button adds it to the ingredients: ' + (await text(add)));
    const label = await text(add);
    await add.click();
    ok(await until(async () => (await p.getByText(/added to Winter Spice's ingredients/).count()) === 1), 'added');
    await p.getByRole('link', { name: 'Back' }).click(); await p.waitForSelector('.hero');
    const amount = label.match(/Add ([\d.]+ lb)/)[1];
    ok(await until(async () => (await text(p.locator('main'))).includes(amount)), `the batch lists ${amount} more`);

    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
