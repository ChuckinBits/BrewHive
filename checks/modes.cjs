const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Simple and Advanced. With no mode set (everyone who used BrewHive before), it's Advanced with
// everything on. Simple hides costs, stock, the shopping list, equipment and supplies, nutrient
// schedules, splitting, targets and the extra calculators, everywhere they show; switching back
// brings them back as they were. Under Advanced, Customize switches each one off on its own.
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await p.addInitScript(() => { if (window.origin === 'null' || sessionStorage.opened) return; sessionStorage.opened = '1'; for (const id of ['sync', 'cloud-sharing']) localStorage.setItem(`brewhive.card-folded.${id}`, '0'); }); // They start folded
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const mode = () => p.getByRole('group', { name: 'Mode' });
  const setMode = async (name) => {
    await p.goto(BASE + '/#/more');
    await mode().getByRole('button', { name }).click();
    ok(await until(async () => (await mode().getByRole('button', { name }).getAttribute('aria-pressed')) === 'true'), `Mode: ${name}`);
  };
  const openBatch = async (name) => {
    await p.goto(BASE + '/'); await p.locator('.shelf-item', { hasText: name }).first().click(); await p.waitForSelector('.hero');
  };
  const calcTitles = async () => {
    await p.goto(BASE + '/#/calculators'); await p.waitForSelector('.calc-name');
    return (await p.locator('.calc-name > span:first-child').allTextContents()).map((t) => t.trim());
  };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // No mode yet: Advanced, everything on
  await p.goto(BASE + '/#/more');
  ok((await mode().getByRole('button', { name: 'Advanced' }).getAttribute('aria-pressed')) === 'true', 'with no mode set, it is Advanced');
  const customize = p.getByRole('button', { name: /^Customize/ });
  ok(/10 of 10 on/.test(await text(customize)) && (await customize.getAttribute('aria-expanded')) === 'false', 'Customize is folded: 10 of 10 on');
  await customize.click();
  const switches = p.locator('#customize-list > .switch-row').getByRole('switch');
  ok((await switches.count()) === 10, 'Customize lists 10 features');
  ok((await switches.evaluateAll((l) => l.every((s) => s.getAttribute('aria-checked') === 'true'))), 'all on');
  ok((await p.getByRole('link', { name: /Shopping list/ }).count()) === 1 && (await p.getByRole('link', { name: /Equipment/ }).count()) === 1, 'More has Shopping list and Equipment');
  await p.screenshot({ path: out + '/modes-advanced.png', fullPage: true });
  const advancedCalcs = await calcTitles();
  ok(['Hydrometer temperature', 'Refractometer', 'Nutrients (TOSNA)', 'Priming sugar', 'Fortification'].every((t) => advancedCalcs.includes(t)), 'all the calculators');
  await openBatch('Orange Blossom Traditional');
  ok((await p.getByRole('group', { name: 'Nutrient schedule' }).count()) === 1, 'the batch has its nutrient schedule');
  ok((await p.locator('dt', { hasText: 'Ingredient cost' }).count()) === 1, 'and its cost');
  await p.goto(BASE + '/');
  ok(await until(async () => /Nutrients due/.test(await text(p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' })))), 'the batch list says Nutrients due');

  // Simple: all of that goes
  await setMode('Simple');
  // The one switch left is BrewHive Cloud Sharing's, which both modes have.
  ok((await p.getByRole('switch').count()) === 1 && (await p.getByRole('switch', { name: /BrewHive Cloud Sharing/ }).count()) === 1, 'Simple has no Customize');
  ok(/Batches, recipes, the cellar, photos and reminders/.test(await text(p.locator('.mode-card'))), 'and says what it has');
  ok((await p.getByRole('link', { name: /Shopping list/ }).count()) === 0 && (await p.getByRole('link', { name: /Equipment/ }).count()) === 0, 'More has no Shopping list or Equipment');
  await p.screenshot({ path: out + '/modes-simple.png', fullPage: true });
  const simpleCalcs = await calcTitles();
  ok(['ABV', 'Honey and sugar', 'Backsweetening'].every((t) => simpleCalcs.includes(t)) && !['Hydrometer temperature', 'Refractometer', 'Nutrients (TOSNA)', 'Priming sugar', 'Fortification'].some((t) => simpleCalcs.includes(t)), 'Calculators: ABV, honey and sugar, backsweetening: ' + simpleCalcs.join(', '));
  await openBatch('Orange Blossom Traditional');
  ok((await p.getByRole('group', { name: 'Nutrient schedule' }).count()) === 0, 'no nutrient schedule on the batch');
  ok((await p.locator('dt', { hasText: 'Ingredient cost' }).count()) === 0, 'no cost');
  ok((await p.getByRole('button', { name: 'Plan bottling' }).count()) === 0, 'no Plan bottling');
  await p.goto(BASE + '/');
  ok(await until(async () => !/Nutrients due/.test(await text(p.locator('.shelf-item', { hasText: 'Orange Blossom Traditional' })))), 'no Nutrients due on the batch list');
  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  ok((await p.getByRole('group', { name: 'Target' }).count()) === 0 && (await p.getByLabel(/^Vessel/).count()) === 0, 'a new batch asks no target or vessel');
  await p.goto(BASE + '/#/ingredients'); await p.waitForSelector('.library-list');
  ok((await p.getByRole('button', { name: /^In stock/ }).count()) === 0, 'Ingredients: no stock filters');
  ok(!/\$/.test(await text(p.locator('.library-list').first())), 'and no prices');
  await p.locator('.library-row').first().click(); await p.waitForSelector('form');
  ok((await p.getByText('Cost (optional)').count()) === 0 && (await p.getByRole('button', { name: '+ Add purchase' }).count()) === 0, 'an ingredient has no cost or stock');

  // Advanced again: back as it was
  await setMode('Advanced');
  await openBatch('Orange Blossom Traditional');
  ok((await p.getByRole('group', { name: 'Nutrient schedule' }).count()) === 1 && (await p.locator('dt', { hasText: 'Ingredient cost' }).count()) === 1, 'Advanced again: the nutrient schedule and cost are back, as they were');

  // Customize: costs off, the rest on
  await p.goto(BASE + '/#/more');
  await p.getByRole('button', { name: /^Customize/ }).click();
  await p.getByRole('switch', { name: 'Costs and prices' }).click();
  ok(await until(async () => (await p.getByRole('switch', { name: 'Costs and prices' }).getAttribute('aria-checked')) === 'false'), 'Customize: Costs and prices off');
  await openBatch('Orange Blossom Traditional');
  ok((await p.locator('dt', { hasText: 'Ingredient cost' }).count()) === 0 && (await p.getByRole('group', { name: 'Nutrient schedule' }).count()) === 1, 'no cost, but the nutrient schedule stays');
  await p.goto(BASE + '/#/more');
  ok(/9 of 10 on/.test(await text(p.getByRole('button', { name: /^Customize/ }))), 'Customize says 9 of 10 on');
  await p.getByRole('button', { name: /^Customize/ }).click();
  await p.getByRole('switch', { name: 'Shopping list' }).click();
  ok(await until(async () => (await p.getByRole('link', { name: /Shopping list/ }).count()) === 0), 'Shopping list off: gone from More');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
