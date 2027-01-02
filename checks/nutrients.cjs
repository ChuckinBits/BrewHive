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
// TOSNA nutrients: the calculator's numbers, a schedule added to a batch, Nutrients due on the batch
// list, logging a dose, the yeast's nitrogen need, and removing the schedule.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const calc = p.locator('section[aria-labelledby="calc-nutrients"]');
  const stat = (label) => calc.locator('.stat').filter({ hasText: label }).locator('.stat-value');
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // Calculators are tiles: open them all.
  const openAll = async () => { const closed = p.locator('.calc-toggle[aria-expanded="false"]'); while (await closed.count()) await closed.first().click(); };
  try {
    await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');

    // The sample: a batch two days into a TOSNA schedule, with its second dose due
    ok(await until(async () => /Nutrients due/.test(await text(p.locator('.shelf-item').filter({ hasText: 'Orange Blossom Traditional' })))), 'the sample Orange Blossom Traditional says Nutrients due');
    await p.getByRole('link', { name: /Orange Blossom Traditional/ }).first().click(); await p.waitForSelector('.staged-parts');
    const up = p.locator('.reminders-card');
    const list = p.locator('.fold-card').filter({ has: p.getByRole('button', { name: 'Ingredients', exact: true }) });
    const foot = p.getByRole('group', { name: 'Nutrient schedule' });
    const goFermRow = list.locator('.staged-list > li').filter({ hasText: 'Go-Ferm' }).first();
    const doseRow = (n) => list.locator('.staged-parts > li').nth(n - 1);
    const rows = await list.locator('.staged-parts > li').allTextContents();
    ok(rows.length === 4 && !/Due|Add/.test(rows[0]) && /^2.*Due.*Add/.test(rows[1]) && /^3/.test(rows[2]) && !/Due/.test(rows[2]) && /^4.*At 1\.\d{3} or below, or/.test(rows[3]), 'the doses are in Ingredients, open: 1 in, 2 due, 3 and 4 to come: ' + rows.join(' / '));
    ok(/Low nitrogen/.test(await text(foot)), 'D47: low nitrogen');
    ok((await up.locator('.due-item').count()) === 1 && /Coming up/.test(await text(up)) && /Dose 2: 0\.9 g Fermaid O.*Due.*Log it/.test(await text(up)), 'Coming up has only the next one: ' + (await text(up)));
    // Top to bottom: what's next, the graph, then the cards, with Rating right above the timeline
    const order = await p.evaluate(() => [...document.querySelectorAll('.reminders-card, .chart, .rating-card, section.card h2')].map((e) => (e.matches('.chart') ? 'Graph' : e.matches('.rating-card') ? 'Rating' : e.tagName === 'H2' ? e.textContent : null)).filter(Boolean).join(', '));
    ok(order === 'Coming up, Graph, Details, Stats, Ingredients, Notes, Rating, Timeline', 'the page in order: ' + order);
    await list.getByRole('button', { name: /^Fermaid O/ }).click();
    ok(await until(async () => (await list.locator('.staged-parts').count()) === 0 && (await foot.count()) === 0), 'tapping Fermaid O folds the doses');
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Strawberry Sunrise/ }).first().click(); await p.waitForSelector('.hero');
    ok(await until(async () => (await list.locator('.staged-parts > li').count()) === 4 && !/due/i.test(await text(list)) && /Go-Ferm: .*At pitching/.test(await text(up)) && !/due/i.test(await text(up))), 'the planned Strawberry Sunrise has its schedule waiting, nothing due');

    // From More: the numbers
    await p.goto(BASE + '/#/calculators'); await p.waitForSelector('#calc-nutrients'); await openAll();
    await calc.getByLabel('Volume (gal)').fill('1'); await calc.getByLabel('Original gravity').fill('1.100');
    ok(await until(async () => (await text(stat('Fermaid-O'))) === '4.3 g' && (await text(stat('Each dose'))) === '1.1 g'), 'TOSNA: 1 gal at 1.100, medium: 4.3 g Fermaid-O, 1.1 g a dose');
    ok((await text(stat('YAN target'))) === '214 ppm', 'aiming for 214 ppm YAN');
    await calc.getByRole('button', { name: 'High' }).click();
    ok(await until(async () => (await text(stat('Fermaid-O'))) === '5.9 g'), 'a high-nitrogen yeast: 5.9 g');
    ok(/Dose 4: at 1\.067 or below, or day 7/.test(await text(calc.getByRole('list', { name: 'Doses' }))), 'the last dose at the 1/3 sugar break, 1.067, or day 7');
    ok(/Go-Ferm: 6\.3 g in 125 mL/.test(await text(calc)), 'Go-Ferm for a 5 g packet: 6.3 g in 125 mL');
    ok((await calc.getByRole('button', { name: /schedule/ }).count()) === 0, 'from More, no batch to schedule');

    // The yeast's nitrogen need, on the ingredient
    await p.goto(BASE + '/#/ingredients'); await p.getByRole('link', { name: /Lalvin D47/ }).click();
    await p.waitForSelector('form');
    ok(await until(async () => (await p.getByRole('button', { name: 'Low', pressed: true }).count()) === 1), 'D47 starts at low nitrogen, from its maker');
    await p.goto(BASE + '/#/ingredients'); await p.getByRole('link', { name: /Lalvin EC-1118/ }).click(); await p.waitForSelector('form');
    ok(await until(async () => (await p.getByRole('button', { name: 'Medium', pressed: true }).count()) === 1), 'EC-1118 at medium');
    await p.getByRole('button', { name: 'High' }).click(); await p.getByRole('button', { name: 'Save ingredient' }).click();
    await until(async () => !p.url().includes('/ingredients/'));

    // On a batch: from its yeast, and added to it
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
    const batchUrl = p.url();
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('#calc-nutrients'); await openAll();
    ok(await until(async () => (await calc.getByRole('button', { name: 'High', pressed: true }).count()) === 1 && /From Lalvin EC-1118/.test(await text(calc))), "the batch's EC-1118 sets it to high");
    const og = await calc.getByLabel('Original gravity').inputValue();
    ok(og === '1.114', 'its OG filled in: ' + og);
    // Pitched 2 days ago: doses 1 and 2 due, and its readings since are past the 1/3 sugar break
    // (yesterday at 18:00). Never pitched after 17:00 two days ago, so dose 1 is always due before
    // that reading, whatever time the check runs: Coming up goes by when each dose was due.
    const twoDaysAgo = new Date(); twoDaysAgo.setDate(twoDaysAgo.getDate() - 2); twoDaysAgo.setHours(17, 0, 0, 0);
    const pitched = new Date(Math.min(Date.now() - 50 * 3600_000, twoDaysAgo.getTime()));
    await calc.getByLabel('Pitched').fill(local(pitched));
    const each = await text(stat('Each dose'));
    await calc.getByRole('button', { name: 'Add this schedule to Bramble Melomel #2' }).click();
    ok(await until(async () => p.url() === batchUrl), 'back on the batch');
    ok(await until(async () => (await foot.count()) === 1), 'with its doses in Ingredients');
    ok(await until(async () => /4 doses due/.test(await text(up.locator('.card-head')))), '4 doses due, Go-Ferm at pitching too: ' + (await text(up)));
    ok((await up.locator('.due-item').count()) === 1 && /Go-Ferm: 6\.3 g.*Due at pitching/.test(await text(up)), 'Go-Ferm first, due at pitching');
    ok(/6\.3 g/.test(await text(goFermRow)) && /Due at pitching/.test(await text(goFermRow)), 'and in Ingredients');
    ok(/Due: 1\.031 reached the 1\/3 sugar break/.test(await text(doseRow(4))), 'dose 4 is due: its reading of 1.031 is past the 1/3 sugar break');
    ok(!/Due/.test(await text(doseRow(3))), 'dose 3 not yet');
    ok((await list.locator('.staged-parts > li').count()) === 5 && (await text(doseRow(1))).startsWith(`1${each}`), `four doses of ${each}`);
    ok(/5 additions/.test(await text(list.getByRole('button', { name: /^Fermaid O/ }))) && /^53 g, split in 2/.test(await text(doseRow(5))) && !/Due/.test(await text(doseRow(5))), 'and the 3 g it already had, after them: ' + (await text(doseRow(5))));

    await p.goto(BASE + '/#/'); await p.waitForSelector('.chips');
    const shelfItem = p.locator('.shelf-item').filter({ hasText: 'Bramble Melomel #2' });
    ok(await until(async () => /Nutrients due/.test(await text(shelfItem))), 'the batch list says Nutrients due');
    ok(!(/Nutrients due/.test(await text(p.locator('.shelf-item').filter({ hasText: 'Orchard Cyser' })))), 'only on that batch');
    await p.getByRole('button', { name: 'List view' }).click();
    ok(await until(async () => /Nutrients due/.test(await text(p.locator('.item-row').filter({ hasText: 'Bramble Melomel #2' })))), 'in the list view too');

    // Logging the doses due
    await p.goto(batchUrl); await p.waitForSelector('.staged-parts');
    // Dose 2 from Ingredients, the others from Coming up, which moves on to the next each time
    for (const n of [0, 2, 1, 4]) {
      if (n === 2) await doseRow(2).getByRole('button', { name: /^Log Fermaid O as added/ }).click();
      else {
        ok(await until(async () => (await text(up.locator('.due-item'))).startsWith(n ? `Dose ${n}:` : 'Go-Ferm:')), `Coming up: ${n ? 'dose ' + n : 'Go-Ferm'}`);
        await up.getByRole('button', { name: 'Log it' }).click();
      }
      const sheet = p.getByRole('dialog');
      const when = await sheet.getByLabel('When').inputValue();
      ok(Math.abs(new Date(when) - Date.now()) < 5 * 60_000, `${n ? 'dose ' + n : 'Go-Ferm'}: logging starts at now`);
      await sheet.getByRole('button', { name: 'Add to timeline' }).click(); await sheet.waitFor({ state: 'detached' });
      // A first ingredient may ask to move the batch to Primary
      if (await p.getByRole('dialog').count()) await p.getByRole('dialog').getByRole('button', { name: /Not now|Keep/ }).first().click().catch(() => {});
    }
    const ticks = async () => (await Promise.all([1, 2, 3, 4].map((n) => doseRow(n).locator('.staged-row-done').count()))).join('');
    ok(await until(async () => (await ticks()) === '1101'), 'doses 1, 2 and 4 ticked off, still in dose order: ' + (await list.locator('.staged-parts > li').allTextContents()).join(' / '));
    ok(await until(async () => /^Dose 3:/.test(await text(up.locator('.due-item'))) && !/due/i.test(await text(up))), 'Coming up: dose 3, nothing due now');
    await p.goto(BASE + '/#/'); await p.waitForSelector('.item-row');
    ok(!/Nutrients due/.test(await text(p.locator('.item-row').filter({ hasText: 'Bramble Melomel #2' }))), 'and the list no longer says so');

    // Removing it
    await p.goto(batchUrl); await p.waitForSelector('.staged-parts');
    const linesBefore = await p.locator('main').getByText(/Fermaid O/).count();
    await foot.getByRole('button', { name: 'Remove the nutrient schedule' }).click();
    await p.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    ok(await until(async () => (await foot.count()) === 0 && (await up.count()) === 0), 'Remove takes the schedule away, and Coming up with nothing in it');
    ok(await until(async () => (await p.locator('main').getByText(/Fermaid O/).count()) < linesBefore), 'with the doses not logged yet');
    // A planned batch: its schedule counts from the planned start, then from when it really starts
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Strawberry Sunrise/ }).first().click(); await p.waitForSelector('.hero');
    const plannedUrl = p.url();
    await p.getByRole('link', { name: 'Calculators' }).click(); await p.waitForSelector('#calc-nutrients'); await openAll();
    if (!(await calc.getByLabel('Original gravity').inputValue())) await calc.getByLabel('Original gravity').fill('1.100');
    ok(await until(async () => /Dose 1: 24 hours after pitching/.test(await text(calc.getByRole('list', { name: 'Doses' })))), 'Dose 1: 24 hours after pitching, with a colon');
    const plannedPitch = await calc.getByLabel('Pitched').inputValue();
    // The sample plans it a week out
    const plannedStart = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => { res(q.result.find((x) => x.name === 'Strawberry Sunrise').startDate); r.result.close(); }; }; }));
    // With the year when it isn't this year, as the app writes it.
    const short = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
    const plannedDay = short(new Date(plannedStart + 'T12:00'));
    ok(plannedPitch.startsWith(plannedStart), 'pitched on the planned start date: ' + plannedPitch);
    ok(/^Go-Ferm: at pitching/.test(await text(calc.getByRole('list', { name: 'Doses' }).locator('li').first())), 'Go-Ferm listed first, at pitching');
    await calc.getByRole('button', { name: /Add this schedule|Update the nutrient schedule/ }).click();
    ok(await until(async () => p.url() === plannedUrl && (await foot.count()) === 1), 'added to the planned batch');
    ok((await text(up.locator('.due-item').first())).includes(`At pitching, ${plannedDay}`), `Go-Ferm at pitching, ${plannedDay}`);
    await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Primary' }).click();
    const today = local(new Date()).slice(0, 10);
    ok(await until(async () => /Due at pitching/.test(await text(up.locator('.due-item').first()))), 'moved to Primary: Go-Ferm is due now');
    const stored = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => { const bt = q.result.find((x) => x.name === 'Strawberry Sunrise'); res({ start: bt.startDate, pitched: bt.nutrientPlan.pitchedAt }); r.result.close(); }; }; }));
    ok(stored.start === today && stored.pitched.startsWith(today), `its start date and pitch time move to today (${stored.start}, ${stored.pitched})`);
    // Dose 1 is a day after pitching: tomorrow now, not the day after the planned start.
    const dayAfter = (iso) => { const d = new Date(iso.slice(0, 10) + 'T12:00'); d.setDate(d.getDate() + 1); return short(d); };
    const row1 = await text(doseRow(1));
    ok(row1.includes(dayAfter(today)) && !row1.includes(dayAfter(plannedStart)), 'and the doses count from now: ' + row1);

    // Back to Planned puts the planned date back; so does removing the entry that started it
    const storedNow = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => { const bt = q.result.find((x) => x.name === 'Strawberry Sunrise'); res({ start: bt.startDate, pitched: bt.nutrientPlan.pitchedAt, status: bt.status }); r.result.close(); }; }; }));
    await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Planned' }).click();
    ok(await until(async () => { const s2 = await storedNow(); return s2.status === 'planned' && s2.start === plannedStart && s2.pitched === plannedPitch; }), `Planned again: back to ${plannedDay}, and the pitch time it had`);
    ok(await until(async () => (await text(up.locator('.due-item').first())).includes(`At pitching, ${plannedDay}`)), `the schedule shows ${plannedDay} again`);
    await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Primary' }).click();
    ok(await until(async () => (await storedNow()).start === today), 'Primary again: today');
    await p.locator('.timeline-item, .timeline button').filter({ hasText: /Moved to Primary|^Primary/ }).first().click();
    const entrySheet = p.getByRole('dialog');
    await entrySheet.getByRole('button', { name: 'Remove entry' }).click();
    await entrySheet.getByRole('group', { name: 'Confirm removal' }).getByRole('button', { name: 'Remove', exact: true }).click();
    ok(await until(async () => { const s2 = await storedNow(); return s2.status === 'planned' && s2.start === plannedStart; }), `removing Moved to Primary: Planned, ${plannedDay} again`);
    await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Primary' }).click();
    await until(async () => (await storedNow()).start === today);
    // Pitched just now, again: the minute may have changed since the first time.
    const pitchedAgain = (await storedNow()).pitched;

    // Changing the start date moves the schedule with it, keeping the time of day
    await p.getByRole('link', { name: 'Edit batch' }).click(); await p.waitForSelector('form');
    const back2 = new Date(Date.now() - 2 * 86_400_000);
    await p.getByLabel('Start date').fill(local(back2).slice(0, 10));
    await p.getByRole('button', { name: 'Save changes' }).click();
    await until(async () => p.url() === plannedUrl);
    const moved = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => { const bt = q.result.find((x) => x.name === 'Strawberry Sunrise'); res(bt.nutrientPlan.pitchedAt); r.result.close(); }; }; }));
    ok(moved === local(back2).slice(0, 10) + pitchedAgain.slice(10), `a start date 2 days back moves the pitch time 2 days back (${moved})`);
    ok(await until(async () => /doses due/.test(await text(up.locator('.card-head')))), 'so doses come due');

    // Every dose in: one folded row, and nothing coming up. Opened, it can still be changed or removed.
    await p.goto(BASE + '/#/'); await p.getByRole('link', { name: /Orange Blossom Traditional/ }).first().click(); await p.waitForSelector('.staged-parts');
    for (const n of [2, 3, 4]) {
      await until(async () => (await text(up.locator('.due-item'))).startsWith(`Dose ${n}:`));
      await up.getByRole('button', { name: 'Log it' }).click();
      const sheet = p.getByRole('dialog');
      await sheet.getByRole('button', { name: 'Add to timeline' }).click(); await sheet.waitFor({ state: 'detached' });
    }
    ok(await until(async () => (await up.count()) === 0 && (await list.locator('.staged-parts').count()) === 0), 'every dose in: Coming up goes, and the doses fold');
    const fermaid = list.getByRole('button', { name: /^Fermaid O/ });
    ok(/4 doses/.test(await text(fermaid)) && (await fermaid.getAttribute('class')).includes('staged-row-done'), 'to one row, done: ' + (await text(fermaid)));
    await fermaid.click();
    ok(await until(async () => (await foot.count()) === 1), 'opened, it still has Change and Remove');

    ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
