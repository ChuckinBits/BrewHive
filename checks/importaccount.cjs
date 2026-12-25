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
  ok((await left.count()) === 2 && /5 of 5 bottles go in the Cellar/.test(await total()), 'each size starts with every bottle still there');
  await p.getByRole('button', { name: 'None left' }).click();
  ok(/0 of 5/.test(await total()) && (await left.first().getByRole('button', { name: 'One fewer' }).isDisabled()), 'None left takes them all to 0, and no lower');
  await p.getByRole('button', { name: 'All left' }).click();
  ok(/5 of 5/.test(await total()) && (await left.first().getByRole('button', { name: 'One more' }).isDisabled()), 'All left puts them back, and no higher');
  await left.first().getByRole('button', { name: 'One fewer' }).click();
  await left.first().getByRole('button', { name: 'One fewer' }).click();
  ok(/3 of 5/.test(await total()) && /3 bottles to the Cellar/.test(await tally()), 'two gone: the totals follow');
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
  ok(/Imported 2 batches/.test(await text('.toast')), 'it goes to your batches, saying how many came in');
  ok(await until(async () => (await p.getByText('Orchard Cyser').count()) > 0) && (await p.getByText('Just an idea').count()) === 0, 'the ticked ones, not the other');

  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => /3 bottles/.test(await p.locator('main').innerText())), 'only the bottles left are in the Cellar');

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
  ok(/left out of the Cellar/.test(await total()) && (await left.count()) === 0, 'and a batch says so, with nothing to count');
  await p.getByRole('button', { name: 'Cancel' }).click();
  await p.waitForSelector('.import-batches');
  await p.getByRole('button', { name: 'Import 3 batches' }).click();
  await p.waitForSelector('.shelf-item');
  await p.goto(BASE + '/#/cellar');
  await p.waitForTimeout(500);
  ok((await p.getByText('Heather Traditional').count()) === 0, 'the Cellar has none of them');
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
