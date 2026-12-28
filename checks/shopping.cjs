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
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// The shopping list: your own items, what batches are short of and what's low or out (added by
// itself), buying from it, hiding, the badges beside it in More, Copy and Print.
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const sheet = () => p.getByRole('dialog').last();
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const open = async (hash) => { await p.goto(BASE + '/' + hash); await p.waitForTimeout(500); };
  const section = (name) => p.getByRole('region', { name });
  const names = async (name) => (await section(name).locator('.shop-name').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
  const badges = async () => {
    const link = p.locator('.more-link', { hasText: 'Shopping list' });
    // Read as they are now: a badge that isn't there is '', not something to wait for
    const badge = async (selector) => (await link.locator(selector).allTextContents()).join(' ').trim();
    return { urgent: await badge('.shop-badge:not(.shop-badge-low)'), low: await badge('.shop-badge-low') };
  };
  const ingredientPage = async (name) => { await open('#/ingredients'); await p.locator('.library-row', { has: p.locator('.library-name', { hasText: new RegExp('^' + name + '$') }) }).click(); await p.getByRole('region', { name: 'Stock' }).waitFor(); };

  // 1. Empty: an invitation, no badges, and your own items
  await open('#/more');
  ok((await p.locator('.more-link', { hasText: 'Shopping list' }).count()) === 1, 'More has Shopping list');
  ok((await p.locator('.shop-badge').count()) === 0, 'no badges while there is nothing to buy');
  ok((await p.locator('.tabbar .shop-badge').count()) === 0, 'never a badge on the More tab');
  await open('#/shopping');
  ok(/Your shopping list/.test(await text(p.locator('.empty'))), 'an empty list says what it is for');
  const gearRecords = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('equipment').objectStore('equipment').getAll(); q.onsuccess = () => { res(q.result.filter((e) => !e.deletedAt).map((e) => ({ name: e.name, kind: e.kind, quantity: e.quantity ?? 1 }))); r.result.close(); }; }; }));
  const addItem = async (type, fill) => {
    await p.getByRole('button', { name: 'Add item' }).click();
    if (type !== 'Ingredient') await sheet().getByRole('group', { name: 'What it is' }).getByRole('button', { name: type }).click();
    await fill(sheet());
    await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  };

  // Other: a name and how many; ticking just crosses it out
  await p.getByRole('button', { name: 'Add item' }).click();
  ok((await sheet().getByRole('group', { name: 'What it is' }).getByRole('button', { name: 'Ingredient' }).getAttribute('aria-pressed')) === 'true', 'Add item starts at Ingredient, with Gear and Other beside it');
  await sheet().getByRole('group', { name: 'What it is' }).getByRole('button', { name: 'Other' }).click();
  await sheet().getByRole('button', { name: 'Add', exact: true }).click();
  ok(await until(async () => /Enter what to buy/.test(await text(sheet().getByRole('alert')))), 'an item needs a name');
  await sheet().getByLabel('Item').fill('Sanitizer'); await sheet().getByLabel('How many (optional)').fill('2'); await sheet().getByLabel('Note (optional)').fill('Star San');
  ok((await p.locator('datalist').count()) === 0, 'no browser drop-down list');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await names('Added by you')).join() === 'Sanitizer · 2'), 'other: Sanitizer · 2');
  await p.getByRole('checkbox', { name: 'Tick off Sanitizer' }).click();
  ok(await until(async () => (await p.locator('.shop-done').count()) === 1) && (await p.getByRole('dialog').count()) === 0, 'ticking other crosses it out, with nothing to ask');
  await p.getByRole('button', { name: 'Clear 1 ticked item' }).click(); await sheet().getByRole('button', { name: 'Clear' }).click();
  ok(await until(async () => (await p.locator('.empty').count()) === 1), 'Clear ticked items takes it off');

  // Ingredient: the ingredient picker with chips; ticking asks what you bought and adds it to stock
  await p.getByRole('button', { name: 'Add item' }).click();
  await sheet().getByRole('combobox', { name: 'Ingredient' }).fill('Go-F');
  ok((await sheet().locator('.picker .chip').count()) > 2, 'the ingredient picker, with its category chips');
  await sheet().getByRole('option', { name: /Go-Ferm/ }).getByRole('button').click();
  await sheet().getByLabel('Quantity').fill('3'); await sheet().getByLabel('Unit').first().selectOption('oz');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await names('Added by you')).join() === 'Go-Ferm · 3 oz'), 'ingredient: Go-Ferm · 3 oz');
  await p.getByRole('checkbox', { name: 'Tick off Go-Ferm' }).click();
  ok(await until(async () => (await sheet().locator('h2').first().textContent()) === 'Bought Go-Ferm?'), 'ticking an ingredient asks: Bought Go-Ferm?');
  ok((await sheet().getByLabel('Amount bought').inputValue()) === '3' && (await sheet().getByLabel('Unit').inputValue()) === 'oz', 'starting at 3 oz');
  await sheet().getByLabel(/^Price paid/).fill('12'); await sheet().getByRole('button', { name: 'Add purchase' }).click();
  ok(await until(async () => (await p.locator('.shop-done', { hasText: 'Go-Ferm' }).count()) === 1), 'then it is ticked off');
  await ingredientPage('Go-Ferm');
  ok(await until(async () => (await text(p.locator('.stock-big'))) === '3 oz on hand'), 'and Go-Ferm has 3 oz on hand');
  await open('#/shopping');

  // Gear, new: ticking asks how many, and adds it to your equipment
  await addItem('Gear', async (d) => { await d.getByRole('combobox', { name: 'Gear' }).fill('Airlocks'); await d.getByLabel('How many (optional)').fill('2'); });
  await p.getByRole('checkbox', { name: 'Tick off Airlocks' }).click();
  ok(await until(async () => (await sheet().locator('h2').first().textContent()) === 'Bought Airlocks?'), 'ticking gear asks: Bought Airlocks?');
  ok((await sheet().getByLabel('How many').inputValue()) === '2' && (await sheet().getByRole('checkbox', { name: 'Add it to your equipment' }).isChecked()), 'how many (2), and Add it to your equipment, ticked');
  ok((await text(sheet().locator('.stock-preview'))) === 'Adds Airlocks to your equipment.', 'new gear: Adds Airlocks to your equipment');
  await sheet().getByRole('button', { name: 'Add to equipment' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => JSON.stringify(await gearRecords()) === JSON.stringify([{ name: 'Airlocks', kind: 'gear', quantity: 2 }])), 'your equipment now has 2 airlocks');

  // Gear you have: picked from your equipment, its count goes up
  await addItem('Gear', async (d) => { await d.getByRole('combobox', { name: 'Gear' }).click(); await d.getByRole('option', { name: /Airlocks/ }).getByRole('button').click(); await d.getByLabel('How many (optional)').fill('3'); });
  await p.locator('.shop-row:not(.shop-done)').getByRole('checkbox', { name: 'Tick off Airlocks' }).click();
  ok(await until(async () => (await text(sheet().locator('.stock-preview'))) === "Airlocks: you'll have 5."), "more of gear you have: Airlocks: you'll have 5");
  ok((await sheet().getByRole('group', { name: 'Price for' }).count()) === 1, 'several: the price can be Each or Total');
  ok((await sheet().getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Total' }).getAttribute('aria-pressed')) === 'true', 'the total by default');
  await sheet().getByLabel('Price', { exact: true }).fill('9'); await sheet().getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Each' }).click();
  ok(await until(async () => (await sheet().getByLabel('Price', { exact: true }).inputValue()) === '9' && /\$27\.00 in all\./.test(await text(sheet()))), 'switching to Each keeps the 9 as typed: $27.00 in all');
  await sheet().getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Total' }).click();
  await sheet().getByLabel('Price', { exact: true }).fill('15');
  ok(await until(async () => /\$5\.00 each\./.test(await text(sheet()))), 'a total of $15 is $5.00 each');
  await sheet().getByRole('button', { name: 'Add to equipment' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await gearRecords()).find((g) => g.name === 'Airlocks')?.quantity === 5), 'and it is 5');
  ok((await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('equipment').objectStore('equipment').getAll(); q.onsuccess = () => { res(q.result.find((e) => e.name === 'Airlocks')?.price); r.result.close(); }; }; }))) === 5, 'its price is saved each: $5.00');

  // Unticking Add it to your equipment just ticks it off
  await addItem('Gear', async (d) => { await d.getByRole('combobox', { name: 'Gear' }).fill('Spare bung'); });
  await p.getByRole('checkbox', { name: 'Tick off Spare bung' }).click();
  await sheet().getByRole('checkbox', { name: 'Add it to your equipment' }).uncheck();
  await sheet().getByRole('button', { name: 'Tick off' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.shop-done', { hasText: 'Spare bung' }).count()) === 1) && (await gearRecords()).length === 1, 'unticked: it is ticked off, and your equipment is unchanged');
  await p.getByRole('button', { name: /^Clear \d ticked items?$/ }).click(); await sheet().getByRole('button', { name: 'Clear' }).click();
  ok(await until(async () => (await p.locator('.empty').count()) === 1), 'all cleared');

  // 2. Sample data: short for batches, and the badges
  await open('#/settings'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(900);
  await open('#/more');
  ok(await until(async () => JSON.stringify(await badges()) === JSON.stringify({ urgent: '2', low: '' })), 'More shows a red 2 (two short for batches) and no yellow');
  await ingredientPage('Lalvin 71B');
  await p.getByRole('button', { name: 'Count stock' }).click(); await sheet().getByLabel('Amount you have').fill('1');
  await sheet().getByRole('button', { name: 'Save count' }).click(); await sheet().waitFor({ state: 'detached' });
  await open('#/more');
  ok(await until(async () => JSON.stringify(await badges()) === JSON.stringify({ urgent: '2', low: '1' })), 'with Lalvin 71B low, a small yellow 1 sits behind the red 2');
  await p.locator('.more-link', { hasText: 'Shopping list' }).screenshot({ path: out + '/shopping-badges.png' });

  await open('#/shopping');
  ok(await until(async () => (await names('Needed for batches')).join('|') === 'Clover honey · 3 lb|Oak cubes · 0.5 oz'), 'needed for batches: Clover honey 3 lb, Oak cubes 0.5 oz');
  ok((await text(section('Needed for batches').locator('.shop-why').first())) === '3 lb short for Strawberry Sunrise · you have 9 lb', 'with why: 3 lb short for Strawberry Sunrise');
  ok((await names('Low or out')).join() === 'Lalvin 71BLow', 'low or out: Lalvin 71B, Low');
  ok((await names('Added by you')).join() === 'Campden tablets · 1', 'and the sample item of your own');
  await p.locator('.shop-text', { hasText: 'Campden tablets' }).click();
  ok(await until(async () => (await sheet().getByRole('group', { name: 'What it is' }).getByRole('button', { name: 'Ingredient' }).getAttribute('aria-pressed')) === 'true' && (await sheet().getByRole('button', { name: 'Edit Campden tablets' }).count()) === 1), 'the sample Campden tablets is an ingredient, linked to the starter');
  await sheet().getByRole('button', { name: 'Close' }).click();
  await p.screenshot({ path: out + '/shopping-list.png', fullPage: true });

  // 3. Copy and Print
  await p.getByRole('button', { name: 'Copy list' }).click();
  const copied = await until(async () => { const t = await p.evaluate(() => navigator.clipboard.readText()).catch(() => ''); return t.includes('Needed for batches') ? t : ''; });
  ok(/- Clover honey, 3 lb \(for Strawberry Sunrise\)/.test(copied) && /- Lalvin 71B \(low, 1 packet left\)/.test(copied) && /- Campden tablets, 1 \(For the next cider\)/.test(copied), 'Copy list puts it on the clipboard as text');
  await p.emulateMedia({ media: 'print' });
  ok((await p.locator('.print-title').isVisible()) && !(await p.locator('.tabbar').isVisible()) && !(await p.getByRole('button', { name: 'Add item' }).isVisible()), 'printed: a title and the list, no buttons or tabs');
  ok((await p.locator('.print-blanks .shop-row').count()) === 4 && (await p.locator('.print-blanks').isVisible()), 'with blank lines to write on');
  await p.screenshot({ path: out + '/shopping-print.png', fullPage: true });
  await p.emulateMedia({ media: 'screen' });

  // 4. The ingredient page and the batch say so
  await ingredientPage('Oak cubes');
  ok(await until(async () => (await p.getByRole('link', { name: 'On your shopping list' }).count()) === 1), 'Oak cubes: On your shopping list');
  await open('#/'); await p.getByRole('link', { name: /^Strawberry Sunrise/ }).first().click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.locator('.shop-link', { hasText: '1 ingredient short' }).count()) === 1), 'Strawberry Sunrise links to the list: 1 ingredient short');
  const batchUrl = p.url();
  await p.locator('.shop-link', { hasText: '1 ingredient short' }).click(); await p.waitForSelector('.shop-list');
  await p.locator('.shop-row', { hasText: 'Clover honey' }).locator('.shop-text').click(); await p.waitForSelector('.stock-big');
  await p.getByRole('link', { name: 'Back' }).click();
  ok(await until(async () => /#\/shopping/.test(p.url()) && (await p.locator('.shop-list').count()) > 0), 'Back from an ingredient opened from the list goes to the list');
  await p.getByRole('link', { name: 'Back' }).click();
  ok(await until(async () => p.url() === batchUrl), 'and Back from the list goes to the batch it was opened from');
  await ingredientPage('Wildflower honey');
  await p.getByRole('button', { name: '+ Add to shopping list' }).click();
  ok(await until(async () => (await p.getByRole('link', { name: 'On your shopping list' }).count()) === 1), 'an untracked ingredient can be added, then says it is on the list');

  // 5. Buying from the list logs the purchase, and it comes off
  await open('#/shopping');
  await p.getByRole('button', { name: 'Bought Clover honey' }).click();
  ok(await until(async () => (await sheet().getByLabel('Amount bought').inputValue()) === '3' && (await sheet().getByLabel('Unit').inputValue()) === 'lb'), 'Bought starts at what is short: 3 lb');
  await sheet().getByLabel('Amount bought').fill('12'); await sheet().getByLabel(/^Price paid/).fill('24');
  await sheet().getByRole('button', { name: 'Add purchase' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await names('Needed for batches')).join() === 'Oak cubes · 0.5 oz'), 'bought: Clover honey comes off the list');
  await ingredientPage('Clover honey');
  ok(await until(async () => (await text(p.locator('.stock-big'))) === '21 lb on hand'), 'and its stock is 21 lb');

  // 6. Hiding: until it changes, and Unhide
  await open('#/shopping');
  await p.getByRole('button', { name: 'Hide Oak cubes' }).click();
  ok(await until(async () => (await section('Needed for batches').count()) === 0), 'hidden: Oak cubes comes off');
  await p.getByRole('button', { name: /1 hidden item/ }).click();
  await p.getByRole('button', { name: 'Unhide' }).click();
  ok(await until(async () => (await names('Needed for batches')).join() === 'Oak cubes · 0.5 oz'), 'Unhide brings it back');
  await p.getByRole('button', { name: 'Bought Lalvin 71B' }).click();
  ok(await until(async () => (await sheet().getByLabel('Amount bought').inputValue()) === '5'), 'a low item starts at the last purchase: 5 packets');
  await sheet().getByRole('button', { name: 'Tick off without adding' }).click();
  ok(await until(async () => (await section('Low or out').count()) === 0), 'Tick off without adding takes it off without a purchase');
  await ingredientPage('Lalvin 71B');
  ok(await until(async () => (await text(p.locator('.stock-big'))).replace(/\s/g, '') === '1packetonhandLow'), 'and its stock is unchanged: 1 packet, Low');
  await open('#/more');
  ok(await until(async () => JSON.stringify(await badges()) === JSON.stringify({ urgent: '1', low: '' })), 'More now shows a red 1');

  // 7. Vessels: by type and size, named; more under a name you use, each its own and numbered
  await open('#/shopping');
  const vesselsBefore = (await gearRecords()).filter((g) => g.kind === 'vessel');
  await p.getByRole('button', { name: 'Add item' }).click();
  await sheet().getByRole('group', { name: 'What it is' }).getByRole('button', { name: 'Gear' }).click();
  await sheet().getByRole('group', { name: 'Kind of gear' }).getByRole('button', { name: 'Vessel' }).click();
  ok((await sheet().getByRole('combobox', { name: 'Gear' }).count()) === 0 && (await sheet().getByLabel('Type').count()) === 1, 'a vessel asks for its type and capacity, not your vessels');
  await sheet().getByLabel('Type').selectOption('carboy'); await sheet().getByRole('textbox', { name: 'Capacity' }).fill('5');
  ok(await until(async () => (await sheet().getByRole('group', { name: 'Add more to' }).getByRole('button').allTextContents()).sort().join() === '5 gal carboy,5 gal carboy B'), 'names you use for 5 gal carboys are offered');
  await sheet().getByRole('group', { name: 'Add more to' }).getByRole('button', { name: '5 gal carboy', exact: true }).click();
  ok((await sheet().getByLabel('Name').inputValue()) === '5 gal carboy', 'picking one fills in the name');
  await sheet().getByLabel('How many (optional)').fill('2');
  await p.screenshot({ path: out + '/shopping-vessel.png' });
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await text(p.locator('.shop-row', { hasText: '5 gal carboy · 2' }).locator('.shop-why'))) === 'Carboy, 5 gal'), 'on the list: 5 gal carboy · 2, with Carboy, 5 gal');
  await p.getByRole('checkbox', { name: 'Tick off 5 gal carboy' }).click();
  ok(await until(async () => (await text(sheet().locator('.stock-preview'))) === 'Adds 2 vessels: 5 gal carboy 2, 5 gal carboy 3.'), 'bought: Adds 2 vessels: 5 gal carboy 2, 5 gal carboy 3');
  await sheet().getByRole('button', { name: 'Add to equipment' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await gearRecords()).filter((g) => g.kind === 'vessel').length === vesselsBefore.length + 2), 'two more vessels');
  await p.getByRole('button', { name: 'Add item' }).click();
  await sheet().getByRole('group', { name: 'What it is' }).getByRole('button', { name: 'Gear' }).click();
  await sheet().getByRole('group', { name: 'Kind of gear' }).getByRole('button', { name: 'Vessel' }).click();
  await sheet().getByLabel('Type').selectOption('bucket'); await sheet().getByRole('textbox', { name: 'Capacity' }).fill('7.9'); await sheet().getByLabel('Name').fill('Fermonster');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  await p.getByRole('checkbox', { name: 'Tick off Fermonster' }).click();
  ok(await until(async () => (await text(sheet().locator('.stock-preview'))) === 'Adds a vessel: Fermonster.'), 'a new name, one of it: Adds a vessel: Fermonster');
  await sheet().getByRole('button', { name: 'Add to equipment' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await gearRecords()).some((g) => g.name === 'Fermonster' && g.kind === 'vessel')), 'Fermonster is one of your vessels');
  await p.screenshot({ path: out + '/shopping-mine.png', fullPage: true });

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
