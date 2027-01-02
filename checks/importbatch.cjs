// Imports a batch from a MeadCorner journal (CSV): the preview, choosing what comes in, the batch
// it makes (timeline, ingredient list, cellar bottles, photos to add), and Undo.
const { chromium } = require('playwright');
const path = require('path');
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
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const FILE = path.join(__dirname, '..', 'src', 'lib', 'fixtures', 'meadcorner-journal.csv');
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();

  // From a new batch; More doesn't have it.
  await p.goto(BASE + '/#/batches/new');
  ok(await until(async () => (await p.getByRole('link', { name: 'Import from MeadCorner' }).count()) === 1), 'a new batch offers Import from MeadCorner');
  await p.goto(BASE + '/#/more'); await p.getByRole('heading', { name: 'Backup files' }).waitFor();
  ok((await p.getByText(/Import/).count()) === 0, 'More has no import of its own');
  await p.goto(BASE + '/#/batches/new');
  await p.getByRole('link', { name: 'Import from MeadCorner' }).click();
  await p.waitForSelector('input[name=import-file]', { state: 'attached' });
  await p.getByRole('link', { name: 'Back' }).or(p.getByRole('button', { name: 'Back' })).first().click();
  ok(await until(async () => (await p.getByRole('link', { name: 'Import from MeadCorner' }).count()) === 1), 'Back goes to the new batch');
  await p.getByRole('link', { name: 'Import from MeadCorner' }).click();
  await p.waitForSelector('input[name=import-file]', { state: 'attached' });

  // A file that isn't a journal.
  require('fs').writeFileSync(out + '/not-a-journal.csv', 'name,amount\nHoney,3\n');
  await p.locator('input[name=import-file]').setInputFiles(out + '/not-a-journal.csv');
  ok(await until(async () => /isn't a MeadCorner journal/.test(await text('.import-error').catch(() => ''))), 'a CSV that is not a MeadCorner journal is refused');

  // The preview.
  await p.locator('input[name=import-file]').setInputFiles({ name: 'Blueberry melomel journal 2026-12-17.csv', mimeType: 'text/csv', buffer: require('fs').readFileSync(FILE) });
  await p.waitForSelector('.import-form');
  ok((await p.locator('.import-form input[type=text]').first().inputValue()) === 'Blueberry melomel', 'the name comes from the file name');
  ok((await p.locator('.import-form select').nth(1).inputValue()) === 'bottled', 'the stage is Bottled');
  ok(/Bottled, because the file has bottling/.test(await text('.import-form')), 'and says why');
  ok(/Blueberry/.test(await text('.icon-picker')), 'the icon is suggested from the name: ' + (await text('.icon-picker')));
  const tally = () => text('.import-tally');
  ok(/Ingredient list: 8 ingredients/.test(await tally()) && /10 ingredient entries/.test(await tally()) && /4 gravity readings/.test(await tally()) && /8 bottles to the Cellar/.test(await tally()), 'what will be imported: ' + (await tally()));
  ok(/1 photo: caption only/.test(await tally()) && (await p.locator('.import-photos').count()) === 1, 'the photo is flagged as caption only');
  ok(/1 row couldn't be read/.test(await text('.import-form')), 'a row with no reading is counted as left out');
  await p.screenshot({ path: out + '/importbatch-preview.png', fullPage: true });

  // Ingredients: delete one, delete all, put them back.
  await p.getByText('Ingredients (8)').click();
  ok(/Fermaid O · 6.75 g/.test(await text('.import-section .import-lines')), 'repeat additions are added up into one line');
  ok((await p.locator('select[aria-label="Stage for Oak cubes"]').inputValue()) === 'aging', 'an addition after the final reading is Aging');
  await p.getByRole('button', { name: 'Delete Water' }).click();
  ok(await until(async () => /Ingredient list: 7 ingredients/.test(await tally())), 'deleting a line updates the count');
  await p.getByRole('button', { name: 'Delete all' }).click();
  ok(await until(async () => /No ingredient list/.test(await tally())) && /10 ingredient entries/.test(await tally()), 'Delete all leaves the ingredient entries');
  await p.getByRole('button', { name: 'Put them back' }).click();
  ok(await until(async () => /Ingredient list: 8 ingredients/.test(await tally())), 'Put them back brings all of them back');
  await p.getByRole('button', { name: 'Delete Water' }).click();
  await p.locator('select[aria-label="Stage for Honey"]').selectOption('secondary');

  // Entries: unselect all, select all, untick one.
  await p.getByText('Show every entry').click();
  await p.getByRole('button', { name: 'Unselect all' }).click();
  ok(await until(async () => /No timeline entries/.test(await tally())) && /Ingredient list: 7 ingredients/.test(await tally()), 'Unselect all: no entries, the ingredient list still comes in');
  ok((await p.getByRole('button', { name: 'Import batch' }).count()) === 1, 'the button then imports just the batch');
  await p.getByRole('button', { name: 'Select all' }).click();
  ok(await until(async () => (await p.locator('.import-entry input:checked').count()) === 20), 'Select all ticks every entry again');
  const temp = p.locator('.import-entry').filter({ hasText: 'Temperature' });
  ok(/68/.test(await temp.textContent()), 'a temperature in °F is shown');
  await temp.locator('input').uncheck();
  ok((await p.locator('.import-entry').filter({ hasText: 'Temperature' }).locator('.muted').evaluate((el) => getComputedStyle(el).textDecorationLine)) === 'none', 'an unticked entry is not struck through');
  await p.screenshot({ path: out + '/importbatch-entries.png', fullPage: true });

  // Import.
  await p.getByRole('button', { name: 'Import 19 entries' }).click();
  await p.waitForSelector('.hero');
  ok(/Imported Blueberry melomel/.test(await text('.toast')) && (await p.locator('.toast-btn').count()) === 1, 'it opens the batch, with Undo');
  const page = () => text('main, body');
  ok(await until(async () => /Bottled/.test(await page()) && /1\.120/.test(await page())), 'the batch is Bottled, with its OG');
  ok(/Fermaid O/.test(await page()) && !/Temperature/.test(await text('.timeline-sections')), 'its timeline has the ticked entries and not the unticked one');
  ok(/1 photo wasn't imported/.test(await text('.missing-photos')) && (await p.locator('.timeline-add-photo').count()) === 1, 'the photo note asks for its photo');
  await p.screenshot({ path: out + '/importbatch-batch.png', fullPage: true });

  // Undo, then import again and keep it.
  await p.locator('.toast-btn').click();
  ok(await until(async () => /Import undone/.test(await text('.toast').catch(() => ''))), 'Undo takes it back out');
  await p.goto(BASE + '/#/');
  ok(await until(async () => (await p.getByText('Blueberry melomel').count()) === 0), 'the batch is gone');
  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => (await p.getByText('Blueberry melomel').count()) === 0), 'and so are its bottles');

  await p.goto(BASE + '/#/import');
  await p.waitForSelector('input[name=import-file]', { state: 'attached' });
  await p.locator('input[name=import-file]').setInputFiles({ name: 'Blueberry melomel journal 2026-12-17.csv', mimeType: 'text/csv', buffer: require('fs').readFileSync(FILE) });
  await p.locator('.unit-input input').fill('2');
  await p.getByRole('button', { name: 'Import 20 entries' }).click();
  await p.waitForSelector('.hero');
  await p.getByRole('button', { name: "Don't ask again" }).click();
  ok(await until(async () => (await p.locator('.missing-photos').count()) === 0 && (await p.locator('.timeline-add-photo').count()) === 0), "Don't ask again stops asking for the photo");
  await p.goto(BASE + '/#/cellar');
  // Wait for the cellar itself: the import toast also says Blueberry melomel.
  ok(await until(async () => /750 mL/.test(await text('main'))), 'the bottles are in the Cellar');
  const cellarText = await text('main');
  ok(/Blueberry melomel/.test(cellarText) && /500 mL/.test(cellarText), 'in their sizes: ' + cellarText.slice(0, 200));

  // Importing the same file again warns about a second copy.
  await p.goto(BASE + '/#/import');
  await p.waitForSelector('input[name=import-file]', { state: 'attached' });
  await p.locator('input[name=import-file]').setInputFiles({ name: 'Blueberry melomel journal 2026-12-17.csv', mimeType: 'text/csv', buffer: require('fs').readFileSync(FILE) });
  ok(await until(async () => /Importing makes a second one/.test(await text('.import-form'))), 'importing it again warns about a second copy');

  // Hydrometer rows, a step feed, and a jug logged as a bottling.
  const head = require('fs').readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(',');
  const line = (r) => head.map((h) => r[h] ?? '').join(',');
  const at = (day, time) => ({ local_time: `2026-03-${day} ${time}:00` });
  const tilt = (day, time, gravity) => ({ ...at(day, time), type: 'hydrometer', gravity, temperature: 20, temperature_unit: 'C', device: 'Tilt' });
  const rows = [
    { ...at('10', '10:00'), type: 'step_feed', gravity_before: 1.01, gravity_after: 1.04, ingredient: '1 lb honey' },
    { ...at('20', '10:00'), type: 'gravity', gravity: 1, final_reading: 'yes' },
    { ...at('21', '10:00'), type: 'bottling', bottle_count: 1, bottle_size: 1, bottle_size_unit: 'gal', notes: 'Onto fruit' },
    { ...at('28', '10:00'), type: 'bottling', bottle_count: 4, bottle_size: 750, bottle_size_unit: 'ml' },
    tilt('01', '10:00', 1.1), tilt('01', '15:00', 1.099), tilt('01', '22:00', 1.098), tilt('05', '22:00', 1.05),
  ];
  await p.goto(BASE + '/#/import');
  await p.waitForSelector('input[name=import-file]', { state: 'attached' });
  await p.locator('input[name=import-file]').setInputFiles({ name: 'Tilted journal 2026-04-01.csv', mimeType: 'text/csv', buffer: Buffer.from([head.join(','), ...rows.map(line)].join('\r\n')) });
  await p.waitForSelector('.import-form');
  ok(/5 gravity readings/.test(await tally()) && /1 step feeding/.test(await tally()), 'hydrometer readings and the step feed come in: ' + (await tally()));
  ok(/OG 1\.100/.test(await text('.import-summary')) && /1 in between is left out/.test(await text('.import-thinned')), 'the first hydrometer reading is the OG, and the rest of the day is left out');
  const jug = p.locator('.import-bottlings select').last();
  ok((await jug.inputValue()) === 'racked' && /1 racking/.test(await tally()) && /4 bottles to the Cellar/.test(await tally()), 'a 1 gal jug starts as Racked, off the Cellar');
  await jug.selectOption('bottles');
  ok(await until(async () => /5 bottles to the Cellar/.test(await tally()) && !/racking/.test(await tally())), 'and can be changed to bottles');
  await p.locator('.import-bottlings select').first().selectOption('racked');
  await jug.selectOption('racked');
  ok(await until(async () => /Aging, because/.test(await text('.import-form'))), 'with nothing bottled, the stage follows');
  await p.locator('.import-bottlings select').first().selectOption('bottles');
  await p.screenshot({ path: out + '/importbatch-bottlings.png', fullPage: true });
  await p.getByRole('button', { name: /^Import \d+ entries$/ }).click();
  await p.waitForSelector('.hero');
  const sections = () => text('.timeline-sections');
  ok(await until(async () => /Step feeding/.test(await sections()) && /Racked/.test(await sections()) && /Into 1 × 1 gal/.test(await sections())), 'the timeline has the step feeding and the racking');
  // 90 points, then the 40 fed: 17.1%.
  ok(/17\.1/.test(await page()), 'the ABV counts the step feed');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
