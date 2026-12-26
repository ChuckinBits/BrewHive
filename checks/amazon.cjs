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
const DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases.';
// Amazon search links by what's low, out or on the shopping list, with the disclosure, and the
// setting in More. The checks' build offers them on any host, with no tag (src/lib/amazon.ts).
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // The shopping list: a link by each thing needed, and the disclosure under them
  await p.goto(BASE + '/#/shopping'); await p.waitForSelector('.shop-row');
  const links = p.locator('a.amazon-link');
  ok(await until(async () => (await links.count()) > 0), `the shopping list has Amazon links (${await links.count()})`);
  const first = links.first();
  const name = (await first.getAttribute('aria-label')).replace(/^Find (.*) on Amazon$/, '$1');
  const href = await first.getAttribute('href');
  ok(href === 'https://www.amazon.com/s?' + new URLSearchParams({ k: name }).toString(), `each searches amazon.com for its name: ${href}`);
  ok(!href.includes('tag='), 'with no tag off brewhive.app');
  ok((await first.getAttribute('target')) === '_blank' && /sponsored/.test(await first.getAttribute('rel')), 'opening in a new tab, marked sponsored');
  ok(await until(async () => (await p.locator('.amazon-note').textContent()).startsWith(DISCLOSURE + ' It costs you nothing extra.')), 'the disclosure, word for word, is under the list');
  ok(await p.evaluate(() => [...document.querySelectorAll('.amazon-link, .amazon-note')].every((e) => e.classList.contains('no-print'))), 'none of it is printed');
  await p.screenshot({ path: `${out}/amazon-shopping.png`, fullPage: true });

  // A low ingredient: Find on Amazon, with the disclosure. Clover honey is set to warn well above what's on hand.
  await p.locator('.shop-text', { hasText: 'Clover honey' }).first().click(); await p.waitForSelector('.stock-card');
  const find = p.locator('.stock-card').getByRole('link', { name: 'Find Clover honey on Amazon' });
  ok((await find.count()) === 0, "Clover honey, not low, has no Amazon link on its stock card");
  await p.locator('.stock-card').getByRole('button', { name: /^(Set a low-stock warning|Warn me under)/ }).click();
  await p.getByLabel('Warn me under').fill('1000');
  await p.getByRole('button', { name: 'Save', exact: true }).click();
  ok(await until(async () => (await find.count()) === 1), 'set to warn above what is on hand, it is Low, with Find on Amazon');
  ok((await p.locator('.stock-card .amazon-note').textContent()).startsWith(DISCLOSURE), 'and the disclosure beside it');
  await p.screenshot({ path: `${out}/amazon-ingredient.png` });

  // About, in More, carries the disclosure, and Settings has the switch, under Shopping list in Customize
  await p.goto(BASE + '/#/more'); await p.waitForSelector('footer.about');
  ok((await p.locator('footer.about').textContent()).includes(DISCLOSURE), 'About carries the disclosure');
  await p.goto(BASE + '/#/settings');
  await p.getByRole('button', { name: /^Customize/ }).click();
  const sw = p.getByRole('switch', { name: 'Shopping links' });
  ok(await until(async () => (await sw.getAttribute('aria-checked')) === 'true'), 'Customize has Shopping links, on to start');
  ok(await p.evaluate(() => { const n = document.querySelector('.switch-nested'); const prev = n?.previousElementSibling; return !!prev && prev.textContent.startsWith('Shopping list'); }), 'nested under Shopping list');
  await p.screenshot({ path: `${out}/amazon-customize.png` });
  await sw.click();
  ok(await until(async () => (await sw.getAttribute('aria-checked')) === 'false'), 'it switches off');
  await p.goto(BASE + '/#/shopping'); await p.waitForSelector('.shop-row');
  ok(await until(async () => (await p.locator('a.amazon-link').count()) === 0 && (await p.locator('.amazon-note').count()) === 0), 'off, the list has no links and no disclosure');
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: /^Customize/ }).click();
  await p.getByRole('switch', { name: 'Shopping links' }).click();

  // Shopping list off: the setting goes with it, and so do the links on a low ingredient
  await p.getByRole('switch', { name: 'Shopping list', exact: true }).click();
  ok(await until(async () => (await p.getByRole('switch', { name: 'Shopping links' }).count()) === 0), 'with Shopping list off, Shopping links goes too');
  await p.goto(BASE + '/#/ingredients'); await p.getByRole('link', { name: /^Clover honey/ }).first().click(); await p.waitForSelector('.stock-card');
  ok(await until(async () => (await p.locator('.stock-card a.amazon-link').count()) === 0), 'and Clover honey, still low, has no Amazon link');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
