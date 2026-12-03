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
// Reminders: Due on the batch list (with nutrient doses), adding one to a batch and one of your own,
// Done opening the entry it's for and logging it ticking it off, snooze, repeats, and the Reminders page.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sheet = () => p.getByRole('dialog');
  const due = p.locator('.due-bar');
  /** Due starts as one line: open it. */
  const openDue = async () => { await due.waitFor(); if ((await due.locator('.due-bar-toggle').getAttribute('aria-expanded')) === 'false') await due.locator('.due-bar-toggle').click(); };
  const shelf = (name) => p.locator('.shelf-item').filter({ hasText: name });
  const openBatch = async (name) => { await p.goto(BASE + '/#/'); await p.getByRole('link', { name: new RegExp(name) }).first().click(); await p.waitForSelector('.hero'); return p.url(); };
  /** Adds a reminder on the open batch page, due an hour ago. */
  const addDueReminder = async (what, repeat = 'Once') => {
    await p.getByRole('button', { name: 'Add reminder' }).first().click();
    await sheet().getByRole('group', { name: 'What' }).getByRole('button', { name: what }).click();
    await sheet().getByRole('button', { name: 'Pick…' }).click();
    await sheet().getByLabel('Due').fill(local(new Date(Date.now() - 3600_000)));
    await sheet().getByRole('button', { name: repeat }).click();
    await sheet().getByRole('button', { name: 'Add reminder' }).click(); await sheet().waitFor({ state: 'detached' });
  };
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // The sample's own reminders: a monthly taste that's due, a racking next week and one with no batch
    ok(await until(async () => /^2 due/.test(await text(due.locator('.due-bar-toggle')))), 'the sample starts with 2 due');
    ok((await p.getByRole('link', { name: 'Reminders, 2 due' }).count()) === 1, 'and the bell says 2 due');
    await openDue();
    ok(/Taste\s*Winter Spice/.test(await text(due)) && /Dose 2/.test(await text(due)), 'Taste Winter Spice and Dose 2 are due');
    await due.getByRole('button', { name: /Coming up/ }).click();
    ok(await until(async () => /Rack off the lees\s*Orchard Cyser/.test(await text(due)) && /Order more Fermaid O/.test(await text(due))), 'coming up: Rack off the lees for Orchard Cyser, and Order more Fermaid O');
    ok(/Due/.test(await text(shelf('Winter Spice'))), 'Winter Spice says Due');
    // Clear them, so the rest starts from the nutrient dose alone
    await p.evaluate(() => new Promise((done, fail) => { const r = indexedDB.open('brewhive'); r.onerror = fail; r.onsuccess = () => { const tx = r.result.transaction('reminders', 'readwrite'); tx.objectStore('reminders').clear(); tx.oncomplete = () => { r.result.close(); done(); }; tx.onerror = fail; }; }));
    await p.reload(); await p.waitForSelector('.chips');

    // Due starts with the sample's nutrient dose
    ok(await until(async () => /^1 due\s*Dose 2 for Orange Blossom Traditional/.test(await text(due.locator('.due-bar-toggle')))), "one line at the top of Batches: 1 due, Dose 2 for Orange Blossom Traditional");
    ok((await due.locator('.due-list').count()) === 0, 'folded to start');
    ok((await p.getByRole('link', { name: 'Reminders, 1 due' }).count()) === 1, 'and the bell says 1 due');
    await openDue();
    ok(/Dose 2: 0\.9 g Fermaid O/.test(await text(due)), 'tapped, it opens to the list');
    ok(/Nutrients due/.test(await text(shelf('Orange Blossom Traditional'))), 'its batch says Nutrients due');

    // A reading reminder on Bramble #2
    const bramble = await openBatch('Bramble Melomel #2');
    await addDueReminder('Reading');
    ok(await until(async () => /Take a reading/.test(await text(p.locator('.reminders-card')))), 'the batch shows it in a Reminders card');
    await p.goto(BASE + '/#/'); await openDue();
    ok(await until(async () => /^2 due/.test(await text(due.locator('.due-bar-toggle'))) && /Take a reading\s*Bramble Melomel #2/.test(await text(due))), 'Due has it too, with its batch');
    ok(/Due/.test(await text(shelf('Bramble Melomel #2'))) && !/Nutrients due/.test(await text(shelf('Bramble Melomel #2'))), 'and the batch says Due');

    // Done opens the reading form on the batch; saving it ticks the reminder off
    await due.locator('.due-item').filter({ hasText: 'Take a reading' }).getByRole('button', { name: 'Done' }).click();
    ok(await until(async () => p.url() === bramble && (await sheet().getByLabel('Specific gravity').count()) === 1), 'Done: the batch, with a reading ready to log');
    await sheet().getByLabel('Specific gravity').fill('1.024');
    await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
    ok(await until(async () => (await p.locator('.reminders-card').count()) === 0), 'saving it ticks the reminder off');
    await p.goto(BASE + '/#/'); await due.waitFor();
    ok(await until(async () => /^1 due/.test(await text(due.locator('.due-bar-toggle'))) && !/Due/.test(await text(shelf('Bramble Melomel #2')))), 'Due and the badge drop it');

    // Logging a reading the usual way ticks one off too
    await openBatch('Bramble Melomel #2');
    await addDueReminder('Reading');
    await p.getByRole('button', { name: /Log entry|Add entry/ }).first().click();
    await sheet().getByLabel('Specific gravity').fill('1.020');
    await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
    ok(await until(async () => (await p.locator('.reminders-card').count()) === 0), 'a reading logged the usual way ticks it off too');

    // A monthly tasting: Done opens a tasting, and it comes back next month
    await openBatch('Winter Spice');
    await addDueReminder('Taste', 'Monthly');
    await p.goto(BASE + '/#/'); await openDue();
    await due.locator('.due-item').filter({ hasText: 'Taste' }).getByRole('button', { name: 'Done' }).click();
    ok(await until(async () => /Tasting/.test(await text(sheet()))), 'Done on Taste: a tasting entry');
    await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
    ok(await until(async () => /Taste/.test(await text(p.locator('.reminders-card'))) && /monthly/.test(await text(p.locator('.reminders-card')))), 'a monthly one stays, for next month');
    ok(!(await p.locator('.reminders-card .due-now').count()), 'not due now');

    // One of your own, from Due, with no batch
    await p.goto(BASE + '/#/'); await openDue();
    await due.getByRole('button', { name: 'Add reminder' }).click();
    await sheet().getByLabel('For').selectOption({ label: 'No batch' });
    ok((await sheet().getByRole('group', { name: 'What' }).count()) === 0, 'with no batch, it is just something to do');
    await sheet().getByLabel('What to do').fill('Order more Fermaid O');
    await sheet().getByRole('button', { name: 'Tomorrow' }).click();
    await sheet().getByRole('button', { name: 'Add reminder' }).click(); await sheet().waitFor({ state: 'detached' });
    await due.getByRole('button', { name: /Coming up/ }).click();
    ok(await until(async () => /Order more Fermaid O/.test(await text(due))), 'it is coming up, tomorrow');
    await p.reload(); await due.waitFor();
    ok((await due.locator('.due-list').count()) === 0, 'opening Batches again, Due is folded again');

    // Snooze and Delete, on the Reminders page
    await p.getByRole('link', { name: /^Reminders/ }).click(); await p.waitForSelector('.due-card');
    ok(/#\/reminders$/.test(p.url()), 'the bell opens Reminders');
    const order = p.locator('.due-item').filter({ hasText: 'Order more Fermaid O' });
    await order.getByRole('button', { name: /More for/ }).click();
    await sheet().getByRole('button', { name: 'Snooze 3 days' }).click();
    ok(await until(async () => (await p.getByText(/Snoozed to/).count()) === 1), 'snoozed');
    await order.getByRole('button', { name: /More for/ }).click();
    await sheet().getByRole('button', { name: 'Delete' }).click();
    ok(await until(async () => (await order.count()) === 0), 'and deleted');

    // A reminder a week off: no Snooze, as it isn't due yet; Edit moves it instead
    await openBatch('Winter Spice');
    await p.getByRole('button', { name: 'Add reminder' }).first().click();
    await sheet().getByRole('group', { name: 'What' }).getByRole('button', { name: 'Reading' }).click();
    await sheet().getByRole('button', { name: '1 week' }).click();
    await sheet().getByRole('button', { name: 'Add reminder' }).click(); await sheet().waitFor({ state: 'detached' });
    await p.locator('.reminders-card .due-item').filter({ hasText: 'Take a reading' }).getByRole('button', { name: /More for/ }).click();
    ok((await sheet().getByRole('button', { name: /Snooze/ }).count()) === 0 && (await sheet().getByRole('button', { name: 'Edit' }).count()) === 1, 'a week off: no Snooze, just Edit and the rest');
    await sheet().getByRole('button', { name: 'Delete' }).click();

    // The dose: Done opens its log, as of now
    await p.goto(BASE + '/#/'); await openDue();
    await due.locator('.due-item').filter({ hasText: 'Dose 2' }).getByRole('button', { name: 'Done' }).click();
    ok(await until(async () => (await sheet().getByRole('button', { name: 'Add to timeline' }).count()) === 1), 'Done on a dose: its log');
    const when = await sheet().getByLabel('When').inputValue();
    ok(Math.abs(new Date(when) - Date.now()) < 5 * 60_000, 'as of now');
    await sheet().getByRole('button', { name: 'Add to timeline' }).click(); await sheet().waitFor({ state: 'detached' });
    await p.goto(BASE + '/#/'); await p.waitForSelector('.chips');
    ok(await until(async () => (await due.count()) === 0), 'nothing due now: no line at all');
    ok((await p.getByRole('link', { name: 'Reminders' , exact: true }).count()) === 1, 'just the bell, with no count');
    ok(!/due/i.test(await text(shelf('Orange Blossom Traditional'))), 'and no badge');
    // Rack on a batch in Primary: Done moves it to Secondary, asking which vessel, and that ticks it off
    await openBatch('Bramble Melomel #2');
    await addDueReminder('Rack');
    await p.locator('.reminders-card').getByRole('button', { name: 'Done' }).click();
    ok(await until(async () => /Secondary/.test(await text(p.locator('.hero')))), 'Done on Rack: the batch moves to Secondary');
    if (await sheet().count()) await sheet().getByRole('button', { name: /Close|Not now|Skip/ }).first().click().catch(() => {});
    ok(await until(async () => (await p.locator('.reminders-card').count()) === 0), 'and the reminder is done');

    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
