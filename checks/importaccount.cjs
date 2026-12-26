// Importing a whole MeadCorner account from its JSON export: the list of batches, checking and changing one,
// a batch you already have, leaving bottles out of the Cellar, and Undo.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const out = process.argv[2] || '.';
const FILE = fs.readFileSync(path.join(__dirname, '../src/lib/fixtures/meadcorner-account.json'));
const ok = (cond, msg) => { console.log((cond ? 'ok  ' : 'FAILED: ') + msg); if (!cond) process.exitCode = 1; };
const until = async (test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 80))) if (await test().catch(() => false)) return true; return false; };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const text = (sel) => p.locator(sel).first().innerText();
  const tally = () => text('.import-tally');
  const choose = async (buffer = FILE) => {
    await p.goto(BASE + '/#/import');
    await p.waitForSelector('input[name=import-file]', { state: 'attached' });
    await p.locator('input[name=import-file]').setInputFiles({ name: 'meadcorner-export.json', mimeType: 'application/json', buffer });
  };

  await choose(Buffer.from('{"name":"not an account"}'));
  ok(await until(async () => /isn't a MeadCorner account export/.test(await text('.import-error'))), 'a JSON file that is not an account is refused');

  await choose();
  await p.waitForSelector('.import-batches');
  ok((await p.locator('.import-batch').count()) === 3 && (await p.locator('.import-batch input:checked').count()) === 3, 'every batch is listed and ticked');
  const row = (name) => p.locator('.import-batch').filter({ hasText: name });
  ok(/4 L · 17\.1% · Bottled/.test(await row('Heather Traditional').innerText()), 'with its volume, ABV and stage: ' + (await row('Heather Traditional').innerText()));
  ok(/3 batches/.test(await tally()) && /4 bottles to the Cellar/.test(await tally()) && /1 reminder/.test(await tally()) && /1 photo: caption only/.test(await tally()), 'what will be imported: ' + (await tally()));
  ok(await until(async () => /2 ingredients for your list/.test(await tally())), 'and only the ingredients you do not have');
  await p.screenshot({ path: out + '/importaccount-list.png', fullPage: true });

  // Checking a batch, and changing it.
  await row('Heather Traditional').locator('a').click();
  await p.waitForSelector('.import-bottlings');
  ok((await p.locator('.unit-input input').inputValue()) === '4', 'the volume is filled in');
  await p.locator('.import-form input[type=text]').first().fill('Moorland');
  await p.locator('.import-bottlings select').last().selectOption('bottles');
  const left = p.locator('.import-left');
  const total = () => text('.import-bottles-total');
  ok((await left.count()) === 2 && (await p.locator('.import-went').count()) === 0 && /5 of 5 bottles go in the Cellar/.test(await total()), 'each size starts with every bottle still there');
  await p.getByRole('button', { name: 'None left' }).click();
  ok(/0 of 5/.test(await total()) && (await left.first().getByRole('button', { name: 'One fewer' }).isDisabled()), 'None left takes them all to 0, and no lower');
  await p.getByRole('button', { name: 'All left' }).click();
  ok(/5 of 5/.test(await total()) && (await left.first().getByRole('button', { name: 'One more' }).isDisabled()), 'All left puts them back, and no higher');
  await left.first().getByRole('button', { name: 'One fewer' }).click();
  await left.first().getByRole('button', { name: 'One fewer' }).click();
  ok(/3 of 5/.test(await total()) && /3 bottles to the Cellar/.test(await tally()), 'two gone: the totals follow');
  // Where the two that are gone went.
  const went = p.locator('.import-went');
  const row2 = (label) => went.locator('.import-left').filter({ hasText: label });
  ok(/Where did the 2 go/.test(await went.innerText()) && /2 not said/.test(await went.innerText()), 'and it asks where they went');
  await row2('Gifted').getByRole('button', { name: 'One more' }).click();
  ok(await until(async () => /1 not said/.test(await went.innerText())), 'one gifted, one not said');
  await row2('Drank').getByRole('button', { name: 'One more' }).click();
  ok(await until(async () => !/not said/.test(await went.innerText())) && (await row2('Competition').getByRole('button', { name: 'One more' }).isDisabled()), 'and no more than are gone');
  await row2('Drank').getByRole('button', { name: 'One fewer' }).click();
  await p.screenshot({ path: out + '/importaccount-batch.png', fullPage: true });
  await p.getByRole('button', { name: 'Done' }).click();
  await p.waitForSelector('.import-batches');
  ok((await row('Moorland').count()) === 1 && /3 bottles to the Cellar/.test(await tally()) && /3 of 5 bottles left/.test(await row('Moorland').innerText()), 'Done keeps the changes, in the list and the totals');
  await row('Moorland').locator('a').click();
  await p.waitForSelector('.import-bottlings');
  ok((await p.locator('.import-form input[type=text]').first().inputValue()) === 'Moorland' && /3 of 5/.test(await total()), 'and they are there when it is opened again');
  await p.locator('.import-form input[type=text]').first().fill('Never kept');
  await p.getByRole('button', { name: 'Cancel' }).click();
  await p.waitForSelector('.import-batches');
  ok((await row('Moorland').count()) === 1, 'Cancel leaves the batch as it was');

  // Import two of the three.
  await row('Just an idea').locator('input').uncheck();
  await p.getByRole('button', { name: 'Import 2 batches' }).click();
  await p.waitForSelector('.shelf-item');
  await p.waitForSelector('.shelf-item');
  ok(/Imported 2 batches/.test(await text('.toast')), 'it goes to your batches, saying how many came in');
  ok(await until(async () => (await p.getByText('Orchard Cyser').count()) > 0) && (await p.getByText('Just an idea').count()) === 0, 'the ticked ones, not the other');

  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => /3 bottles/.test(await p.locator('main').innerText())), 'only the bottles left are in the Cellar');

  // The ones that are gone count as filled, and where they went under All time only.
  await p.goto(BASE + '/#/statistics');
  ok(await until(async () => /5\s*Bottles filled/i.test(await p.locator('main').innerText()) && /0 drank, 1 gifted, 0 in competitions/.test(await p.locator('main').innerText())), 'Statistics counts every bottle filled, and the gift');
  await p.goto(BASE + '/#/cellar-stats');
  ok(await until(async () => /2 bottles have left the cellar/.test(await p.locator('main').innerText()) && /1 of them doesn't say where/.test(await p.locator('main').innerText()) && /count under All time/.test(await p.locator('main').innerText())), 'the cellar stats say they have no date');
  await p.screenshot({ path: out + '/importaccount-stats.png', fullPage: true });

  // Editing the bottling starts from every bottle filled, gone or not.
  await p.goto(BASE + '/#/');
  await p.waitForSelector('.shelf-item');
  await p.getByRole('button', { name: /^All/ }).click();
  await p.getByRole('link', { name: /Moorland/ }).first().click();
  await p.locator('.timeline-entry').filter({ hasText: '4 × 750 mL' }).first().click();
  ok(await until(async () => (await p.locator('.sheet input[inputmode=numeric]').first().inputValue()) === '4'), 'editing the bottling keeps the full count');
  await p.keyboard.press('Escape');

  // Undo.
  await p.locator('.toast-btn').click();
  await p.goto(BASE + '/#/');
  ok(await until(async () => (await p.locator('.shelf-item').count()) === 0), 'Undo takes them all back out');
  await p.goto(BASE + '/#/ingredients');
  await p.waitForSelector('main input');
  ok((await p.getByText('Heather Honey').count()) === 0, 'and the ingredients it added');

  // Import with the bottles gone.
  await choose();
  await p.waitForSelector('.import-batches');
  await p.getByRole('switch', { name: 'Add bottles to the Cellar' }).click();
  ok(await until(async () => !/Cellar/.test(await tally())), 'bottles can be left out');
  await row('Heather Traditional').locator('a').click();
  ok(/None are left in the Cellar/.test(await total()) && (await left.count()) === 0, 'and a batch says so, with nothing to count');
  await p.getByRole('button', { name: 'Cancel' }).click();
  await p.waitForSelector('.import-batches');
  await p.getByRole('button', { name: 'Import 3 batches' }).click();
  await p.waitForSelector('.shelf-item');
  await p.waitForSelector('.shelf-item');
  await p.goto(BASE + '/#/cellar');
  await p.waitForTimeout(500);
  ok((await p.getByText('Heather Traditional').count()) === 0, 'the Cellar has none of them');
  await p.getByRole('button', { name: /^Empty/ }).click();
  ok(await until(async () => (await p.getByText('Heather Traditional').count()) > 0), 'except under Empty');
  await p.getByText('Heather Traditional').first().click();
  await p.getByRole('button', { name: 'Edit 4 bottles gone, no date' }).click();
  ok((await p.locator('.sheet input[type=date]').inputValue()) === '' && (await p.locator('.sheet .segment-on').count()) === 0, 'they open with no date, and nothing said');
  await p.getByRole('button', { name: 'Gifted', exact: true }).click();
  await p.getByPlaceholder('Name').fill('Robin');
  await p.getByRole('button', { name: 'Save changes' }).click();
  ok(await until(async () => /Gifted 4 bottles to Robin\s*No date/.test(await text('.timeline'))), 'who got them can be added, still with no date');
  ok(await until(async () => /Pour updated/.test(await text('.toast'))) && (await p.getByText('Archive the batch?').count()) === 0, 'without asking to archive the batch, as no bottle left just now');
  await p.goto(BASE + '/#/reminders');
  ok(await until(async () => (await p.getByText('Taste it again').count()) > 0), 'the reminder still to do came in');
  await p.goto(BASE + '/#/ingredients');
  ok(await until(async () => (await p.getByText('Heather Honey').count()) > 0), 'your own ingredient is on your list');

  await choose();
  await p.waitForSelector('.import-batches');
  ok(await until(async () => (await p.locator('.import-chip').count()) === 3) && (await p.locator('.import-batch input:checked').count()) === 0, 'batches you already have say so, and start unticked');
  ok(await p.getByRole('button', { name: 'Import 0 batches' }).isDisabled(), 'with none ticked there is nothing to import');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
