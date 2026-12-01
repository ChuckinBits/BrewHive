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
// TOSNA nutrients: the calculator's numbers, a schedule added to a batch, Nutrients due on the batch
// list, logging a dose, the yeast's nitrogen need, and removing the schedule.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const calc = p.locator('section[aria-labelledby="calc-nutrients"]');
  const stat = (label) => calc.locator('.stat').filter({ hasText: label }).locator('.stat-value');
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // From More: the numbers
    await p.goto(BASE + '/#/calculators'); await p.waitForSelector('#calc-nutrients');
    await calc.getByLabel('Volume (gal)').fill('1'); await calc.getByLabel('Original gravity').fill('1.100');
    ok(await until(async () => (await text(stat('Fermaid-O'))) === '4.3 g' && (await text(stat('Each dose'))) === '1.1 g'), 'TOSNA: 1 gal at 1.100, medium: 4.3 g Fermaid-O, 1.1 g a dose');
    ok((await text(stat('YAN target'))) === '214 ppm', 'aiming for 214 ppm YAN');
    await calc.getByRole('button', { name: 'High' }).click();
    ok(await until(async () => (await text(stat('Fermaid-O'))) === '5.9 g'), 'a high-nitrogen yeast: 5.9 g');
    ok(/Dose 4 at 1\.067 or below, or day 7/.test(await text(calc.getByRole('list', { name: 'Doses' }))), 'the last dose at the 1/3 sugar break, 1.067, or day 7');
    ok(/Go-Ferm: 6\.3 g in 125 mL/.test(await text(calc)), 'Go-Ferm for a 5 g packet: 6.3 g in 125 mL');
    ok((await calc.getByRole('button', { name: /schedule/ }).count()) === 0, 'from More, no batch to schedule');

    // The yeast's nitrogen need, on the ingredient
    await p.goto(BASE + '/#/ingredients'); await p.getByRole('link', { name: /Lalvin D47/ }).click();
    await p.waitForSelector('form');
    ok(await until(async () => (await p.getByRole('button', { name: 'Low', pressed: true }).count()) === 1), 'D47 starts at low nitrogen, from its maker');
    await p.goto(BASE + '/#/ingredients'); await p.getByRole('link', { name: /Lalvin EC-1118/ }).click(); await p.waitForSelector('form');
    ok(await until(async () => (await p.getByRole('button', { name: 'Medium', pressed: true }).count()) === 1), 'EC-1118 at medium');
    await p.getByRole('button', { name: 'High' }).click(); await p.getByRole('button', { name: 'Save ingredient' }).click();
    await until(async () => !p.url().includes('/ingredients/'));

    // On a batch: from its yeast, and added to it
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
    const batchUrl = p.url();
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('#calc-nutrients');
    ok(await until(async () => (await calc.getByRole('button', { name: 'High', pressed: true }).count()) === 1 && /From Lalvin EC-1118/.test(await text(calc))), "the batch's EC-1118 sets it to high");
    const og = await calc.getByLabel('Original gravity').inputValue();
    ok(og === '1.114', 'its OG filled in: ' + og);
    // Pitched 2 days ago: doses 1 and 2 due, and its readings since are past the 1/3 sugar break
    const pitched = new Date(Date.now() - 50 * 3600_000);
    await calc.getByLabel('Pitched').fill(local(pitched));
    const each = await text(stat('Each dose'));
    await calc.getByRole('button', { name: 'Add this schedule to Bramble Melomel #2' }).click();
    ok(await until(async () => p.url() === batchUrl), 'back on the batch');
    const card = p.locator('.nutrient-card');
    ok(await until(async () => (await card.count()) === 1), 'with a Nutrient schedule card');
    ok(await until(async () => /3 doses due/.test(await text(card.locator('.card-head')))), '3 doses due: ' + (await text(card)));
    ok(/Due: 1\.031 reached the 1\/3 sugar break/.test(await text(card.locator('.dose').nth(3))), 'dose 4 is due: its reading of 1.031 is past the 1/3 sugar break');
    ok(!/Due/.test(await text(card.locator('.dose').nth(2))), 'dose 3 not yet');
    ok((await card.locator('.dose').count()) === 4 && (await text(card.locator('.dose').first())).includes(`Dose 1 · ${each}`), `four doses of ${each}`);
    ok(/Go-Ferm/.test(await text(p.locator('main'))), 'and Go-Ferm in the ingredients');

    await p.goto(BASE + '/#/'); await p.waitForSelector('.chips');
    const shelfItem = p.locator('.shelf-item').filter({ hasText: 'Bramble Melomel #2' });
    ok(await until(async () => /Nutrients due/.test(await text(shelfItem))), 'the batch list says Nutrients due');
    ok(!(/Nutrients due/.test(await text(p.locator('.shelf-item').filter({ hasText: 'Orchard Cyser' })))), 'only on that batch');
    await p.getByRole('button', { name: 'List view' }).click();
    ok(await until(async () => /Nutrients due/.test(await text(p.locator('.item-row').filter({ hasText: 'Bramble Melomel #2' })))), 'in the list view too');

    // Logging the doses due
    await p.goto(batchUrl); await p.waitForSelector('.nutrient-card');
    for (const n of [1, 2, 4]) {
      await card.locator('.dose').nth(n - 1).getByRole('button', { name: 'Log it' }).click();
      const sheet = p.getByRole('dialog');
      const when = await sheet.getByLabel('When').inputValue();
      ok(Math.abs(new Date(when) - Date.now()) < 5 * 60_000, `dose ${n}: Log it starts at now`);
      await sheet.getByRole('button', { name: 'Add to timeline' }).click(); await sheet.waitFor({ state: 'detached' });
      // A first ingredient may ask to move the batch to Primary
      if (await p.getByRole('dialog').count()) await p.getByRole('dialog').getByRole('button', { name: /Not now|Keep/ }).first().click().catch(() => {});
    }
    ok(await until(async () => /^Dose 1 · .*Added/.test(await text(card.locator('.dose').nth(0))) && /Added/.test(await text(card.locator('.dose').nth(1))) && /Added/.test(await text(card.locator('.dose').nth(3)))), 'all three ticked off, with when');
    ok((await card.locator('.due-badge').count()) === 0, 'nothing due now');
    await p.goto(BASE + '/#/'); await p.waitForSelector('.item-row');
    ok(!/Nutrients due/.test(await text(p.locator('.item-row').filter({ hasText: 'Bramble Melomel #2' }))), 'and the list no longer says so');

    // Removing it
    await p.goto(batchUrl); await p.waitForSelector('.nutrient-card');
    const linesBefore = await p.locator('main').getByText(/Fermaid O/).count();
    await card.getByRole('button', { name: 'Remove' }).click();
    await p.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    ok(await until(async () => (await card.count()) === 0), 'Remove takes the card away');
    ok(await until(async () => (await p.locator('main').getByText(/Fermaid O/).count()) < linesBefore), 'with the doses not logged yet');
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
