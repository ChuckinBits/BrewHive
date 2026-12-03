const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// The batch page's Nutrient schedule, Details, Ingredients and Notes fold to their title, with a
// summary, and stay folded on every batch until unfolded.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const card = (title) => p.locator('.fold-card').filter({ has: p.getByRole('button', { name: title, exact: true }) });
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');
    await p.getByRole('link', { name: /Orange Blossom Traditional/ }).first().click(); await p.waitForSelector('.hero');
    for (const title of ['Nutrient schedule', 'Details', 'Ingredients', 'Notes']) {
      ok((await card(title).getByRole('button', { name: title, exact: true }).getAttribute('aria-expanded')) === 'true', `${title} starts open`);
    }
    await card('Nutrient schedule').getByRole('button', { name: 'Nutrient schedule', exact: true }).click();
    ok(await until(async () => (await card('Nutrient schedule').locator('.dose').count()) === 0), 'Nutrient schedule folds');
    ok(/Dose due/.test(await text(card('Nutrient schedule'))) && /Next: Dose 2/.test(await text(card('Nutrient schedule'))), 'folded, it still says Dose due, and what is next');
    await card('Details').getByRole('button', { name: 'Details', exact: true }).click();
    ok(/1 gal.*Started/.test(await text(card('Details').locator('.fold-summary'))) && (await card('Details').locator('.facts').count()) === 0, 'Details folds to its volume and start');
    await card('Ingredients').getByRole('button', { name: 'Ingredients', exact: true }).click();
    ok(/\d+ ingredients/.test(await text(card('Ingredients').locator('.fold-summary'))) && (await card('Ingredients').getByRole('link', { name: 'Edit ingredients' }).count()) === 0, 'Ingredients folds to a count, Edit hidden');
    await card('Notes').getByRole('button', { name: 'Notes', exact: true }).click();
    ok(/D47 needs little nitrogen/.test(await text(card('Notes').locator('.fold-summary'))), 'Notes folds to its first line');
    // Folded on another batch too, until unfolded
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
    ok((await card('Details').getByRole('button', { name: 'Details', exact: true }).getAttribute('aria-expanded')) === 'false', 'another batch: Details is folded too');
    await card('Details').getByRole('button', { name: 'Details', exact: true }).click();
    ok(await until(async () => (await card('Details').locator('.facts').count()) === 1), 'and unfolds');
    await p.reload(); await p.waitForSelector('.hero');
    ok((await card('Details').locator('.facts').count()) === 1 && (await card('Ingredients').locator('.fold-summary').count()) === 1, 'remembered after a reload');
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
