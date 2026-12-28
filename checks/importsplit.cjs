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
  ok(/Check 5 entries/.test(await check.innerText()) && /Same minute as a B7 entry/.test(await check.innerText()) && /No vessel named/.test(await check.innerText()) && /That day's other entries name C7/.test(await check.innerText()), 'the ones that name no vessel are listed, saying why');
  const dates = await check.locator('.import-bottling-note').allInnerTexts();
  ok(/^Mar 24/.test(dates[0]) && /^Feb 12/.test(dates[dates.length - 1]), 'the latest on top');
  ok(/Sorted by name \(8\)/.test(await text('.import-split-sorted')), 'the rest are sorted by name');
  ok((await p.locator('.import-bottlings:not(.import-split-check):not(.import-split-sorted) select').count()) === 2, 'the vessels are not listed as bottlings');
  await check.getByLabel(/^Part for .*Honey/).selectOption({ label: 'C7' });
  await p.getByLabel('Name of C7').fill('Oaked Meadow');
  await p.screenshot({ path: out + '/importsplit-batch.png', fullPage: true });

  const order = await p.locator('.import-form').evaluate((f) => [...f.querySelectorAll('h2, summary')].map((x) => x.textContent.replace(/\W*\d.*/, '')));
  ok(order.slice(-5).join() === 'Ingredients,Looks like a split,Sorted by name,Check,Show every entry', 'the entries to check are right above the timeline: ' + order.join());

  // From an entry to check to its place in the timeline, and back.
  const inView = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  const jump = check.getByRole('button', { name: /None|Note/ }).first();
  await jump.click();
  const here = p.locator('.import-entry-here');
  ok(await until(async () => /None are pasteurized/.test(await here.innerText()) && (await inView(here))), 'tapping one opens the timeline at that entry');
  await p.screenshot({ path: out + '/importsplit-jump.png' });
  await here.locator('select').selectOption({ label: 'A7' });
  await p.getByRole('button', { name: 'Back to Check' }).click();
  ok(await until(async () => (await here.count()) === 0 && (await inView(jump))), 'Back to Check goes back to it in the list');
  ok((await check.locator('.import-line').filter({ hasText: 'None are pasteurized' }).locator('select').evaluate((s) => s.selectedOptions[0].text)) === 'A7', 'with the part picked in the timeline');
  await check.locator('.import-line').filter({ hasText: 'None are pasteurized' }).locator('select').selectOption({ label: 'All parts' });
  const line = (t) => p.locator('.import-entry-row').filter({ hasText: t });
  ok((await line('Acid Blend').locator('.import-part-guess').innerText()).endsWith('C7') && (await line('A7 & C7').locator('.import-part-tag').innerText()).endsWith('A7 and C7') && (await line('A7 & C7').locator('.import-part-guess').count()) === 0, 'each later entry says its part, a guess outlined');
  const flow = (await p.locator('.import-timeline').innerText()).replace(/\s+/g, ' ');
  ok(/After the split.*Split into A7, B7 and C7 Feb 10, 2026.*Racked.*Before the split, shared by all parts.*Jan 5/.test(flow), 'the split is set apart from what came before and after');
  const days = await p.locator('.import-day-head').allInnerTexts();
  ok(/^Mar 24/.test(days[0]) && /^Jan 5/.test(days[days.length - 1]), 'every entry: the latest on top, as on a timeline');

  await sw.click();
  ok((await p.locator('.import-parts').count()) === 0 && (await p.locator('.import-bottlings select').count()) === 5 && (await p.locator('.import-split-band, .import-side, .import-timeline .import-part-tag').count()) === 0, 'switched off, it is one batch and its vessels are rackings');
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

  // In Simple there are no splits: they come in as one batch, and it says so.
  await p.goto(BASE + '/#/settings');
  await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Simple' }).click();
  await p.goto(BASE + '/#/import');
  await p.locator('input[name=import-file]').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: FILE });
  await p.waitForSelector('.import-batches');
  await p.getByRole('button', { name: /^(Uns|S)elect all$/ }).click();
  if (await p.getByRole('button', { name: 'Select all' }).count()) await p.getByRole('button', { name: 'Select all' }).click();
  ok(/2 batches look like they were split\. Each comes in as one batch\..*pick Advanced in Settings/.test(await text('.import-split-off')), 'in Simple, the list says splits come in as one batch');
  await p.screenshot({ path: out + '/importsplit-simple.png' });
  await row('Meadow Base').locator('a').click();
  ok(await until(async () => /This looks like a batch that was split/.test(await text('.import-split-off'))) && (await p.locator('.import-split').count()) === 0, 'and so does the batch');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
