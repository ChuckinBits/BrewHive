const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// The "To 1.000" row in a batch's Details: the days to the target, counted from the last reading,
// with the date they land on in brackets. The date is fixed by the reading, so it doesn't move
// as the days go by, and a date already passed shows the same way.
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
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (ymd) => { const [y, m, dd] = ymd.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}${y === new Date().getFullYear() ? '' : ', ' + y}`; };
(async () => {
  const out = process.argv[2] || '/tmp';
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const d = p.getByRole('dialog').last();
  const details = p.locator('section.card', { has: p.getByRole('heading', { name: 'Details' }) });
  const fact = async (label) => { const dt = details.locator('dt', { hasText: new RegExp('^' + label + '$') }); return (await dt.count()) ? (await dt.locator('xpath=following-sibling::dd[1]').textContent()).trim() : null; };
  const reading = async (sg, when) => {
    await p.getByRole('button', { name: 'Add entry' }).click(); await d.waitFor();
    await d.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Gravity reading', exact: true }).click();
    await d.getByRole('textbox', { name: 'Specific gravity' }).fill(sg); await d.getByLabel('When', { exact: true }).fill(when);
    await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  };

  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByRole('textbox', { name: 'Name' }).fill('Dated mead'); await p.getByLabel('Start date').fill(day(-30));
  await p.getByRole('textbox', { name: 'Original gravity' }).fill('1.100');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');

  // 1.040 to 1.029 in 18 days: 0.6 a day. 29 points left: 47.5 days after the reading 2 days ago.
  await reading('1.040', `${day(-20)}T12:00`);
  await reading('1.029', `${day(-2)}T12:00`);
  ok(await until(async () => (await fact('Fermentation rate')) === '0.6 pts/day'), 'rate 0.6 pts/day: ' + await fact('Fermentation rate'));
  ok(await until(async () => (await fact('To 1.000')) === `About 48 days (${short(day(45))})`), 'days from the last reading, and the date they land on: ' + await fact('To 1.000'));
  await details.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/targetdate-ahead.png` });

  // A day later by the clock, the date stays where the reading put it.
  await p.clock.install({ time: new Date(Date.now() + 86_400_000) });
  await p.reload(); await details.waitFor();
  ok(await until(async () => (await fact('To 1.000')) === `About 48 days (${short(day(45))})`), 'a day later the date stays the same: ' + await fact('To 1.000'));
  await b.close();

  // A date that has passed reads the same way, without a warning.
  const b2 = await chromium.launch();
  const q = await (await b2.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  q.on('pageerror', (e) => errors.push(e.message));
  const d2 = q.getByRole('dialog').last();
  const details2 = q.locator('section.card', { has: q.getByRole('heading', { name: 'Details' }) });
  const fact2 = async (label) => { const dt = details2.locator('dt', { hasText: new RegExp('^' + label + '$') }); return (await dt.count()) ? (await dt.locator('xpath=following-sibling::dd[1]').textContent()).trim() : null; };
  await q.goto(BASE + '/#/batches/new'); await q.waitForSelector('form');
  await q.getByRole('textbox', { name: 'Name' }).fill('Forgotten mead'); await q.getByLabel('Start date').fill(day(-30));
  await q.getByRole('textbox', { name: 'Original gravity' }).fill('1.100');
  await q.getByRole('button', { name: 'Start batch' }).click(); await q.waitForSelector('.hero');
  // 1.100 to 1.004 over 12 days: 8 a day, 4 points left: half a day after the reading 18 days ago.
  await q.getByRole('button', { name: 'Add entry' }).click(); await d2.waitFor();
  await d2.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Gravity reading', exact: true }).click();
  await d2.getByRole('textbox', { name: 'Specific gravity' }).fill('1.004'); await d2.getByLabel('When', { exact: true }).fill(`${day(-18)}T00:00`);
  await d2.getByRole('button', { name: 'Save entry' }).click(); await d2.waitFor({ state: 'detached' });
  ok(await until(async () => (await fact2('To 1.000')) === `Less than a day (${short(day(-18))})`), 'a passed date shows plainly: ' + await fact2('To 1.000'));
  await details2.scrollIntoViewIfNeeded(); await q.screenshot({ path: `${out}/targetdate-passed.png` });

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b2.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
