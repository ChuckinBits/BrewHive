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
  const coming = p.getByRole('button', { name: 'Coming next', exact: true });
  ok((await coming.getAttribute('aria-expanded')) === 'false' && (await p.locator('.roadmap').count()) === 0, 'Coming next starts folded');
  ok((await p.getByText('7 things planned').count()) === 1, 'saying how many things are planned');
  await coming.click(); await p.locator('.roadmap li').first().waitFor();
  const next = (await p.locator('.roadmap li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
  ok(next.length === 7, 'Coming next lists seven things');
  ok(/^Sync and encrypted backups.*BrewHive Cloud.*own server.*v0\.4\./.test(next[0]), 'sync, with BrewHive Cloud or your own server, is first, in v0.4');
  ok(/^iPhone and Android apps.*v0\.5\./.test(next[1]) && /^Community recipes.*v0\.6\./.test(next[2]), 'then the phone apps in v0.5 and community recipes in v0.6');
  ok(/^AI assistants.*MCP.*later\./.test(next[3]), 'and AI assistants through MCP for later');
  ok(/^Smart hydrometers.*later\./.test(next[4]) && /^More import formats.*BeerXML.*later\./.test(next[5]) && /^Printable labels.*later\./.test(next[6]), 'with smart hydrometers, more import formats and printable labels');
  await p.reload(); await p.waitForSelector('footer.about');
  ok((await coming.getAttribute('aria-expanded')) === 'true', 'opened, it stays open after a reload');
  await coming.click(); await p.reload(); await p.waitForSelector('footer.about');
  ok((await coming.getAttribute('aria-expanded')) === 'false', 'and folded again, it stays folded');
  await about.scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${out}/about.png` });

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
