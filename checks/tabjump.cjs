const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// Switching between Batches, Cellar and More: the shelf goes straight to its columns (it was drawn
// with 3, then a PC's 6), and pages sit in the same place with and without a scrollbar.
(async () => {
  // Headless Chromium hides scrollbars unless told not to.
  const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const errors = [];
  try {
    for (const [name, viewport, want] of [['PC', { width: 1440, height: 900 }, 6], ['phone', { width: 390, height: 844 }, 3]]) {
      const p = await (await b.newContext({ viewport, locale: 'en-US' })).newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
      // Every number of columns the shelf is given, even for less than a frame.
      await p.evaluate(() => {
        window.columns = [];
        const look = () => {
          const row = document.querySelector('.shelf-row');
          if (row) window.columns.push(Number(row.style.gridTemplateColumns.match(/\d+/)[0]));
        };
        new MutationObserver(look).observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true });
      });
      const open = async (tab) => {
        await p.locator(`[data-tour="tab-${tab}"]`).click();
        await p.waitForSelector(tab === 'more' ? '.more-link' : '.shelf-item');
        return p.evaluate(() => ({ x: document.querySelector('main').getBoundingClientRect().x, tabs: document.querySelector('.tabbar-inner').getBoundingClientRect().x, bar: window.innerWidth - document.documentElement.clientWidth }));
      };
      const places = [];
      for (const tab of ['cellar', 'more', 'batches', 'more', 'cellar', 'batches']) places.push(await open(tab));
      const seen = await p.evaluate(() => window.columns);
      ok(seen.length >= 4 && seen.every((n) => n === want), `${name}: the shelf is only ever drawn with ${want} columns`);
      if (name === 'PC') ok(places.some((s) => s.bar > 0) && places.some((s) => s.bar === 0), 'PC: some pages have a scrollbar and some don’t');
      ok(places.every((s) => s.x === places[0].x && s.tabs === places[0].tabs), `${name}: every page and the tab bar stay in the same place`);
    }
    ok(errors.length === 0, 'no errors');
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
