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
// Suggested reminders: after logging, a prompt to Add, Change or Skip, not when one's already set,
// off in More; and Remind me… on an entry.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const sheet = () => p.getByRole('dialog');
  const bar = p.locator('.suggest-bar');
  const openBatch = async (name) => { await p.goto(BASE + '/#/'); await p.getByRole('link', { name: new RegExp(name) }).first().click(); await p.waitForSelector('.hero'); };
  const logReading = async (sg) => {
    await p.getByRole('button', { name: 'Add entry' }).click();
    await sheet().getByRole('textbox', { name: 'Specific gravity' }).fill(sg);
    await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
  };
  const logType = async (label) => {
    await p.getByRole('button', { name: 'Add entry' }).click();
    await sheet().getByRole('radio', { name: label }).click();
    await sheet().getByRole('button', { name: 'Save entry' }).click();
    // Stabilizing a batch still in Secondary offers to move it to Aging: keep it where it is.
    await until(async () => (await sheet().count()) === 0 || (await sheet().getByRole('button', { name: /^Keep it in/ }).count()) > 0);
    if (await sheet().count()) await sheet().getByRole('button', { name: /^Keep it in/ }).click();
    await sheet().waitFor({ state: 'detached' });
  };
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // Still dropping: another reading in 3 days
    await openBatch('Bramble Melomel #2');
    await logReading('1.024');
    ok(await until(async () => /Take another reading in 3 days\?/.test(await text(bar))), 'a reading still dropping: "Take another reading in 3 days?"');
    await bar.getByRole('button', { name: 'Add' }).click();
    ok(await until(async () => (await bar.count()) === 0 && /Take a reading/.test(await text(p.locator('.reminders-card')))), 'Add: on the batch, no sheet');
    await logReading('1.022');
    await p.waitForTimeout(800);
    ok((await bar.count()) === 0, 'a reading reminder is already set: no prompt');

    // Stabilized: backsweeten or bottle tomorrow, through Change
    await openBatch('Orchard Cyser');
    await logType('Stabilized');
    ok(await until(async () => /Backsweeten or bottle tomorrow/.test(await text(bar))), 'stabilized: "Backsweeten or bottle tomorrow…?"');
    await bar.getByRole('button', { name: 'Change' }).click();
    ok(await until(async () => (await sheet().getByRole('group', { name: 'What' }).getByRole('button', { name: 'Bottle', pressed: true }).count()) === 1), 'Change: the sheet, at Bottle');
    ok((await sheet().getByLabel('Say it as (optional)').inputValue()) === 'Backsweeten or bottle' && (await sheet().getByRole('button', { name: 'Tomorrow', pressed: true }).count()) === 1, 'with its words, at Tomorrow');
    await sheet().getByRole('button', { name: '1 week' }).click();
    await sheet().getByRole('button', { name: 'Add reminder' }).click(); await sheet().waitFor({ state: 'detached' });
    ok(await until(async () => /Backsweeten or bottle/.test(await text(p.locator('.reminders-card')))), 'added, changed to a week');

    // Moved to Aging: taste monthly, skipped
    await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Aging' }).click();
    if (await sheet().count()) await sheet().getByRole('button', { name: /Move to Aging|Aging anyway|Yes/ }).first().click().catch(() => {});
    ok(await until(async () => /Taste it monthly while it ages\?/.test(await text(bar))), 'moved to Aging: "Taste it monthly while it ages?"');
    await bar.getByRole('button', { name: 'Skip' }).click();
    ok(await until(async () => (await bar.count()) === 0) && !/Taste/.test(await text(p.locator('.reminders-card'))), 'Skip: gone, nothing added');

    // Remind me… on an entry
    await p.locator('.timeline button, .timeline-item').filter({ hasText: /Stabilized/ }).first().click();
    await sheet().getByRole('button', { name: 'Remind me…' }).click();
    ok(await until(async () => (await sheet().last().getByRole('button', { name: 'Bottle', pressed: true }).count()) === 1), 'Remind me… on the Stabilized entry starts at Bottle');
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');

    // Off in More, under Customize: no prompts
    await p.goto(BASE + '/#/settings');
    await p.getByRole('button', { name: /^Customize/ }).click();
    const suggestSwitch = p.getByRole('switch', { name: 'Suggested reminders' });
    ok((await suggestSwitch.getAttribute('aria-checked')) === 'true', 'Customize has Suggested reminders, on');
    await suggestSwitch.click();
    ok(await until(async () => (await suggestSwitch.getAttribute('aria-checked')) === 'false'), 'switched off');
    await openBatch('Winter Spice');
    await logType('Tasting');
    await p.waitForTimeout(800);
    ok((await bar.count()) === 0, 'suggestions off: no prompt');
    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
