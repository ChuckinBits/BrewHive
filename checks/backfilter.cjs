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
// Going back from a batch or a bottle keeps the filter picked on its list, with the app's back and the
// browser's. Reopening the app starts on the first filter again.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const chip = (group, name) => p.getByRole('group', { name: group }).getByRole('button', { name: new RegExp('^' + name) });
  const on = (group, name) => until(async () => (await chip(group, name).getAttribute('aria-pressed')) === 'true');
  const back = () => p.locator('.topbar').getByRole('link', { name: /back/i }).first().click();
  const batch = () => p.getByRole('link', { name: /First Traditional/ }).first();
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');
    ok(await on('Filter batches', 'Active'), 'Batches opens on Active');
    await chip('Filter batches', 'Bottled').click();
    await batch().click(); await p.waitForSelector('.hero');
    await back(); await p.waitForSelector('.chips');
    ok(await on('Filter batches', 'Bottled'), 'back from a bottled batch, Bottled is still on');
    ok(await until(() => batch().isVisible()), 'with the batch in the list');
    await batch().click(); await p.waitForSelector('.hero');
    await p.goBack(); await p.waitForSelector('.chips');
    ok(await on('Filter batches', 'Bottled'), "and with the browser's back");

    await p.goto(BASE + '/#/cellar');
    const chips = p.getByRole('group', { name: 'Filter cellar' }).getByRole('button');
    await chips.first().waitFor();
    ok((await chips.first().getAttribute('aria-pressed')) === 'true', 'the Cellar opens on its first filter');
    await chips.last().click();
    await p.locator('a[href^="#/cellar/"]:not([href*="stats"]):not([href$="/new"])').first().click(); await p.waitForSelector('.hero');
    await back(); await chips.first().waitFor();
    ok(await until(async () => (await chips.last().getAttribute('aria-pressed')) === 'true'), 'back from a bottle, the filter picked is still on');

    await p.goto(BASE + '/#/batches'); await p.reload(); await p.waitForSelector('.chips');
    ok(await on('Filter batches', 'Active'), 'reopening the app starts on Active');
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
