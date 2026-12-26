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
// Ingredient stock: purchases and counts, the moving average, low and out, the list's stock column
// and filter, and batch lines that show Have, Short or Out, then take off what they use when logged.
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const d = p.getByRole('dialog').last();
  const card = p.getByRole('region', { name: 'Stock' });
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const row = (name) => p.locator('.library-row', { has: p.locator('.library-name', { hasText: new RegExp('^' + name + '$') }) });
  const open = async (hash) => { await p.goto(BASE + '/' + hash); await p.waitForTimeout(500); };
  const openIngredient = async (name) => { await open('#/ingredients'); await row(name).click(); await card.waitFor(); };

  // 1. Nothing about stock shows until an ingredient is tracked
  await open('#/ingredients');
  await row('Go-Ferm').waitFor();
  ok((await p.getByText('Not tracked').count()) === 0 && (await p.getByRole('button', { name: /^Low/ }).count()) === 0, 'no stock column or filter before anything is tracked');
  await openIngredient('Go-Ferm');
  ok((await text(card)).includes('Not tracked'), 'an ingredient page offers to start tracking');

  // 2. The first purchase starts tracking: on hand and its price
  await card.getByRole('button', { name: '+ Add purchase' }).click();
  await d.getByLabel('Amount bought').fill('3'); await d.getByLabel('Unit').selectOption('oz'); await d.getByLabel(/^Price paid/).fill('10');
  ok(await until(async () => (await text(d.locator('.stock-preview'))) === "You'll have 3 oz. Average price $3.33/oz."), 'the sheet says what it comes to');
  await d.getByRole('button', { name: 'Add purchase' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await text(card.locator('.stock-big'))) === '3 oz on hand'), 'Go-Ferm: 3 oz on hand');
  ok((await text(card.locator('.stock-facts'))) === '$3.33/oz average', 'its average is what was paid: $3.33/oz');

  // 3. A second purchase averages over what's on hand
  await card.getByRole('button', { name: '+ Add purchase' }).click();
  await d.getByLabel('Amount bought').fill('3'); await d.getByLabel(/^Price paid/).fill('12');
  ok(await until(async () => (await text(d.locator('.stock-preview'))) === "You'll have 6 oz. Average price becomes $3.67/oz (was $3.33)."), 'a second purchase previews the new average: $3.67/oz');
  await d.getByRole('button', { name: 'Add purchase' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await text(card.locator('.stock-facts'))) === '$3.67/oz average · last bought at $4.00/oz'), 'the average and the last price both show');
  ok((await card.locator('.stock-row').count()) === 2, 'both purchases are in the history');

  // 4. A unit that doesn't convert is refused
  await card.getByRole('button', { name: 'Count stock' }).click();
  await d.getByLabel('Amount you have').fill('2'); await d.getByLabel('Unit').selectOption('tsp');
  await d.getByRole('button', { name: 'Save count' }).click();
  ok(await until(async () => /kept in oz/.test(await text(d.getByRole('alert')))), 'a count in tsp is refused: Go-Ferm is kept in oz');

  // 5. A count sets what's on hand; with a warning set, it shows as Low
  await d.getByLabel('Unit').selectOption('g'); await d.getByLabel('Amount you have').fill('28.35');
  await d.getByRole('button', { name: 'Save count' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await text(card.locator('.stock-big'))) === '1 oz on hand'), 'a count of 28.35 g is 1 oz on hand');
  await card.getByRole('button', { name: 'Set a low-stock warning' }).click();
  await d.getByLabel('Warn me under').fill('2'); await d.getByRole('button', { name: 'Save' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await text(card.locator('.stock-big'))).replace(/\s/g, '') === '1ozonhandLow'), 'under the warning, it shows Low');
  ok(await until(async () => (await card.getByRole('button', { name: 'Warn me under 2 oz' }).count()) === 1), 'the warning level shows: under 2 oz');

  // 6. The list: a stock column, Low, Not tracked, and the stock filter
  await open('#/ingredients');
  ok(await until(async () => (await text(row('Go-Ferm').locator('.stock-amount'))).replace(/\s/g, '') === '1ozLow'), 'the list shows Go-Ferm at 1 oz, Low');
  ok((await text(row('Fermaid O').locator('.stock-amount'))) === 'Not tracked', 'untracked ingredients say Not tracked once one is tracked');
  ok((await text(row('Go-Ferm').locator('.muted'))).includes('avg'), 'the price shown is the average');
  await p.getByRole('button', { name: /^Low/ }).click();
  ok(await until(async () => (await p.locator('.library-row').count()) === 1), 'the Low filter shows only Go-Ferm');
  await p.getByRole('button', { name: /^Any stock/ }).click();
  await p.screenshot({ path: out + '/stock-list.png' });

  // 7. Editing and removing an entry works everything out again
  await openIngredient('Go-Ferm');
  await card.locator('.stock-row').first().getByRole('button').click();
  await d.getByRole('button', { name: 'Remove count' }).click();
  await p.getByRole('dialog').last().getByRole('button', { name: 'Remove' }).click();
  ok(await until(async () => (await text(card.locator('.stock-big'))) === '6 oz on hand'), 'removing the count puts it back to 6 oz');
  await p.screenshot({ path: out + '/stock-card.png', fullPage: true });

  // 8. With sample data: batches have used some, and batch lines show what's on hand
  await open('#/settings');
  await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(800);
  await openIngredient('Clover honey');
  ok(await until(async () => (await text(card.locator('.stock-big'))) === '9 lb on hand'), 'sample Clover honey: bought 12 lb, Bramble #2 used 3 lb, 9 lb left');
  ok(/Used 3 lb in Bramble Melomel #2/.test(await text(card.locator('.stock-history'))), 'its history shows the batch that used it');
  await open('#/ingredients');
  ok(await until(async () => (await text(row('Oak cubes').locator('.stock-amount'))).replace(/\s/g, '') === '0.5ozLow'), 'sample Oak cubes: 0.5 oz, Low');
  ok((await text(row('Wildflower honey').locator('.stock-amount'))) === 'Not tracked', 'sample Wildflower honey is not tracked');

  const batchLink = async (name) => { await open('#/'); await p.getByRole('link', { name: new RegExp('^' + name) }).first().click(); await p.waitForSelector('.staged-ingredients'); };
  const tag = (name) => p.locator('.staged-row', { has: p.locator('.staged-name', { hasText: new RegExp('^' + name + '$') }) }).locator('.stock-tag');
  await batchLink('Bramble Melomel #2');
  ok(await until(async () => (await text(tag('Oak cubes'))) === 'Short 0.5 oz'), 'Bramble #2 needs 1 oz of oak: Short 0.5 oz');
  await batchLink('Strawberry Sunrise');
  ok(await until(async () => (await text(tag('Clover honey'))) === 'Short 3 lb'), 'Strawberry Sunrise needs 12 lb of Clover honey: Short 3 lb');
  ok((await tag('Strawberries').count()) === 0, 'an untracked ingredient has no tag');

  // 9. Logging a line takes it off: more than is on hand leaves none
  await p.locator('.staged-row', { has: p.locator('.staged-name', { hasText: /^Clover honey$/ }) }).click();
  ok(await until(async () => (await text(d.locator('.stock-warning'))) === 'You have 9 lb on hand, 3 lb short. Stock stops at 0 until you add a purchase.'), 'logging it warns: 9 lb on hand, 3 lb short');
  ok(/About \$\d+\.\d\d\./.test(await text(d.locator('p').first())), 'and says about what it costs');
  await d.getByRole('button', { name: 'Add to timeline' }).click(); await d.waitFor({ state: 'detached' });
  await openIngredient('Clover honey');
  ok(await until(async () => (await text(card.locator('.stock-big'))).replace(/\s/g, '') === '0lbonhandOut'), 'logging 12 lb with 9 on hand leaves 0 lb: Out');
  await p.screenshot({ path: out + '/stock-sample.png', fullPage: true });

  // 10. Dark theme: the sheet's "You'll have" line is dark with light text, not a light box
  const dark = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', colorScheme: 'dark' })).newPage();
  await dark.goto(BASE + '/#/ingredients'); await dark.waitForTimeout(500);
  await dark.locator('.library-row', { has: dark.locator('.library-name', { hasText: /^Go-Ferm$/ }) }).click();
  await dark.getByRole('button', { name: '+ Add purchase' }).click();
  await dark.getByRole('dialog').getByLabel('Amount bought').fill('2');
  const preview = dark.locator('.stock-preview'); await preview.waitFor();
  const [bg, fg] = await preview.evaluate((e) => {
    const lum = (c) => { const [r, g, bl] = c.match(/\d+/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255; };
    const s = getComputedStyle(e); return [lum(s.backgroundColor), lum(s.color)];
  });
  ok(bg < 0.3 && fg > 0.7, `dark theme: the preview is light text (${fg.toFixed(2)}) on a dark box (${bg.toFixed(2)})`);
  await dark.waitForTimeout(600); await dark.screenshot({ path: out + '/stock-dark.png' });

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
