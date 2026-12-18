const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Waits for a condition that reads the page: the page can lag a moment behind a click or a save,
// longer on a slow machine. Polls until it holds or CHECK_WAIT ms (default 5000) pass.
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ENTRY_LABELS = { gravity: 'Gravity reading', ingredient: 'Ingredient', tasting: 'Tasting', note: 'Note', status: 'Stage change', rack: 'Racked', feeding: 'Sugar added', backsweeten: 'Sugar added', stabilize: 'Stabilized', temperature: 'Temperature', ph: 'pH', moved: 'Relocate', estimate: 'Estimated ABV', fining: 'Fining', nutrient: 'Nutrients', pitch: 'Yeast pitched' };
// Step feeding and backsweetening are one Sugar added button; its "This will ferment" box picks which.
const sugarAs = async (p, type) => { if (type !== 'feeding' && type !== 'backsweeten') return; const box = p.getByLabel(/^This will ferment/); if (type === 'feeding') await box.check(); else await box.uncheck(); };
const entryLabel = (arg) => (typeof arg === 'string' ? (ENTRY_LABELS[arg] ?? arg) : arg.label);
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// v0.3 Splitting: rack into two vessels, split into sub-batches that share the history, undo.
// Racking offers a move on a stage (Primary to Secondary or Aging, Secondary to Aging), and racking
// with some loss asks whether the batch keeps its volume (by default) or takes what went in.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const fact = async (name) => ((await p.locator('dt', { hasText: new RegExp('^' + name + '$') }).locator('xpath=following-sibling::dd[1]').textContent().catch(() => null)) ?? '').trim();
  const pressed = async (group, name) => (await group.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')) === 'true';
  const addRack = async () => {
    await p.getByRole('button', { name: 'Add entry' }).click();
    await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Racked', exact: true }).click();
    return p.getByRole('dialog').last();
  };
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.getByRole('link', { name: /Bramble Melomel #2/ }).click(); await p.waitForSelector('.hero');
  const parentUrl = p.url();

  // 1. In Primary: stay (picked), Secondary or Aging
  let d = await addRack();
  const stage = d.getByRole('group', { name: 'Stage' });
  ok(await until(async () => (await stage.getByRole('button').allTextContents()).join('|') === 'Stay in Primary|Secondary|Aging'), 'in Primary, a Racked entry offers Stay in Primary, Secondary or Aging');
  ok(await pressed(stage, 'Stay in Primary'), 'Stay is picked to start');

  // 2. Into two jars with 0.2 gal of lees left behind: keep 1 gal (picked) or use 0.8 gal
  await d.getByLabel('Racked into').selectOption({ label: 'Jar C · 1 gal · free' });
  await d.getByRole('button', { name: 'Add another vessel' }).click();
  await d.getByLabel('Racked into 2').selectOption({ label: 'Jar D · 1 gal · free' });
  await d.getByLabel('Amount in Jar C').fill('0.4'); await d.getByLabel('Amount in Jar D').fill('0.4');
  const volume = d.getByRole('group', { name: 'Batch volume' });
  ok(await until(async () => (await volume.count()) === 1 && (await pressed(volume, 'Keep 1 gal')) && !(await pressed(volume, 'Use 0.8 gal'))), 'with some loss it asks: Keep 1 gal (picked) or Use 0.8 gal');
  await stage.getByRole('button', { name: 'Secondary', exact: true }).click();
  ok(await until(async () => (await d.getByText('Moves the batch to Secondary when you save.').count()) === 1), 'picking Secondary says it moves the batch when saved');
  await p.screenshot({ path: `${out}/rackstage-1-entry.png`, fullPage: true });
  await d.getByRole('button', { name: 'Save entry' }).click();

  // 3. Moved to Secondary, volume kept, and the split offer shares out the 1 gal
  const split = p.getByRole('dialog', { name: 'Make sub-batches?' });
  ok(await until(async () => (await split.count()) === 1), 'then it offers sub-batches');
  ok(await until(async () => (await split.getByLabel('Jar C · 0.5 gal').count()) === 1 && (await split.getByLabel('Jar D · 0.5 gal').count()) === 1), 'each sub-batch gets its share of the 1 gal kept: 0.5 gal');
  await p.screenshot({ path: `${out}/rackstage-2-split.png` });
  await split.getByRole('button', { name: 'Keep as one batch' }).click();
  ok(await until(async () => ((await p.locator('.step-on').textContent()) === 'Secondary')), 'the batch moved to Secondary');
  ok(await until(async () => (await fact('Volume')).startsWith('1 gal')), 'and kept its 1 gal: ' + (await fact('Volume')));
  ok(await until(async () => (await p.locator('.timeline-title', { hasText: 'Racked into Jar C and Jar D' }).count()) === 1), 'the racking is on the timeline');

  // 4. In Secondary: Stay in Secondary or Aging. Aging, with fermentation not done, asks for the final gravity first
  d = await addRack();
  ok(await until(async () => (await d.getByRole('group', { name: 'Stage' }).getByRole('button').allTextContents()).join('|') === 'Stay in Secondary|Aging'), 'in Secondary it offers Stay in Secondary or Aging');
  await d.getByRole('group', { name: 'Stage' }).getByRole('button', { name: 'Aging', exact: true }).click();
  ok(await until(async () => (await d.getByText('Moves the batch to Aging when you save, after asking for the final gravity.').count()) === 1), 'Aging says it asks for the final gravity');
  await d.getByLabel('Racked into').selectOption({ label: 'Jar A · 1 gal · free' }).catch(() => {});
  await d.getByRole('button', { name: 'Save entry' }).click();
  const finish = p.getByRole('dialog', { name: 'Move to Aging' });
  ok(await until(async () => (await finish.count()) === 1), 'it asks for the final gravity before moving to Aging');
  await finish.getByRole('button', { name: 'Close' }).click();
  ok(await until(async () => ((await p.locator('.step-on').textContent()) === 'Secondary')), 'closing that leaves it in Secondary');

  // 5. Stay: racking alone doesn't change the stage
  d = await addRack();
  await d.getByRole('button', { name: 'Save entry' }).click(); await p.waitForTimeout(300);
  ok(await until(async () => ((await p.locator('.step-on').textContent()) === 'Secondary')), 'a Racked entry left on Stay keeps the stage');

  // 6. In Aging: no stage choice
  await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Winter Spice/ }).click(); await p.waitForSelector('.hero');
  d = await addRack();
  ok(await until(async () => (await d.getByRole('button', { name: 'Save entry' }).count()) === 1 && (await d.getByRole('group', { name: 'Stage' }).count()) === 0), 'in Aging there is no stage choice');

  ok(errors.length === 0, 'no console errors ' + errors.join(' | '));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
