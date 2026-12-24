const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// The Stats card on a batch: days in each stage, start to bottles, how fermentation went, a stage
// change that's missing (said, and added from the card), a split batch, and folding.
const until = async (read, ms = Number(process.env.CHECK_WAIT || 5000)) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const pad = (n) => String(n).padStart(2, '0');
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
(async () => {
  const out = process.argv[2] || '/tmp';
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const card = p.locator('.fold-card').filter({ has: p.getByRole('button', { name: 'Stats', exact: true }) });
  const fact = async (label) => { const dt = card.locator('dt', { hasText: new RegExp('^' + label + '$') }); return (await dt.count()) ? clean(await dt.locator('xpath=following-sibling::dd[1]').textContent()) : null; };
  // "Primary 46 days", without the dates.
  const stages = () => card.locator('.stage-rows li').evaluateAll((all) => all.map((li) => `${li.querySelector('.stage-name').firstChild.textContent.trim()} ${li.querySelector('strong').textContent}`).join(', '));
  const is = async (read, want, m) => { ok(await until(async () => (await read()) === want), `${m}: ${await read()}`); };
  const open = async (name, filter) => {
    await p.goto(BASE + '/#/'); await p.waitForSelector('.chips');
    await p.locator('.chips').first().getByRole('button', { name: new RegExp('^' + filter) }).click();
    await p.getByRole('link', { name }).first().click(); await p.waitForSelector('.hero');
    await p.getByRole('heading', { level: 1, name }).waitFor();
  };
  const shot = async (name) => { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${out}/batchstats-${name}.png` }); };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

  await open(/Winter Spice/, 'Active');
  await is(stages, 'Primary 46 days, Secondary 14 days, Aging 60 days', 'aging: days in each stage');
  ok((await card.locator('.stage-bar span').count()) === 3 && /to now$/.test(clean(await card.locator('.stage-dates').last().textContent())), 'a bar with three parts, the last up to now');
  await is(() => fact('Since the start'), '120 days', 'since the start');
  await is(() => fact('Reached FG'), 'in 45 days', 'to the final gravity');
  await is(() => fact('Attenuation'), '98%', 'attenuation');
  await is(() => fact('Last racked'), '74 days ago', 'last racked');
  ok(/^\d\.\d pts\/day$/.test(await fact('Average rate')) && parseFloat(await fact('Fastest')) > parseFloat(await fact('Average rate')), `average ${await fact('Average rate')}, fastest ${await fact('Fastest')}`);
  const details = p.locator('.fold-card').filter({ has: p.getByRole('button', { name: 'Details', exact: true }) });
  ok((await details.locator('dt', { hasText: /Attenuation|rate|^To / }).count()) === 0, "Details doesn't say them again");
  const titles = await p.locator('.fold-card .fold-toggle').allTextContents();
  ok(titles.indexOf('Details') >= 0 && titles.indexOf('Stats') === titles.indexOf('Details') + 1, `Stats comes right after Details: ${titles.join(', ')}`);
  await shot('aging');
  await card.getByRole('button', { name: 'Stats', exact: true }).click();
  await is(async () => clean(await card.locator('.fold-summary').textContent().catch(() => '')), 'Aging for 60 days · 120 days since the start', 'folded');
  await card.getByRole('button', { name: 'Stats', exact: true }).click();

  await open(/Orchard Cyser/, 'Active');
  await is(stages, 'Primary 22 days, Secondary 12 days', 'fermenting: the stages so far');
  ok((await fact('Rate now')) === '7.0 pts/day' && (await fact('Average rate')) !== null && (await fact('To 1.000')) !== null, 'the rate now, the average and the days to 1.000');
  ok((await fact('Fastest')) === null && (await fact('Reached FG')) === null, 'no fastest or days to FG until fermentation is over');
  await shot('fermenting');

  await open(/Heirloom Cider A/, 'Active');
  await is(stages, 'Primary 20 days, Secondary 16 days, Aging 14 days', 'a split batch counts the time before the split');
  ok(/Includes 20 days before it was split from Heirloom Cider\./.test(clean(await card.textContent())), 'and says so');
  await shot('split');

  await open(/Bramble Melomel #1/, 'Archived');
  await is(stages, 'Primary 35 days, Secondary 65 days, Aging 80 days', 'archived: every stage');
  ok((await fact('Start to bottles')) === '180 days' && (await fact('In bottles')) === '40 days' && (await fact('Racked')) === 'Once', 'start to bottles, time in bottles, racked once');
  await shot('bottled');

  // Bottled from Aging, with no word on how it got there.
  await open(/First Traditional/, 'Bottled');
  await is(stages, 'Before bottling 115 days', 'missing stage changes: one stretch, not a guess');
  await shot('missing');
  const sheet = p.getByRole('dialog').last();
  const addMissing = async (stage, when) => {
    await card.getByRole('button', { name: 'Add a stage change' }).click(); await sheet.waitFor();
    const move = sheet.getByRole('combobox', { name: 'Move to' });
    ok((await move.inputValue()) === stage, `Add a stage change starts on ${stage}`);
    const started = await sheet.getByLabel('When', { exact: true }).inputValue();
    if (when) await sheet.getByLabel('When', { exact: true }).fill(when);
    await sheet.getByRole('button', { name: 'Save entry' }).click(); await sheet.waitFor({ state: 'detached' });
    return started.slice(0, 10);
  };
  ok((await addMissing('secondary')) === day(-150), 'on the day of the final reading');
  await is(stages, 'Primary 60 days, Secondary and later 55 days', 'Secondary added: Aging is still missing');
  await addMissing('aging', `${day(-130)}T12:00`);
  await is(stages, 'Primary 60 days, Secondary 20 days, Aging 35 days', 'every stage, once both are added');
  ok((await card.getByRole('button', { name: 'Add a stage change' }).count()) === 0, 'nothing left to add');
  ok(clean(await p.getByRole('group', { name: 'Status' }).getByRole('button', { pressed: true }).textContent()) === 'Bottled', 'still Bottled');
  await p.getByRole('button', { name: 'Add entry' }).click(); await sheet.waitFor();
  ok(await sheet.getByRole('radio', { name: 'Gravity reading', exact: true }).isChecked(), 'Add entry still starts on a gravity reading');
  await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' });

  // Hasn't started: no stats.
  await open(/Strawberry Sunrise/, 'Active');
  ok((await card.count()) === 0, 'a planned batch has no Stats card');

  // A small phone, in light: nothing runs off the side.
  await p.setViewportSize({ width: 320, height: 640 }); await p.emulateMedia({ colorScheme: 'light' });
  await open(/Winter Spice/, 'Active');
  ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= window.innerWidth), 'fits a 320 px phone');
  await shot('small');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
