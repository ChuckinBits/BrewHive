// Importing batches that were split into several vessels in MeadCorner: a split its notes name starts on, with
// entries sorted by vessel and the unclear ones to check; one with no names starts off. Lists run latest first.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const out = process.argv[2] || '.';
const FILE = fs.readFileSync(path.join(__dirname, '../src/lib/fixtures/meadcorner-splits.json'));
const ok = (cond, msg) => { console.log((cond ? 'ok  ' : 'FAILED: ') + msg); if (!cond) process.exitCode = 1; };
const until = async (test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 80))) if (await test().catch(() => false)) return true; return false; };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const text = (sel) => p.locator(sel).first().innerText();
  const row = (name) => p.locator('.import-batch').filter({ hasText: name });
  await p.goto(BASE + '/#/import');
  await p.waitForSelector('input[name=import-file]', { state: 'attached' });
  await p.locator('input[name=import-file]').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: FILE });
  await p.waitForSelector('.import-batches');
  ok(/Splits into A7, B7 and C7/.test(await row('Meadow Base').innerText()), 'the list says how a batch splits');
  ok(!/Splits/.test(await row('Hilltop Session').innerText()), 'not one that is only a guess');

  await row('Meadow Base').locator('a').click();
  await p.waitForSelector('.import-split');
  const sw = p.getByRole('switch', { name: 'Import as a split' });
  ok(/Looks like a split/.test(await text('.import-split')) && (await sw.getAttribute('aria-checked')) === 'true', 'vessels named in the notes: it starts on');
  ok((await p.getByLabel('Name of A7').inputValue()) === 'A7 Fern Hollow Mead' && (await p.getByLabel('Name of C7').inputValue()) === 'Meadow Base C7', 'each part has a name');
  ok(/1 gal · 3 entries, 2 for all · Bottled/.test(await text('.import-parts li')), 'with its size, entries and stage: ' + (await text('.import-parts li')));
  const check = p.locator('.import-split-check');
  ok(/Check 4 entries/.test(await check.innerText()) && /Same minute as a B7 entry/.test(await check.innerText()) && /No vessel named/.test(await check.innerText()), 'the ones that name no vessel are listed, saying why');
  const dates = await check.locator('.import-bottling-note').allInnerTexts();
  ok(/^Mar 10/.test(dates[0]) && /^Feb 12/.test(dates[dates.length - 1]), 'the latest on top');
  ok(/Sorted by name \(7\)/.test(await text('.import-split-sorted')), 'the rest are sorted by name');
  ok((await p.locator('.import-bottlings:not(.import-split-check):not(.import-split-sorted) select').count()) === 2, 'the vessels are not listed as bottlings');
  await check.getByLabel(/^Part for .*Honey/).selectOption({ label: 'C7' });
  await p.getByLabel('Name of C7').fill('Oaked Meadow');
  await p.screenshot({ path: out + '/importsplit-batch.png', fullPage: true });

  await p.getByText('Show every entry').click();
  const days = await p.locator('.import-day-head').allInnerTexts();
  ok(/^Mar 20/.test(days[0]) && /^Jan 5/.test(days[days.length - 1]), 'every entry: the latest on top, as on a timeline');

  await sw.click();
  ok((await p.locator('.import-parts').count()) === 0 && (await p.locator('.import-bottlings select').count()) === 5, 'switched off, it is one batch and its vessels are rackings');
  await sw.click();
  ok((await p.getByLabel('Name of C7').inputValue()) === 'Oaked Meadow', 'switched on again, the changes are still there');
  await p.getByRole('button', { name: 'Done' }).click();

  await row('Hilltop Session').locator('a').click();
  await p.waitForSelector('.import-split');
  ok(/Could be a split/.test(await text('.import-split')) && (await sw.getAttribute('aria-checked')) === 'false', 'vessels with no names: it starts off');
  await p.getByRole('button', { name: 'Cancel' }).click();

  await p.getByRole('button', { name: 'Import 2 batches' }).click();
  await p.waitForSelector('.shelf-item');
  await p.getByRole('button', { name: /^All/ }).click();
  ok(await until(async () => (await p.getByText('Oaked Meadow').count()) > 0 && (await p.getByText('B7 Bramble Bay Mead').count()) > 0), 'the parts are batches of their own');
  await p.getByText('Oaked Meadow').first().click();
  await p.waitForSelector('.timeline');
  const page = await p.locator('main').innerText();
  ok(/Meadow Base/.test(page) && /Racked/.test(page) && /Racked onto oak/.test(page), 'a part shows the batch it came from, and its history');
  ok(/6 oz/.test(page) && !/After sweetening/i.test(page), 'and only its own entries since');
  await p.screenshot({ path: out + '/importsplit-part.png', fullPage: true });
  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => /10 bottles/.test(await p.locator('main').innerText())), 'bottles are in the Cellar');
  await p.locator('.toast-btn').click();
  await p.goto(BASE + '/#/');
  ok(await until(async () => (await p.locator('.shelf-item').count()) === 0), 'Undo takes the batch and its parts back out');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
