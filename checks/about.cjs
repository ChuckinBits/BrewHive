const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
// More ends with About BrewHive, a link to the landing page at brewhive.app. It goes to #site, which
// shows the landing page even to someone who uses the app (site/site.js would otherwise send them back).
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  await p.goto(BASE + '/#/more'); await p.waitForSelector('footer.about');

  const about = p.locator('a.more-link', { hasText: 'About BrewHive' });
  ok(await about.count() === 1, 'More has an About BrewHive row');
  ok((await about.getAttribute('href')) === 'https://brewhive.app/#site', 'it opens the landing page at brewhive.app/#site');
  ok(await about.evaluate((a) => !!a.nextElementSibling && a.nextElementSibling.matches('footer.about')), 'it is the last row, just above the footer');
  ok((await p.locator('footer.about a', { hasText: 'brewhive.app' }).getAttribute('href')) === 'https://brewhive.app/#site', 'the footer link goes to the landing page too');
  ok(await p.locator('.roadmap strong', { hasText: 'Sync and encrypted backups' }).count() === 1, 'Coming next names BrewHive Cloud sync');
  await about.scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${out}/about.png` });

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
