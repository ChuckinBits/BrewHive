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
// Vessels, Bottles and supplies, and Other gear in Equipment fold to their title with a count, and stay
// the way they were left.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const button = (title) => p.getByRole('button', { name: title, exact: true });
  const card = (title) => p.locator('.fold-card').filter({ has: button(title) });
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const add = { Vessels: 'Add vessel', 'Bottles and supplies': 'Add bottles or supplies', 'Other gear': 'Add gear' };
  const count = { Vessels: /^\d+ vessels?$/, 'Bottles and supplies': /^\d+ kinds?( · \d+ low or out)?$/, 'Other gear': /^\d+ items?$/ };
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');
    await p.goto(BASE + '/#/equipment'); await p.waitForSelector('.equipment-row');
    await card('Bottles and supplies').locator('.library-row').first().waitFor();
    for (const title of Object.keys(add)) {
      ok((await button(title).getAttribute('aria-expanded')) === 'true', `${title} starts open`);
      await button(title).click();
      ok(await until(async () => (await card(title).locator('.library-list').count()) === 0 && (await card(title).getByRole('button', { name: add[title] }).count()) === 0), `${title} folds, its list and button hidden`);
      const summary = await text(card(title).locator('.fold-summary'));
      ok(count[title].test(summary), `folded, it says how many: ${summary}`);
    }
    ok(/free/.test(await text(card('Vessels').locator('.card-head'))), 'folded, Vessels still says how many are free');
    await p.screenshot({ path: `${process.argv[2] || '/tmp'}/equipment-folded.png` });
    await p.reload(); await p.waitForSelector('.fold-card');
    for (const title of Object.keys(add)) ok((await button(title).getAttribute('aria-expanded')) === 'false', `${title} is still folded after a reload`);
    await button('Other gear').click();
    await card('Other gear').getByRole('button', { name: 'Add gear' }).click();
    ok(await until(async () => (await p.getByRole('dialog').count()) === 1), 'opened again, Add gear works');
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
