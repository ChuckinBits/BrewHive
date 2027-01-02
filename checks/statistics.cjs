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
// Statistics in More: the totals, averages, styles, records and what ferments most; yeasts compared,
// one yeast, and people. The numbers are the sample data's.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  const flat = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const title = (name) => p.getByRole('heading', { level: 1, name, exact: true }).waitFor();
  const go = async (hash, name) => { await p.goto(BASE + '/#' + hash); await title(name); };
  const row = (name) => p.locator('.more-link', { has: p.getByText(name, { exact: true }) });
  const card = (name) => p.locator('section.card', { has: p.getByRole('heading', { level: 2, name, exact: true }) });
  const says = (loc, text) => until(async () => (await loc.count()) === 1 && (await flat(loc)) === text);
  const stats = async () => (await p.locator('.stat-value').allTextContents()).join('|');
  const sheet = p.getByRole('dialog');

  await p.goto(BASE + '/'); await p.waitForSelector('.empty');
  await go('/statistics', 'Statistics');
  ok(await until(async () => (await p.getByText('Nothing to count yet.').count()) === 1), 'with no batches, Statistics says so');
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.goto(BASE + '/#/more'); await row('Statistics').waitFor(); await p.locator('a.more-link[href="#/sync"]').waitFor();
  ok((await p.locator('a.more-link[href^="#/"] strong').allTextContents()).join() === 'Settings,Shopping list,Ingredients,Equipment,Reminders,Calculators,Statistics,Sync and backup', 'in More, Settings comes first, and Statistics comes after what you brew with');
  await p.screenshot({ path: out + '/statistics-more.png', fullPage: true });
  await row('Statistics').click(); await title('Statistics');
  ok(await until(async () => (await stats()) === '9|19.5 gal|13'), 'the totals: a planned batch is left out, and a split one counts once');
  ok(await says(row('Yeasts'), 'Yeasts4 used, Lalvin D47 is rated highest'), 'Yeasts says which is rated highest');
  ok((await says(row('Bottles'), 'Bottles1 drank, 1 gifted, 2 in competitions')) && (await says(row('People'), 'People2 people, The neighbors got the most bottles')), 'Bottles and People have a line each');
  ok(await says(card('Most used to ferment'), 'Most used to fermentHoney20 lbRed wine grapes75 lbApple juice7 gal'), 'what ferments most, honeys together and juice by volume');
  ok(await says(card('What you brew'), 'What you brewMead7Cider1Wine1'), 'how many of each kind, only those brewed');
  const kind = (name) => card('What you brew').getByRole('button', { name: new RegExp('^' + name) });
  await kind('Mead').click(); await kind('Cider').click();
  ok(await says(card('What you brew'), 'What you brewMead7Melomel2Traditional2Cyser1Hydromel1Metheglin1Cider1Heirloom1Wine1'), 'a tap shows the styles, the most first');
  await kind('Mead').click();
  ok(await says(card('What you brew'), 'What you brewMead7Cider1Heirloom1Wine1'), 'and another folds them');
  ok((await flat(card('Records'))).includes('StrongestBramble Melomel #113.8%'), 'records');
  await p.screenshot({ path: out + '/statistics.png', fullPage: true });
  await card('Records').getByRole('link', { name: 'Winter Spice' }).click(); await title('Winter Spice');
  ok(true, 'a record opens its batch');
  await go('/statistics', 'Statistics'); await row('Bottles').click(); await title('Stats');
  ok(await until(async () => (await row('Gifted').count()) === 1), 'Bottles opens the stats in the Cellar');

  // Yeasts
  await go('/statistics', 'Statistics'); await row('Yeasts').click(); await title('Your yeasts');
  const names = async (heading) => (await card(heading).locator('.library-name').allTextContents()).join('|');
  ok(await until(async () => (await names('Highest rated')) === 'Lalvin D47|Lalvin 71B' && (await names('Only one rated so far')) === 'Lalvin EC-1118'), 'yeasts by rating, with one rated only once apart');
  await p.screenshot({ path: out + '/statistics-yeasts.png' });
  await p.getByRole('button', { name: 'Speed', exact: true }).click();
  ok(await until(async () => (await names('Fastest to final gravity')) === 'Lalvin EC-1118|Lalvin 71B'), 'and by speed, the fewest days first');
  await card('Fastest to final gravity').getByRole('link', { name: /EC-1118/ }).click(); await title('Lalvin EC-1118');
  ok((await until(async () => (await stats()) === '7.5|27|102%')) && (await flat(card('How it ferments'))).includes('Reached target FG2 of 2'), 'a yeast has its averages');
  ok((await card('Batches').locator('.library-row').count()) === 3 && (await flat(card('Batches'))).includes('Not finished'), 'and its batches');
  await p.screenshot({ path: out + '/statistics-yeast.png' });
  await card('Batches').getByRole('link', { name: /Bramble Melomel #1/ }).click(); await title('Bramble Melomel #1');
  ok(await says(p.locator('.yeast-beside'), 'Lalvin EC-1118Reached FG 14 days slower than your 2 others'), "a batch's Stats says how it did next to the others with its yeast");
  await p.locator('.yeast-beside').click(); await title('Lalvin EC-1118');
  await go('/ingredients/starter-lalvin-71b', 'Lalvin 71B');
  ok(await says(row('Stats'), 'Stats2 batches, rated 7.5, 40 days to FG'), "the yeast's ingredient page has them too");

  // People
  const taste = async (name, note, known) => {
    await p.goto(BASE + '/#/'); await p.getByRole('button', { name: /^All/ }).first().click(); await p.getByRole('link', { name: /Winter Spice/ }).first().click(); await title('Winter Spice');
    await p.getByRole('button', { name: 'Add entry' }).first().click(); await p.getByRole('radio', { name: 'Tasting', exact: true }).click();
    if (known) ok(await until(async () => (await sheet.locator('#known-tasters option[value="The neighbors"]').count()) === 1), 'the taster can be someone gifted before');
    await sheet.getByLabel('Taster (optional)').fill(name); await sheet.getByRole('textbox', { name: /^Note/ }).fill(note);
    await sheet.getByRole('button', { name: /^(Add|Save)/ }).last().click(); await sheet.waitFor({ state: 'detached' });
  };
  await taste('the neighbors', 'Warm and round.', true); await taste('the neighbors', 'Even better.');
  await go('/statistics/people', 'People');
  ok(await until(async () => (await stats()) === '2|1|3'), 'someone gifted who also tasted is one person');
  ok((await card('Most tasting feedback').locator('.library-row').allTextContents()).join('|').startsWith('the neighbors1 brew2|Jo1 brew, 7 average rating1'), 'who gave the most feedback, first');
  await p.screenshot({ path: out + '/statistics-people.png' });
  await card('Most bottles gifted').getByRole('link', { name: /The neighbors/ }).click(); await title('The neighbors');
  ok((await until(async () => (await stats()) === '1|2|–')) && (await flat(card('What The neighbors thought'))).includes('Warm and round.') && (await card('Bottles for The neighbors').count()) === 1, 'a person has what they thought and their bottles');
  await p.screenshot({ path: out + '/statistics-person.png' });
  await p.getByRole('button', { name: 'Rename' }).click(); await sheet.getByLabel('Name').fill('Jo');
  ok(await until(async () => (await sheet.getByText("Jo has given you feedback too. It'll all be listed together.").count()) === 1), "taking a taster's name says the two come together");
  await sheet.getByRole('button', { name: 'Save name' }).click(); await title('Jo');
  ok(await until(async () => (await stats()) === '1|3|7'), 'and renaming changes both gifts and tastings');

  // Units, and a year of its own
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: 'Metric', exact: true }).click();
  await go('/statistics', 'Statistics');
  ok(await until(async () => (await stats()).includes('73.8 L') && /Honey9(\.\d)? kg/.test(await flat(card('Most used to ferment')))), 'in metric, liters and kilograms');
  ok((await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), 'nothing runs off the side');
  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
