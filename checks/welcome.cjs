const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// A first visit: the welcome asks Simple or Advanced, and offers the Get started checklist with the
// sample batches. The checklist ticks itself off as each step is done, says where to go, and when
// it's done offers to clear the sample data and goes for good; More starts it again. Someone with
// batches already goes straight in, in Advanced, with no welcome.
const fs = require('fs');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 6000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.__brewhiveWelcome = true; });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const list = p.getByRole('region', { name: 'Get started' });
  const step = (name) => list.locator('.checklist-item', { hasText: name });
  const ticked = async (name) => (await step(name).getAttribute('class')).includes('checklist-item-done');
  const progress = async () => Number(await list.getByRole('progressbar').getAttribute('aria-valuenow'));

  // The welcome
  await p.goto(BASE + '/');
  await p.getByRole('heading', { name: 'Welcome to BrewHive' }).waitFor();
  const modes = p.getByRole('radiogroup', { name: 'Mode' });
  ok((await modes.getByRole('radio', { name: /^Simple/ }).getAttribute('aria-checked')) === 'true', 'a first visit welcomes, with Simple picked');
  ok(await p.getByRole('checkbox', { name: /Show me around/ }).isChecked(), 'and Show me around ticked');
  ok((await p.getByRole('navigation', { name: 'Main' }).count()) === 0, 'with no tabs');
  await p.screenshot({ path: out + '/welcome.png' });
  await p.getByRole('button', { name: 'Start' }).click();
  await list.waitFor();
  ok((await p.locator('.shelf-item').count()) > 5, 'Start loads the sample batches');
  ok(/Get started · 0 of 6/.test(await text(list)), 'and the checklist: 0 of 6 (Simple)');
  await p.screenshot({ path: out + '/checklist.png' });
  await p.reload(); await list.waitFor();
  ok((await p.getByRole('heading', { name: 'Welcome to BrewHive' }).count()) === 0, 'the welcome shows once');

  // A hint says where, and goes there
  await step('Open Strawberry Sunrise').getByRole('button').click();
  ok(/Tap its carboy/.test(await text(list)), 'tapping a step gives a hint');
  await list.getByRole('link', { name: 'Go there' }).click(); await p.waitForSelector('.hero');
  ok(/Strawberry Sunrise/.test(await text(p.locator('.topbar, header').first())), 'Go there opens Strawberry Sunrise');

  // Doing the steps
  await p.getByRole('button', { name: 'Add entry' }).click();
  const sheet = p.getByRole('dialog').last(); await sheet.waitFor();
  await sheet.getByRole('radio', { name: 'Gravity reading', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Specific gravity' }).fill('1.095');
  await sheet.getByRole('button', { name: 'Save entry' }).click(); await sheet.waitFor({ state: 'detached' });
  await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Primary' }).click();
  ok(await until(async () => (await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Primary' }).getAttribute('aria-pressed')) === 'true'), 'moved to Primary');
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: 'Add reminder' }).first().click();
  const rem = p.getByRole('dialog').last(); await rem.waitFor();
  await rem.getByRole('button', { name: 'Add reminder' }).click(); await rem.waitFor({ state: 'detached' });
  await p.goto(BASE + '/'); await list.waitFor();
  ok(await until(async () => (await ticked('Open Strawberry Sunrise')) && (await ticked('Log a gravity reading')) && (await ticked('Set a reminder'))), 'opening it, a reading and a reminder tick themselves off: ' + await text(list));
  ok(await until(async () => await ticked('Move Strawberry Sunrise to Primary')), 'and moving it to Primary');
  ok((await progress()) === 4, '4 of 6');

  // Advanced adds two steps
  const pickMode = async (name) => {
    await p.goto(BASE + '/#/more'); await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name }).click();
    await until(async () => (await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name }).getAttribute('aria-pressed')) === 'true');
  };
  await pickMode('Advanced');
  await p.goto(BASE + '/'); await list.waitFor();
  ok(await until(async () => /4 of 8/.test(await text(list))), 'Advanced adds a nutrient dose and a stock purchase: 4 of 8');
  await pickMode('Simple');
  ok(/The checklist is at the top of Batches/.test(await text(p.locator('section', { has: p.getByRole('heading', { name: 'Get started' }) }))), 'More says where the checklist is');

  // The rest, done by hand in the data (a photo and a bottling are checked elsewhere)
  await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const now = new Date().toISOString();
    await new Promise((r) => {
      const tx = db.transaction(['photos', 'cellar'], 'readwrite');
      tx.objectStore('photos').put({ id: 'tour-photo', createdAt: now, updatedAt: now, deletedAt: null, batchId: null, eventId: null, cellarId: null, recipeId: null, width: 1, height: 1, bytes: 10, quality: 'standard', caption: '', takenAt: now.slice(0, 16) });
      tx.objectStore('cellar').put({ id: 'tour-cellar', createdAt: now, updatedAt: now, deletedAt: null, batchId: null, name: 'Tour bottles', count: 1 });
      tx.oncomplete = r;
    });
    db.close();
  });
  await p.goto(BASE + '/#/more'); await p.goto(BASE + '/'); await list.waitFor();
  ok(await until(async () => /You're all set/.test(await text(list))), "all done: You're all set");
  ok((await list.getByRole('button', { name: 'Clear the sample data' }).count()) === 1, 'offering to clear the sample data');

  // Clear the sample data: the samples go, yours stay, and the checklist goes for good
  await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const now = new Date().toISOString();
    await new Promise((r) => { const tx = db.transaction('batches', 'readwrite'); tx.objectStore('batches').put({ id: 'mine', name: 'My First Mead', status: 'planned', startDate: now.slice(0, 10), createdAt: now, updatedAt: now, deletedAt: null, ingredients: [], og: null, fg: null, volumeL: null, targetOG: null, targetFG: null, notes: '', icon: 'honey', extraIcons: [], color: '#e8a33a', rating: null, beverageType: 'mead', style: '' }); tx.oncomplete = r; });
    db.close();
  });
  await p.reload(); await list.waitFor();
  await list.getByRole('button', { name: 'Clear the sample data' }).click();
  await p.getByRole('dialog', { name: 'Clear the sample data?' }).getByRole('button', { name: 'Clear the sample data' }).click();
  ok(await until(async () => (await list.count()) === 0), 'the checklist goes');
  ok(await until(async () => (await p.locator('.shelf-item').evaluateAll((l) => l.map((x) => x.textContent.trim()).filter(Boolean))).join('|') === 'My First MeadPlanned', 10000), 'the samples go, and your own batch stays: ' + (await p.locator('.shelf-item').allTextContents()).join(' | ') + ' / ' + (await p.locator('main').textContent()).slice(0, 200));
  await p.goto(BASE + '/#/recipes');
  ok(await until(async () => (await p.locator('.shelf-item').count()) === 0), 'sample recipes go too');
  await p.goto(BASE + '/#/ingredients'); await p.waitForSelector('.library-list');
  ok((await p.locator('.library-row').count()) > 50, 'the ingredient library stays');

  // More starts it again, with the samples
  await p.goto(BASE + '/#/more');
  ok((await p.getByRole('button', { name: 'Clear the sample data' }).count()) === 0, 'More: no samples to clear');
  await p.getByRole('button', { name: 'Restart the checklist' }).click();
  ok(await until(async () => (await p.getByRole('link', { name: 'Open the checklist' }).count()) === 1, 10000), 'Restart the checklist: More says it is on');
  await p.goto(BASE + '/'); await list.waitFor();
  ok(/0 of 6/.test(await text(list)) && (await p.locator('.shelf-item').count()) > 5, 'Restart the checklist brings it back, 0 of 6, with the samples');
  await list.getByRole('button', { name: 'Close the checklist' }).click();
  ok(await until(async () => (await list.count()) === 0), 'closing it removes it');
  await p.reload(); await p.waitForSelector('.shelf-item');
  ok((await list.count()) === 0, 'for good');

  // Someone with batches already: no welcome, Advanced
  const p2 = await ctx.newPage();
  await p2.goto(BASE + '/'); // same browser: has data now
  await p2.waitForSelector('.shelf-item');
  ok((await p2.getByRole('heading', { name: 'Welcome to BrewHive' }).count()) === 0, 'with batches already, no welcome');
  const fresh = await b.newContext({ viewport: { width: 390, height: 844 } });
  await fresh.addInitScript(() => { window.__brewhiveWelcome = true; });
  const p3 = await fresh.newPage();
  await p3.goto(BASE + '/'); await p3.getByRole('heading', { name: 'Welcome to BrewHive' }).waitFor();
  await p3.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: /^Advanced/ }).click();
  await p3.getByRole('checkbox', { name: /Show me around/ }).uncheck();
  await p3.getByRole('button', { name: 'Start' }).click();
  ok(await until(async () => (await p3.getByRole('button', { name: 'Load sample data' }).count()) === 1), 'no tour: an empty shelf');
  await p3.goto(BASE + '/#/more');
  ok((await p3.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Advanced' }).getAttribute('aria-pressed')) === 'true', 'in the mode picked');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
