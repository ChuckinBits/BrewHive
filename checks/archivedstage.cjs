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
// Filling in an archived batch's history: a Stage change entry records the stage and keeps the batch
// archived, and its title says where it moved from on the timeline, never "Archived".
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  await p.goto(BASE + '/#/more'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(900);
  const id = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => { res(q.result.find((x) => x.status === 'archived' && !x.deletedAt)?.id); r.result.close(); }; }; }));
  ok(!!id, 'the samples have an archived batch');
  await p.goto(`${BASE}/#/batches/${id}`); await p.waitForSelector('.hero');
  ok(/Archived/.test(await text(p.locator('.hero'))), 'it shows as Archived');
  const before = await p.locator('.timeline-item, .timeline li').count();
  await p.getByRole('button', { name: 'Add entry' }).click();
  const d = p.getByRole('dialog').last();
  await d.getByRole('radio', { name: 'Stage change' }).click();
  await d.getByRole('combobox', { name: 'Move to' }).selectOption('aging');
  await d.getByRole('button', { name: 'Save entry' }).click(); await d.waitFor({ state: 'detached' });
  ok(await until(async () => (await p.locator('.timeline-item, .timeline li').count()) > before), 'the stage change is on the timeline');
  await p.reload(); await p.waitForSelector('.hero');
  ok(await until(async () => /Archived/.test(await text(p.locator('.hero')))), 'the batch stays archived, after reopening too');
  const added = await p.evaluate((bid) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('events').objectStore('events').getAll(); q.onsuccess = () => { res(q.result.filter((e) => e.batchId === bid && e.type === 'status').sort((x, y) => x.createdAt.localeCompare(y.createdAt)).pop()); r.result.close(); }; }; }), id);
  ok(added.toStatus === 'aging' && added.fromStatus !== 'archived', `the new entry moves from ${added.fromStatus}, not from Archived, so it's titled Moved to Aging`);
  const status = await p.evaluate((bid) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').get(bid); q.onsuccess = () => { res(q.result.status); r.result.close(); }; }; }), id);
  ok(status === 'archived', 'saved as archived');
  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
