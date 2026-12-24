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
// Cellar stats: how many bottles were drunk, gifted and entered in competitions, and a page for each.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  const flat = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const sheet = () => p.getByRole('dialog');
  const closed = () => sheet().waitFor({ state: 'detached' });
  const go = async (hash, title) => { await p.goto(BASE + '/#' + hash); await p.getByRole('heading', { level: 1, name: title, exact: true }).waitFor(); };
  const row = (title) => p.locator('.more-link', { hasText: title });
  const stats = async () => (await p.locator('.stat-value').allTextContents()).join('|');
  const people = async () => (await p.locator('.library-name').allTextContents()).join('|');

  await p.goto(BASE + '/'); await p.waitForSelector('.empty');
  await p.goto(BASE + '/#/cellar'); await p.getByText('Nothing in the cellar yet').waitFor();
  ok((await row('Stats').count()) === 0, 'an empty cellar has no Stats');
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.goto(BASE + '/#/cellar');
  ok(await until(async () => (await flat(row('Stats'))) === 'Stats1 drank, 1 gifted, 2 in competitions'), 'the Cellar says how many left, and how');

  // The menu
  await row('Stats').click(); await p.getByRole('heading', { level: 1, name: 'Stats' }).waitFor();
  ok(await until(async () => (await flat(row('Drank'))) === 'Drank1 brew, 7 average rating1' && (await flat(row('Gifted'))) === 'Gifted1 person, 1 brew1' && (await flat(row('Competitions'))) === 'Competitions1 competition, 1 award2'), 'Stats has a row for each, with its count');
  ok((await p.getByText('4 bottles have left the cellar.').count()) === 1, 'and the total');
  await p.screenshot({ path: out + '/cellarstats.png' });

  // Drank
  await row('Drank').click(); await p.getByRole('heading', { level: 1, name: 'Drank' }).waitFor();
  ok(await until(async () => (await stats()) === '1|1|7' && (await flat(p.locator('.library-row').first())) === 'First Traditional1 bottle7'), 'Drank has its counts and favorites');
  await p.screenshot({ path: out + '/cellarstats-drank.png' });

  // Another year, by editing a pour from here
  await p.getByRole('button', { name: /^Edit First Traditional/ }).click();
  await sheet().getByLabel('Date').fill('2020-05-01'); await sheet().getByRole('button', { name: 'Save changes' }).click(); await closed();
  const year = (y) => p.getByRole('group', { name: 'Year' }).getByRole('button', { name: y, exact: true });
  ok(await until(async () => (await year('2020').count()) === 1), 'a pour can be edited from here, and years show once there are two');
  await year('2020').click(); await p.getByRole('link', { name: 'Back' }).click(); await p.getByRole('heading', { level: 1, name: 'Stats' }).waitFor();
  await year('2020').click();
  ok(await until(async () => (await p.getByText('1 bottle has left the cellar in 2020.').count()) === 1 && (await flat(row('Gifted'))) === 'GiftedNone yet0'), 'a year counts only its own');
  await row('Drank').click(); await p.getByRole('heading', { level: 1, name: 'Drank' }).waitFor();
  ok((await year('2020').getAttribute('aria-pressed')) === 'true', 'and carries to the next page');

  // Gifted
  await p.goto(BASE + '/#/cellar'); await p.getByRole('link', { name: /First Traditional/ }).click();
  const gift = async (name) => {
    await p.getByRole('button', { name: 'Log a pour' }).click(); await sheet().getByRole('button', { name: 'Gifted', exact: true }).click();
    if (name) await sheet().getByLabel('Given to (optional)').fill(name);
    await sheet().getByRole('button', { name: 'Save pour' }).click(); await closed();
  };
  await gift('Sam & Jo?'); await gift('');
  await go('/cellar-stats/gifted', 'Gifted');
  ok(await until(async () => (await stats()) === '3|2|1' && (await people()).endsWith('|No name') && (await people()).includes('Sam & Jo?')), 'Gifted lists who got what, with no name last');
  await p.screenshot({ path: out + '/cellarstats-gifted.png' });
  await p.getByRole('link', { name: /^Sam & Jo/ }).click();
  await p.getByRole('heading', { level: 1, name: 'Sam & Jo?' }).waitFor();
  ok(await until(async () => (await p.getByRole('button', { name: /^Edit 1 bottle of First Traditional/ }).count()) === 1), 'a person has their bottles');
  await p.getByRole('button', { name: 'Rename' }).click(); await sheet().getByLabel('Name').fill('the neighbors');
  ok(await until(async () => (await sheet().getByText("You've gifted the neighbors bottles too. They'll all be listed together.").count()) === 1), "taking someone else's name says the two come together");
  await sheet().getByRole('button', { name: 'Save name' }).click(); await closed();
  ok(await until(async () => (await stats()).startsWith('2|')), 'and they do');
  await go('/cellar-stats/gifted', 'Gifted'); await p.getByRole('link', { name: /^No name/ }).click();
  await p.getByRole('button', { name: /^Edit 1 bottle/ }).click(); await sheet().getByLabel('Given to (optional)').fill('Priya'); await sheet().getByRole('button', { name: 'Save changes' }).click();
  ok(await until(async () => (await p.getByText('Every gift says who got it.').count()) === 1), 'a gift with no name gets one');

  // Competitions
  await p.goto(BASE + '/#/cellar'); await p.getByRole('link', { name: /Bramble Melomel/ }).click();
  ok(await until(async () => (await p.locator('.timeline-row', { hasText: 'Entered 2 bottles in County fair' }).locator('.pour-result').textContent()) === '2nd place, melomel'), "the bottle's pours say the competition and result");
  await p.getByRole('button', { name: 'Log a pour' }).click(); await sheet().getByRole('button', { name: 'Competition', exact: true }).click();
  ok((await sheet().getByRole('button', { name: 'County fair', exact: true }).count()) === 1, 'competitions entered before can be tapped');
  await sheet().getByLabel('Competition (optional)').fill('Club night'); await sheet().getByLabel('Result (optional)').fill('38 points');
  await p.screenshot({ path: out + '/cellarstats-entry.png' });
  await sheet().getByRole('button', { name: 'Save pour' }).click(); await closed();
  await go('/cellar-stats/competitions', 'Competitions');
  ok(await until(async () => (await stats()) === '3|2|1' && (await p.locator('.timeline-title').allTextContents()).join('|').startsWith('Club night|County fair')), 'Competitions lists each entry, and points are not an award');
  await p.screenshot({ path: out + '/cellarstats-competitions.png' });

  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
