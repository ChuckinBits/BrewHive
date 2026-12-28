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
  // Calculators are tiles: open them all.
  const openAll = async () => { const closed = p.locator('.calc-toggle[aria-expanded="false"]'); while (await closed.count()) await closed.first().click(); };
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // From More: empty
    await p.goto(BASE + '/#/more'); await p.getByRole('link', { name: /Calculators/ }).click();
    await p.waitForSelector('.calc'); await openAll();
    // Before opening them: tiles, each with its title and what it does
    await p.goto(BASE + '/#/more'); await p.getByRole('link', { name: /Calculators/ }).click(); await p.waitForSelector('.calc');
    ok((await p.locator('.calc-toggle').count()) === 11 && (await p.locator('.calc-toggle[aria-expanded="true"]').count()) === 0, 'eleven calculators, all closed');
    await openAll(); ok((await p.locator('section[aria-labelledby="calc-honey"] select').first().locator('option').allTextContents()).join(', ') === 'Honey, Cane or table sugar, Corn sugar (dextrose), Maple syrup', 'from More, one honey and the other kinds of sugar');
    ok((await p.locator('.calc-group').allTextContents()).join(', ') === 'Planning a must, Reading your gravity, Along the way, Finishing and bottling', 'under four headings');
    ok((await p.locator('.calc-name > span:first-child').allTextContents()).join(', ') === 'ABV, Honey, sugar and fruit, Nutrients, Hydrometer temperature, Refractometer, Adding fruit or juice, Acid (TA), Sulfite (SO₂), Backsweetening, Fortification, Priming sugar', 'in the order a batch goes');
    await p.reload(); await p.waitForSelector('.calc');
    ok(/Priming sugar\s*Sugar to carbonate in the bottle/.test(await text(p.locator('.calc-toggle').filter({ hasText: 'Priming sugar' }))), 'each says what it does, like Priming sugar');
    await p.getByRole('button', { name: /^ABV/ }).click();
    ok(await abvCalc.getByLabel('Original gravity').isVisible(), 'tapping a title opens it');
    await abvCalc.getByLabel('Original gravity').fill('1.050');
    await p.getByRole('button', { name: /^ABV/ }).click();
    ok(!(await abvCalc.getByLabel('Original gravity').isVisible()), 'tapping it again closes it');
    await p.getByRole('button', { name: /^ABV/ }).click();
    ok((await abvCalc.getByLabel('Original gravity').inputValue()) === '1.050', 'and what was typed is still there');
    await p.goto(BASE + '/#/more'); await p.getByRole('link', { name: /Calculators/ }).click(); await p.waitForSelector('.calc'); await openAll();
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
    await honey.getByLabel('Honey or sugar').selectOption({ label: 'Cane or table sugar' });
    ok(await until(async () => (await text(stat('honey', 'Gravity'))) === '1.138'), 'cane sugar goes further: 1.138');

    // Backsweetening, from More
    const sweet = p.locator('section[aria-labelledby="calc-backsweeten"]');
    await sweet.getByLabel('Honey or sugar').selectOption({ label: 'Honey' });
    await sweet.getByLabel('Volume (gal)').fill('5'); await sweet.getByLabel('Gravity now').fill('0.998');
    await sweet.getByRole('button', { name: 'Sweet', exact: true }).click();
    ok((await sweet.getByLabel('Target gravity').inputValue()) === '1.020', 'Sweet aims for 1.020');
    ok(await until(async () => (await text(stat('backsweeten', 'Honey to add'))) === '3.3 lb' && (await text(stat('backsweeten', "It'll be"))) === 'Sweet'), 'backsweetening 5 gal from 0.998 to 1.020: 3.3 lb of honey');
    await sweet.getByRole('button', { name: 'Semi-sweet' }).click();
    await sweet.getByLabel('Volume (gal)').fill('1');
    ok(await until(async () => (await text(stat('backsweeten', 'Honey to add'))) === '5.6 oz'), 'under a pound, in ounces: 5.6 oz for 1 gal to 1.010');
    ok(/Stabilize first/.test(await text(sweet)), 'it says to stabilize first');

    // Priming sugar, from More
    const prime = p.locator('section[aria-labelledby="calc-priming"]');
    await prime.getByLabel('Volume (gal)').fill('1');
    ok(await until(async () => (await text(stat('priming', 'Honey'))) === '36 g' && (await text(stat('priming', 'Per gallon'))) === '36 g'), 'priming 1 gal, sparkling, at 68 °F: 36 g of honey');
    await prime.locator('.stat-cycle').first().click();
    ok(await until(async () => (await text(stat('priming', 'Honey'))) === '1.3 oz'), 'tapped: 1.3 oz');
    await prime.locator('.stat-cycle').first().click();
    ok(await until(async () => (await text(stat('priming', 'Honey'))) === '5 tsp'), 'and 5 tsp');
    await prime.locator('.stat-cycle').first().click(); await prime.locator('.stat-cycle').first().click();
    ok(await until(async () => (await text(stat('priming', 'Honey'))) === '36 g'), 'round to grams again');
    ok((await text(stat('priming', 'Per 750 mL bottle'))) === '7.1 g', '7.1 g a 750 mL bottle');
    await prime.getByRole('button', { name: 'Petillant' }).click(); await prime.getByLabel('Primed with').selectOption('Table sugar');
    ok(await until(async () => (await text(stat('priming', 'Table sugar'))) === '13 g'), 'petillant with table sugar: 13 g');

    // Fortification, from More
    const fort = p.locator('section[aria-labelledby="calc-fortify"]');
    await fort.getByLabel('Volume (gal)').fill('1'); await fort.getByLabel('ABV now (%)').fill('12'); await fort.getByLabel('Target ABV (%)').fill('18');
    ok(await until(async () => (await text(stat('fortify', 'Brandy to add'))) === '35 fl oz' && (await text(stat('fortify', 'ABV after'))) === '18.0%'), 'fortifying 1 gal from 12% to 18% with 40% brandy: 35 fl oz');
    // Tapping a result shows it in another unit, and remembers it
    const spiritStat = fort.locator('.stat-cycle').first();
    await spiritStat.click();
    ok(await until(async () => (await text(stat('fortify', 'Brandy to add'))) === '4.36 cups'), 'tapping 35 fl oz: 4.36 cups');
    await spiritStat.click();
    ok(await until(async () => (await text(stat('fortify', 'Brandy to add'))) === '1032 mL'), 'again: 1032 mL');
    await fort.locator('.stat-cycle').nth(1).click();
    ok(await until(async () => (await text(stat('fortify', 'Volume after'))) === '5.1 qt'), 'the volume after in quarts: 5.1 qt');
    await spiritStat.click(); await spiritStat.click();
    ok(await until(async () => (await text(stat('fortify', 'Brandy to add'))) === '35 fl oz'), 'and round to fl oz again');
    await fort.locator('.stat-cycle').nth(1).click(); await fort.locator('.stat-cycle').nth(1).click();
    const honeyStat = p.locator('section[aria-labelledby="calc-honey"] .stat-cycle').first();
    const honeyCalc = p.locator('section[aria-labelledby="calc-honey"]');
    await honeyCalc.getByRole('button', { name: 'New must' }).click();
    await honeyCalc.getByLabel('Honey or sugar').selectOption({ label: 'Honey' });
    await honeyCalc.getByLabel('Volume (gal)').fill('1'); await honeyCalc.getByLabel('Target gravity').fill('1.115');
    const seen = [];
    for (let i = 0; i < 7; i++) { seen.push(await text(honeyStat.locator('.stat-value'))); await honeyStat.click(); }
    ok(seen.join(' | ') === '3.29 lb | 3 lb 4.6 oz | 52.6 oz | 1490 g | 1.49 kg | 4.38 cups | 3.29 lb', 'honey: lb, lb and oz, oz, g, kg, cups, then lb again: ' + seen.join(' | '));
    await p.reload(); await p.waitForSelector('.calc'); await openAll();
    await p.locator('section[aria-labelledby="calc-honey"]').getByRole('button', { name: 'New must' }).click();
    await p.locator('section[aria-labelledby="calc-honey"]').getByLabel('Volume (gal)').fill('1'); await p.locator('section[aria-labelledby="calc-honey"]').getByLabel('Target gravity').fill('1.115');
    ok(await until(async () => (await text(honeyStat.locator('.stat-value'))) === '3 lb 4.6 oz'), 'the unit picked is remembered: still lb and oz');
    for (let i = 0; i < 5; i++) await honeyStat.click();
    await fort.getByLabel('Volume (gal)').fill('1'); await fort.getByLabel('ABV now (%)').fill('12');
    await fort.getByLabel('Target ABV (%)').fill('45');
    ok(await until(async () => /needs to be stronger than the target/.test(await text(fort))), "a target past the spirit's ABV says so");

    // From a batch: its gravity filled in, and a reading added to it
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Winter Spice/ }).click(); await p.waitForSelector('.hero');
    const batchUrl = p.url();
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('.calc'); await openAll();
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
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('.calc'); await openAll();
    const feed = p.locator('section[aria-labelledby="calc-honey"]');
    ok((await feed.getByRole('button', { name: 'Adjust', pressed: true }).count()) === 1 && (await feed.getByLabel('Gravity now').inputValue()) === '1.002', 'under way, it starts at Adjust, from its gravity now');
    ok((await feed.getByLabel('Volume now (gal)').inputValue()) === '1', "and the batch's volume");
    ok(/honey/i.test(await feed.getByLabel('Honey or sugar').locator('option:checked').textContent()), "starting at the batch's own honey, with your others there too: " + (await feed.getByLabel('Honey or sugar').locator('option:checked').textContent()));
    await feed.getByLabel('Target gravity').fill('1.020');
    const add = feed.getByRole('button', { name: /to the ingredients/ });
    ok(await until(async () => (await add.count()) === 1), 'a button adds it to the ingredients: ' + (await text(add)));
    const label = await text(add);
    await add.click();
    ok(await until(async () => (await p.getByText(/added to Winter Spice's ingredients/).count()) === 1), 'added');
    await p.getByRole('link', { name: 'Back' }).click(); await p.waitForSelector('.hero');
    const amount = label.match(/Add ([\d.]+ lb)/)[1];
    ok(await until(async () => (await text(p.locator('main'))).includes(amount)), `the batch lists ${amount} more`);

    // Fortifying it: the brandy in its ingredients, and its ABV as an estimate
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('.calc'); await openAll();
    const fort2 = p.locator('section[aria-labelledby="calc-fortify"]');
    const abvBefore = await fort2.getByLabel('ABV now (%)').inputValue();
    ok(/^\d+\.\d$/.test(abvBefore), "its ABV now is the batch's: " + abvBefore);
    await fort2.getByLabel('Target ABV (%)').fill('18');
    await fort2.getByRole('button', { name: /Brandy to the ingredients/ }).click();
    ok(await until(async () => (await p.getByText(/Brandy added to Winter Spice's ingredients/).count()) === 1), 'brandy added');
    await p.getByRole('link', { name: 'Back' }).click(); await p.waitForSelector('.hero');
    ok(await until(async () => /18\.0%/.test(await text(p.locator('.stats')))), 'and the batch shows 18.0%, from the estimate');

    // Priming sugar, while bottling
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Orchard Cyser/ }).first().click(); await p.waitForSelector('.hero');
    await p.getByRole('button', { name: 'Bottle this batch' }).click();
    const bottling = p.getByRole('dialog');
    await bottling.getByRole('group', { name: 'Carbonation' }).getByRole('button', { name: /Primed|Natural/ }).click();
    const guide = bottling.locator('.priming-guide');
    ok(await until(async () => /About \d+ g \([\d.]+ oz\) of honey for .* at 2\.75 volumes of CO₂ \(sparkling\)/.test(await text(guide))), 'primed: a suggested amount of honey: ' + (await text(guide.locator('p').first())));
    const warm = Number((await text(guide)).match(/About (\d+) g/)[1]);
    await guide.getByLabel(/Warmest since fermenting/).fill('45');
    ok(await until(async () => Number(((await text(guide)).match(/About (\d+) g/) ?? [])[1]) < warm), 'cooler mead holds more CO₂, so takes less');
    await bottling.getByLabel('Primed with').selectOption('Corn sugar');
    const use = guide.getByRole('button', { name: /^Use / });
    const amountText = (await text(use)).replace(/^Use /, '');
    await use.click();
    ok((await bottling.getByLabel('Amount (optional)').inputValue()) === amountText, 'Use puts it in the amount: ' + amountText);

    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
