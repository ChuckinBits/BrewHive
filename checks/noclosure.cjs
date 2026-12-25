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
// Bottles marked No closure needed (the sample's 16 oz flip-tops): bottling and Plan bottling hide
// Closed with for them and take no closure, but extras like capsules can still go on.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const d = p.getByRole('dialog');
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');
    // The shelf shows before the last of the sample is saved, and the bottles, corks and capsules are
    // nearly last: wait for the toast that says it's all in.
    await p.getByText('Sample data added').waitFor();
    await p.getByRole('link', { name: /Winter Spice/ }).click(); await p.waitForSelector('.hero');
    const batchUrl = p.url();
    for (const sheet of ['Bottle this batch', 'Plan bottling']) {
      if (await d.count()) { await d.getByRole('button', { name: 'Close' }).click(); await d.waitFor({ state: 'detached' }); }
      await p.goto(batchUrl); await p.waitForSelector('.hero');
      await p.getByRole('button', { name: sheet }).click();
      const closedWith = d.getByLabel('Closed with');
      ok(await until(async () => (await closedWith.count()) === 1 && (await closedWith.inputValue()) !== ''), `${sheet}: 750 ml bottles start closed with corks`);
      const from = d.getByLabel('From your bottles');
      const flip = (await from.locator('option').allTextContents()).find((t) => t.startsWith('16 oz flip-tops'));
      await from.selectOption({ label: flip });
      ok(await until(async () => (await closedWith.count()) === 0), `${sheet}: 16 oz flip-tops hide Closed with`);
      ok((await d.getByRole('button', { name: 'Add an extra, like a capsule' }).count()) === 1, `${sheet}: extras can still be added`);
      await d.getByRole('button', { name: 'Add an extra, like a capsule' }).click();
      ok(/^Shrink capsules/.test(await d.getByRole('combobox', { name: 'Extra', exact: true }).locator('option:checked').textContent()), `${sheet}: an extra goes on, capsules first`);
      const wine = (await from.locator('option').allTextContents()).find((t) => t.startsWith('750 ml wine bottles'));
      await from.selectOption({ label: wine });
      ok(await until(async () => (await closedWith.count()) === 1 && (await closedWith.inputValue()) !== ''), `${sheet}: back to 750 ml bottles, Closed with comes back with a closure picked`);
      if (sheet === 'Plan bottling') {
        await from.selectOption({ label: flip });
        const takes = await until(async () => ((await d.getByRole('list', { name: 'What it takes' }).textContent().catch(() => '')) ?? ''));
        ok(!/cork/i.test(takes) && /Shrink capsules/.test(takes), 'Plan bottling with flip-tops takes no corks, and the capsules: ' + takes);
      }
    }
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
