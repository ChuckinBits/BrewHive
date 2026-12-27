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
// Remove unused ingredients: clears untouched starters nobody uses, keeps the rest, and Restore
// starter ingredients brings them back.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const d = p.getByRole('dialog').last();
  const names = () => p.locator('.library-row .library-name').allTextContents();
  const open = async (hash) => { await p.goto(BASE + '/' + hash); await p.waitForTimeout(600); };
  const toast = (text) => p.locator('.toast', { hasText: text }).waitFor({ timeout: 4000 }).then(() => true, () => false);

  // An ingredient of my own, a starter given a note, and sample data (which prices and uses some)
  await open('#/ingredients/new');
  await p.getByLabel('Name').fill('Grandma\'s spice blend'); await p.getByRole('button', { name: 'Add ingredient', exact: true }).click(); await p.waitForURL(/#\/ingredients$/);
  await p.locator('.library-row', { has: p.locator('.library-name', { hasText: /^Hibiscus$/ }) }).click(); await p.waitForSelector('form');
  await p.getByLabel('Notes').fill('Steep, do not boil'); await p.getByRole('button', { name: 'Save ingredient' }).click(); await p.waitForURL(/#\/ingredients$/);
  await open('#/settings'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(800);
  await open('#/ingredients');
  const before = await names();
  ok(before.length === 125, '125 ingredients: 122 starters, 2 from the samples, 1 of mine');

  // Remove unused
  await p.getByRole('button', { name: 'Remove unused ingredients' }).click();
  const title = await d.locator('h2').first().textContent();
  const shown = Number(/Remove (\d+) unused/.exec(title)?.[1]);
  ok(shown > 50 && shown < 100, 'the confirmation says how many: ' + title);
  await d.getByRole('button', { name: 'Remove', exact: true }).click();
  ok(await toast(`${shown} ingredients removed`), 'a toast says how many were removed');
  const after = await until(async () => { const n = await names(); return n.length === before.length - shown ? n : null; });
  ok(after, `the list drops to ${before.length - shown}`);
  const kept = ['Grandma\'s spice blend', 'Hibiscus', 'Spring water', 'Oranges', 'Wildflower honey', 'Clover honey', 'Lalvin 71B', 'Oak cubes', 'Blackberries'];
  ok(kept.every((n) => after.includes(n)), 'kept: mine, an edited starter, the samples\' own, and starters with prices, stock or uses');
  ok(!after.includes('Kieselsol') && !after.includes('Buckwheat honey'), 'gone: untouched starters nobody uses (Kieselsol, Buckwheat honey)');
  await p.screenshot({ path: out + '/prune-after.png', fullPage: true });

  // Nothing left to remove
  await p.getByRole('button', { name: 'Remove unused ingredients' }).click();
  ok(await toast('No unused ingredients to remove'), 'a second go says there is nothing to remove');
  ok((await p.getByRole('dialog').count()) === 0, 'and asks nothing');

  // Restore brings them back
  await p.getByRole('button', { name: 'Restore starter ingredients' }).click();
  ok(await toast(`${shown} starter ingredients restored`), 'Restore starter ingredients brings all of them back');
  ok(await until(async () => (await names()).length === before.length), 'the list is back to ' + before.length);
  // And a reload doesn't remove or add anything
  await open('#/ingredients');
  ok((await names()).length === before.length, 'still ' + before.length + ' after reopening');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
