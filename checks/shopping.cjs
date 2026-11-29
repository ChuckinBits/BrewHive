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
    return { urgent: await text(link.locator('.shop-badge:not(.shop-badge-low)')), low: await text(link.locator('.shop-badge-low')) };
  };
  const ingredientPage = async (name) => { await open('#/ingredients'); await p.locator('.library-row', { has: p.locator('.library-name', { hasText: new RegExp('^' + name + '$') }) }).click(); await p.getByRole('region', { name: 'Stock' }).waitFor(); };

  // 1. Empty: an invitation, no badges, and your own items
  await open('#/more');
  ok((await p.locator('.more-link', { hasText: 'Shopping list' }).count()) === 1, 'More has Shopping list');
  ok((await p.locator('.shop-badge').count()) === 0, 'no badges while there is nothing to buy');
  ok((await p.locator('.tabbar .shop-badge').count()) === 0, 'never a badge on the More tab');
  await open('#/shopping');
  ok(/Your shopping list/.test(await text(p.locator('.empty'))), 'an empty list says what it is for');
  await p.getByRole('button', { name: 'Add item' }).click();
  await sheet().getByRole('button', { name: 'Add', exact: true }).click();
  ok(await until(async () => /Enter what to buy/.test(await text(sheet().getByRole('alert')))), 'an item needs a name');
  const itemBox = sheet().getByRole('combobox', { name: 'Item' });
  await itemBox.fill('Bottles');
  ok(await until(async () => /"Bottles" isn't one of your ingredients\. It's added as written\./.test(await text(sheet().locator('.picker')))), 'the item picker is the ingredient picker; a name that is not an ingredient is fine');
  ok((await sheet().locator('.picker .chip, .picker [role="radio"], .picker button').count()) > 2, 'with its category chips');
  ok((await p.locator('datalist').count()) === 0, 'no browser drop-down list');
  await sheet().getByLabel('Quantity').fill('12'); await sheet().getByLabel('Note (optional)').fill('Flip-tops');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await names('Added by you')).join() === 'Bottles · 12'), 'an item of your own: Bottles · 12');
  await p.getByRole('checkbox', { name: 'Tick off Bottles' }).click();
  ok(await until(async () => (await p.locator('.shop-done').count()) === 1), 'ticking it crosses it out');
  await p.getByRole('button', { name: 'Clear 1 ticked item' }).click(); await sheet().getByRole('button', { name: 'Clear' }).click();
  ok(await until(async () => (await p.locator('.empty').count()) === 1), 'Clear ticked items takes it off');
  await p.getByRole('button', { name: 'Add item' }).click();
  await sheet().getByRole('combobox', { name: 'Item' }).fill('Go-F');
  await sheet().getByRole('option', { name: /Go-Ferm/ }).getByRole('button').click();
  ok((await sheet().getByRole('combobox', { name: 'Item' }).inputValue()) === 'Go-Ferm', 'picking from the list fills in the ingredient');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await names('Added by you')).join() === 'Go-Ferm'), 'and adds it');
  await p.locator('.shop-text', { hasText: 'Go-Ferm' }).click();
  ok(await until(async () => (await sheet().getByRole('combobox', { name: 'Item' }).inputValue()) === 'Go-Ferm' && (await sheet().getByRole('button', { name: 'Edit Go-Ferm' }).count()) === 1), 'editing it shows the same picker, linked to Go-Ferm');
  await sheet().getByRole('button', { name: 'Remove from list' }).click(); await p.getByRole('dialog').last().getByRole('button', { name: 'Remove' }).click();
  ok(await until(async () => (await p.locator('.empty').count()) === 1), 'Remove from list takes it off');

  // 2. Sample data: short for batches, and the badges
  await open('#/more'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(900);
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

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
