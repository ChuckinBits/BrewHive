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
// A target ABV with no OG yet: the batch and recipe forms suggest an OG (finishing dry at 1.000),
// and the ABV calculator's "From a target" mode works out the OG for any finish, with a link to the
// honey calculator for that gravity.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2];
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const target = () => p.getByRole('textbox', { name: 'Target', exact: true });
  const hintOf = (loc) => loc.locator('xpath=ancestor::*[contains(@class,"field")][1]').locator('.field-hint');
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // New batch, no OG, aiming for 14%
    await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
    const og = p.getByRole('textbox', { name: 'Original gravity' });
    ok((await og.getAttribute('placeholder')) === '1.100' && /Optional/.test(await text(hintOf(og))), 'before a target, the OG field is as it was');
    await p.getByRole('button', { name: 'Target ABV' }).click(); await target().fill('14');
    ok(await until(async () => (await p.getByText('Start around 1.107 to reach 14% if it finishes dry (1.000). Finishing sweeter needs more: about 1.117 for semi-sweet (1.010), 1.127 for sweet (1.020).').count()) === 1), 'the target suggests 1.107 dry, 1.117 semi-sweet, 1.127 sweet');
    ok(await until(async () => (await og.getAttribute('placeholder')) === '1.107'), 'the empty OG field shows 1.107 as its placeholder');
    ok((await text(hintOf(og))) === 'Aim for about 1.107 for 14%.', 'and its hint says to aim for about 1.107');
    ok((await og.inputValue()) === '', 'nothing is filled in: the OG is still a reading');
    await target().fill('12.5');
    ok(await until(async () => (await text(hintOf(og))) === 'Aim for about 1.095 for 12.5%.'), '12.5% suggests 1.095');
    await p.screenshot({ path: out + '/targetog-form.png' });
    await og.fill('1.100');
    ok(await until(async () => (await p.getByText(/^Aim for about/).count()) === 0 && /Finishes around/.test(await text(hintOf(target())))), 'with an OG typed, the suggestion goes and the usual finish shows');
    await og.fill('');
    await p.getByRole('button', { name: 'Target final gravity' }).click();
    ok(await until(async () => (await og.getAttribute('placeholder')) === '1.100'), 'aiming for an FG suggests no OG');

    // Recipe form: the Target OG field gets the same suggestion
    await p.goto(BASE + '/#/recipes/new'); await p.waitForSelector('form');
    await p.getByRole('button', { name: 'Target ABV' }).click(); await target().fill('14');
    const rog = p.getByRole('textbox', { name: 'Target OG' });
    ok(await until(async () => (await rog.getAttribute('placeholder')) === '1.107' && (await text(hintOf(rog))) === 'Aim for about 1.107 for 14%.'), 'the recipe form suggests a Target OG of 1.107');

    // Calculators › ABV › From a target
    await p.goto(BASE + '/#/calculators'); await p.waitForSelector('.calc');
    await p.getByRole('button', { name: /^ABV/ }).click();
    const abv = p.locator('section[aria-labelledby="calc-abv"]');
    const stat = (label) => abv.locator('.stat').filter({ has: p.locator('.stat-label', { hasText: new RegExp('^' + label + '$') }) }).locator('.stat-value');
    ok(await abv.getByLabel('Original gravity').isVisible(), 'the ABV calculator still starts on two gravities');
    await abv.getByRole('button', { name: 'From a target' }).click();
    await abv.getByLabel('Target ABV').fill('14');
    ok(await until(async () => (await text(stat('Aim for OG'))) === '1.107'), '14% dry: aim for 1.107');
    ok((await text(stat('In Brix'))) === '25.2°' && (await text(stat('Finishes'))) === 'Dry', 'that is 25.2° Brix, finishing dry');
    await abv.getByLabel('Expected FG').fill('1.015');
    ok(await until(async () => (await text(stat('Aim for OG'))) === '1.122'), 'finishing at 1.015: aim for 1.122');
    ok((await text(stat('Finishes'))) === 'Semi-sweet' && /Semi-sweet/.test(await text(abv.locator('.field-hint'))), 'semi-sweet, said under the FG too');
    ok(await abv.evaluate((el) => [...el.querySelectorAll('.stat')].every((s) => s.scrollWidth <= s.clientWidth + 1)), 'the results fit their tiles on a phone');
    await abv.getByLabel('Expected FG').fill('abc');
    ok(await until(async () => (await text(stat('Aim for OG'))) === '–'), 'an FG that is not a gravity shows nothing');
    await abv.getByLabel('Expected FG').fill('');
    await p.screenshot({ path: out + '/targetog-calc.png', fullPage: true });

    // The honey link opens the honey calculator on a new must of that gravity
    await abv.getByRole('button', { name: 'How much honey for 1.107 →' }).click();
    const honey = p.locator('section[aria-labelledby="calc-honey"]');
    ok(await until(async () => await honey.getByLabel('Target gravity').isVisible()), 'the honey calculator opens');
    ok(await until(async () => (await honey.getByLabel('Target gravity').inputValue()) === '1.107'), 'with 1.107 as its target gravity (' + await honey.getByLabel('Target gravity').inputValue() + ')');
    ok((await honey.getByRole('button', { name: 'New must' }).getAttribute('aria-pressed')) === 'true', 'on New must');
    ok(await until(async () => p.evaluate(() => { const r = document.getElementById('calc-honey').getBoundingClientRect(); return r.top >= -2 && r.top < window.innerHeight / 2; })), 'and scrolls to it');
    await abv.getByLabel('Expected FG').fill('1.015');
    await abv.getByRole('button', { name: 'How much honey for 1.122 →' }).click();
    ok(await until(async () => (await honey.getByLabel('Target gravity').inputValue()) === '1.122'), 'a second tap fills the new gravity in');

    // From a batch aiming for an ABV with no OG: starts on the target, its ABV filled in
    await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
    await p.getByRole('textbox', { name: 'Name' }).fill('Target Test');
    await p.getByRole('button', { name: 'Target ABV' }).click(); await target().fill('13');
    await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForURL(/#\/batches\/[^n]/); await p.waitForSelector('.hero');
    const id = p.url().split('/batches/')[1];
    await p.goto(BASE + `/#/calculators?batch=${id}&show=abv`); await p.waitForSelector('.calc');
    ok(await until(async () => (await abv.getByLabel('Target ABV').inputValue().catch(() => '')) === '13'), 'from a batch with an ABV target and no OG, it opens on the target with 13%');
    ok(await until(async () => (await text(stat('Aim for OG'))) === '1.099'), 'aiming for 1.099');

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
