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
const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Dec 23", with the year when it isn't this year, as fmtDateShort shows a yyyy-mm-dd.
const short = (ymd) => { const [y, m, dd] = ymd.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}${y === new Date().getFullYear() ? '' : ', ' + y}`; };
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  const d = p.getByRole('dialog').last();
  const details = p.locator('section.card', { has: p.getByRole('heading', { name: 'Details' }) });
  const fact = async (label) => { const dt = details.locator('dt', { hasText: new RegExp('^' + label + '$') }); return (await dt.count()) ? (await dt.locator('xpath=following-sibling::dd[1]').textContent()).trim() : null; };
  const status = async () => (await p.getByRole('group', { name: 'Status' }).getByRole('button', { pressed: true }).textContent()).trim();
  // The batch saves just after the sheet closes: wait for the stage to settle before reading it.
  const statusBecomes = async (want) => { await p.getByRole('group', { name: 'Status' }).getByRole('button', { pressed: true, name: want }).waitFor({ timeout: 3000 }).catch(() => {}); return status(); };
  const addEntry = async (type) => { await p.getByRole('button', { name: 'Add entry' }).click(); await d.waitFor(); await d.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: entryLabel({ label: type }), exact: true }).click(); await sugarAs(p, { label: type }); };
  const chartDots = () => p.locator('.chart-dot').count();

  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByRole('textbox', { name: 'Name' }).fill('Progress mead'); await p.getByLabel('Start date').fill(day(-10));
  await p.getByRole('textbox', { name: 'Original gravity' }).fill('1.100');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await fact('Attenuation') === null && await fact('Fermentation rate') === null)), 'no attenuation or rate with only the OG');

  // A reading 6 days in: 1.040
  await addEntry('Gravity reading');
  await d.getByRole('textbox', { name: 'Specific gravity' }).fill('1.040'); await d.getByLabel('When', { exact: true }).fill(`${day(-4)}T00:00`);
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  await details.locator('dt', { hasText: /^Attenuation$/ }).waitFor({ timeout: 4000 });
  ok(await until(async () => (await fact('Attenuation') === '60%')), 'attenuation 60%: ' + await fact('Attenuation'));
  ok(await until(async () => (await fact('Fermentation rate') === '10 pts/day')), 'rate 10 pts/day over 6 days: ' + await fact('Fermentation rate'));
  // Counted from the reading 4 days ago, so the 4 days land on today.
  ok(await until(async () => (await fact('To 1.000') === `About 4 days (${short(day(0))})`)), 'about 4 days to 1.000, today: ' + await fact('To 1.000'));
  await details.scrollIntoViewIfNeeded(); await p.screenshot({ path: out + '/v022-details.png' });

  // Backsweetening: sweetness shows; unticked stays off the chart
  const dotsBefore = await chartDots();
  await addEntry('Sugar added'); await sugarAs(p, 'backsweeten');
  const sg = d.getByRole('textbox', { name: 'Gravity after adding (optional)' });
  await sg.fill('1.005'); ok(await until(async () => ((await d.locator('.sweetness').textContent()).startsWith('Dry'))), 'typing 1.005: Dry');
  await sg.fill('1.018'); ok(await until(async () => ((await d.locator('.sweetness').textContent()).startsWith('Semi-sweet'))), '1.018: Semi-sweet');
  await sg.fill('1.030'); ok(await until(async () => ((await d.locator('.sweetness').textContent()).startsWith('Sweet (1.025–1.050)'))), '1.030: Sweet (1.025–1.050)');
  await p.screenshot({ path: out + '/v022-sweetness.png' });
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await chartDots() === dotsBefore)), 'unticked backsweetening is not charted');
  await p.locator('.timeline-entry', { hasText: 'Backsweetened' }).click(); await d.waitFor();
  await d.getByRole('checkbox', { name: 'This will ferment' }).check(); await d.getByRole('button', { name: 'Save changes' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await chartDots() === dotsBefore + 1)), 'ticked "This will ferment", it is charted');
  await p.locator('.timeline-entry', { hasText: 'Backsweetened' }).click(); await d.waitFor();
  await d.getByRole('button', { name: 'Remove entry' }).click(); await d.getByRole('button', { name: 'Remove', exact: true }).click(); await d.waitFor({ state: 'detached' });

  // Relocate
  await addEntry('Relocate');
  await d.getByRole('textbox', { name: /Where/ }).fill('Basement');
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.timeline-entry', { hasText: 'Relocated to Basement' }).count() === 1)), 'Relocate shows "Relocated to Basement"');

  // Stage change, backdated: only history
  await addEntry('Stage change');
  ok(await until(async () => ((await d.getByRole('combobox', { name: 'Move to' }).locator('option').allTextContents()).join() === 'Planned,Primary,Secondary,Aging,Bottled')), 'Stage change offers the stages');
  await d.getByRole('combobox', { name: 'Move to' }).selectOption('secondary');
  await d.getByLabel('When', { exact: true }).fill(`${day(-2)}T09:00`);
  ok(await until(async () => (await d.getByText('The batch moves to this stage.').count() === 1)), 'newest: it says the batch moves');
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await statusBecomes('Secondary') === 'Secondary')), 'a newest stage change moves the batch to Secondary');
  await addEntry('Stage change');
  await d.getByRole('combobox', { name: 'Move to' }).selectOption('primary');
  await d.getByLabel('When', { exact: true }).fill(`${day(-10)}T08:00`);
  ok(await until(async () => (await d.getByText(/only records when it happened/).count() === 1)), 'backdated: it says it only records history');
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await status() === 'Secondary')), 'and the batch stays in Secondary');
  ok(await until(async () => (await p.locator('.timeline-entry', { hasText: 'Moved to Primary' }).count() === 1)), 'with "Moved to Primary" on the timeline');

  // Stage change to Aging asks for the final reading
  await addEntry('Stage change');
  await d.getByRole('combobox', { name: 'Move to' }).selectOption('aging');
  ok(await until(async () => (await d.getByRole('heading', { name: 'Final reading' }).count() === 1)), 'a stage change to Aging asks for the final reading');
  await d.getByRole('textbox', { name: 'Final gravity (optional)' }).fill('0.998');
  await p.screenshot({ path: out + '/v022-stage.png' });
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  await p.locator('.final-chip').waitFor({ timeout: 5000 }).catch(() => {});
  ok(await until(async () => (await status() === 'Aging' && await p.locator('.final-chip').count() === 1)), 'Aging, with the final reading 0.998');
  ok(await until(async () => (await fact('Fermentation rate') === null && await fact('To 1.000') === null && await fact('Attenuation') === '102%')), 'aging: no rate or days left; attenuation ' + await fact('Attenuation'));
  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
