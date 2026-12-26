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
// A bottling goes on the timeline on its Bottled on date, with the final reading and carbonation
// logged with it, when it's added, when bottles are filled in later, and when the date is changed.
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 420, height: 900 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const d = p.getByRole('dialog').last();
  const daysAgo = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const saved = (name) => p.evaluate((n) => new Promise((res) => {
    const r = indexedDB.open('brewhive');
    r.onsuccess = () => {
      const t = r.result.transaction(['batches', 'events', 'cellar']);
      const all = (s) => new Promise((done) => { const q = t.objectStore(s).getAll(); q.onsuccess = () => done(q.result.filter((x) => !x.deletedAt)); });
      Promise.all([all('batches'), all('events'), all('cellar')]).then(([bs, es, cs]) => {
        const id = bs.find((x) => x.name === n).id;
        res({ events: es.filter((e) => e.batchId === id), bottled: es.filter((e) => e.batchId === id && e.toStatus === 'bottled'), bottles: cs.filter((c) => c.batchId === id) });
        r.result.close();
      });
    };
  }), name);
  const day = (e) => e && e.date.slice(0, 10);
  const newBatch = async (name) => {
    await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
    await p.getByRole('textbox', { name: 'Name' }).fill(name); await p.getByRole('textbox', { name: 'Volume' }).fill('1');
    await p.locator('input[type=date], input[type=datetime-local]').first().fill(await p.locator('input[type=date], input[type=datetime-local]').first().getAttribute('type') === 'date' ? daysAgo(60) : daysAgo(60) + 'T09:00');
    await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
    return p.url();
  };
  const bottledRow = () => p.locator('.timeline button, .timeline-item', { hasText: /^Bottled/ }).first();

  const url = await newBatch('Past bottling');
  await p.getByRole('button', { name: 'Bottle this batch' }).click(); await d.waitFor();
  await d.getByLabel('Bottled on').fill(daysAgo(10));
  ok(await until(async () => (await d.getByLabel('When').inputValue()).startsWith(daysAgo(10))), 'the final reading follows the day bottled');
  await d.getByLabel('Final gravity (optional)').fill('1.000');
  await d.getByRole('group', { name: 'Carbonation' }).getByRole('button', { name: 'Natural' }).click();
  await d.getByLabel('Bottles filled').fill('4');
  await d.getByRole('button', { name: 'Add to cellar' }).click(); await p.waitForURL(/#\/cellar/);
  let s = await saved('Past bottling');
  ok(s.bottled.length === 1 && day(s.bottled[0]) === daysAgo(10), `the Bottled entry is on the day bottled: ${day(s.bottled[0])}`);
  ok(s.bottles[0].bottledDate === daysAgo(10), 'the same as its bottles');
  const along = () => s.events.filter((e) => e.type === 'carbonate' || (e.type === 'gravity' && e.value === 1));
  ok(along().length === 2 && along().every((e) => day(e) === daysAgo(10)), 'its final reading and carbonation are on that day too');

  await p.goto(url); await p.waitForSelector('.hero');
  await bottledRow().click(); await d.waitFor();
  ok(await until(async () => (await d.getByLabel('Bottled on').inputValue()) === daysAgo(10)), 'Edit bottling opens at that day');
  await d.getByLabel('Bottled on').fill(daysAgo(20));
  await d.getByRole('button', { name: 'Save changes' }).click(); await d.waitFor({ state: 'detached' });
  s = await saved('Past bottling');
  ok(day(s.bottled[0]) === daysAgo(20) && s.bottles[0].bottledDate === daysAgo(20) && along().every((e) => day(e) === daysAgo(20)), 'changing Bottled on moves the entry, and what was logged with it');

  // One saved before this was fixed: the bottles have the right day, the entry the day it was logged.
  await p.evaluate(([id, date]) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const t = r.result.transaction('events', 'readwrite'); const st = t.objectStore('events'); const q = st.get(id); q.onsuccess = () => st.put({ ...q.result, date }); t.oncomplete = () => { r.result.close(); res(); }; }; }), [s.bottled[0].id, daysAgo(0) + 'T00:01']);
  await p.reload(); await p.waitForSelector('.hero');
  await bottledRow().click(); await d.waitFor();
  await until(async () => (await d.getByLabel('Bottled on').inputValue()) === daysAgo(20));
  await d.getByRole('button', { name: 'Save changes' }).click(); await d.waitFor({ state: 'detached' });
  ok(day((await saved('Past bottling')).bottled[0]) === daysAgo(20), 'an entry on the wrong day moves to the day bottled when saved');

  // Marked as bottled on an earlier day, with the bottles added later
  const second = await newBatch('Marked first');
  await p.getByRole('button', { name: 'Bottle this batch' }).click(); await d.waitFor();
  await d.getByLabel('Bottled on').fill(daysAgo(5));
  await d.getByLabel('Final gravity (optional)').fill('1.000');
  await d.getByRole('button', { name: 'Mark as bottled without adding to the cellar' }).click(); await d.waitFor({ state: 'detached' });
  ok(day((await saved('Marked first')).bottled[0]) === daysAgo(5), 'Mark as bottled uses the date too');
  await p.goto(second); await p.waitForSelector('.hero');
  await bottledRow().click(); await d.waitFor();
  ok(await until(async () => (await d.getByLabel('Bottled on').inputValue()) === daysAgo(5)), 'adding its bottles later starts at that day, not today');
  await d.getByLabel('Bottled on').fill(daysAgo(7));
  await d.getByLabel('Bottles filled').fill('3');
  await d.getByRole('button', { name: 'Add to cellar' }).click(); await p.waitForURL(/#\/cellar/);
  s = await saved('Marked first');
  ok(s.bottled.length === 1 && day(s.bottled[0]) === daysAgo(7) && s.bottles[0].bottledDate === daysAgo(7), 'and changing it there moves the entry');

  // Bottled today: now, as before
  await newBatch('Bottled today');
  await p.getByRole('button', { name: 'Bottle this batch' }).click(); await d.waitFor();
  await d.getByLabel('Final gravity (optional)').fill('1.000');
  await d.getByLabel('Bottles filled').fill('2');
  await d.getByRole('button', { name: 'Add to cellar' }).click(); await p.waitForURL(/#\/cellar/);
  ok(day((await saved('Bottled today')).bottled[0]) === daysAgo(0), 'bottled today stays on today');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
