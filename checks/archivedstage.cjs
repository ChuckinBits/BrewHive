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
// archived, and its title says where it moved from on the timeline, never "Archived". Log bottling
// records a bottling from an archived batch's past.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(900);
  // The samples are saved a moment after the button; wait for them.
  const id = await until(() => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('batches').objectStore('batches').getAll(); q.onsuccess = () => { res(q.result.find((x) => x.status === 'archived' && !x.deletedAt)?.id); r.result.close(); }; }; })));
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
  // Logging a bottling from an archived batch's past: it stays archived, dated the day bottled
  await p.goto(BASE + '/#/batches/new'); await p.waitForSelector('form');
  await p.getByLabel('Name').fill('Old cyser'); await p.getByRole('textbox', { name: 'Volume' }).fill('1');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  const oldUrl = p.url();
  ok((await p.getByRole('button', { name: 'Log bottling' }).count()) === 0, 'a batch in progress has Bottle this batch, not Log bottling');
  await p.getByRole('button', { name: 'Archive' }).click();
  const confirm = p.getByRole('dialog').last();
  if (await confirm.count()) await confirm.getByRole('button', { name: /^Archive/ }).click();
  ok(await until(async () => /Archived/.test(await text(p.locator('.hero')))), 'archived');
  await p.getByRole('button', { name: 'Log bottling' }).click();
  const sheet = p.getByRole('dialog').last();
  ok((await sheet.locator('h2').first().textContent()) === 'Log bottling', 'Log bottling opens the bottling sheet, titled Log bottling');
  await sheet.getByLabel('Bottles filled').fill('4');
  await sheet.getByLabel('Bottled on').fill('2026-10-01');
  await sheet.getByRole('button', { name: 'Add to cellar' }).click(); await sheet.waitFor({ state: 'detached' });
  await p.goto(oldUrl); await p.waitForSelector('.hero');
  ok(await until(async () => /Archived/.test(await text(p.locator('.hero')))), 'the batch stays archived');
  const logged = await p.evaluate((name) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const t = r.result.transaction(['batches', 'events', 'cellar']); const all = (s) => new Promise((ok2) => { const q = t.objectStore(s).getAll(); q.onsuccess = () => ok2(q.result); }); Promise.all([all('batches'), all('events'), all('cellar')]).then(([bs, es, cs]) => { const bt = bs.find((x) => x.name === name); res({ status: bt.status, before: bt.statusBeforeArchive, entry: es.find((e) => e.batchId === bt.id && e.toStatus === 'bottled'), bottles: cs.filter((c) => c.batchId === bt.id).map((c) => [c.count, c.bottledDate]) }); r.result.close(); }); }; }), 'Old cyser');
  ok(logged.status === 'archived' && logged.before === 'bottled', 'saved archived, and comes back out as bottled');
  ok(logged.entry && logged.entry.date.startsWith('2026-10-01') && logged.entry.fromStatus !== 'archived', `the Bottled entry is on the day bottled (${logged.entry && logged.entry.date.slice(0, 10)}), not from Archived`);
  ok(JSON.stringify(logged.bottles) === JSON.stringify([[4, '2026-10-01']]), '4 bottles in the cellar, bottled Oct 1: ' + JSON.stringify(logged.bottles));
  ok(await until(async () => (await p.getByRole('button', { name: 'Log bottling' }).count()) === 0), 'once logged, Log bottling is gone');

  // Editing that bottling: filled in with what was set, and saved back to the cellar
  const cellarOf = () => p.evaluate((name) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const t = r.result.transaction(['batches', 'cellar', 'events']); const all = (s) => new Promise((ok2) => { const q = t.objectStore(s).getAll(); q.onsuccess = () => ok2(q.result); }); Promise.all([all('batches'), all('cellar'), all('events')]).then(([bs, cs, es]) => { const bt = bs.find((x) => x.name === name); res({ bottles: cs.filter((c) => c.batchId === bt.id && !c.deletedAt).map((c) => [c.count, c.bottleSizeMl, c.bottledDate]).sort(), note: es.find((e) => e.batchId === bt.id && e.toStatus === 'bottled' && !e.deletedAt).note }); r.result.close(); }); }; }), 'Old cyser');
  const cellarId = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('cellar').objectStore('cellar').getAll(); q.onsuccess = () => { res(q.result.find((c) => c.name === 'Old cyser').id); r.result.close(); }; }; }));
  await p.goto(`${BASE}/#/cellar/${cellarId}`); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Log a pour/ }).click(); await p.getByRole('dialog').last().getByRole('button', { name: 'Save pour' }).click(); await p.waitForTimeout(400);
  await p.goto(oldUrl); await p.waitForSelector('.hero');
  await p.locator('.timeline button, .timeline-item', { hasText: /^Bottled/ }).first().click();
  const editSheet = p.getByRole('dialog').last();
  ok(await until(async () => (await editSheet.locator('h2').first().textContent()) === 'Edit bottling' && (await editSheet.getByLabel('Bottles filled').inputValue()) === '4'), 'the Bottled entry opens Edit bottling, filled in: 4 bottles');
  ok((await editSheet.getByRole('textbox', { name: 'Size', exact: true }).first().inputValue()) === '750' && (await editSheet.getByLabel('Bottled on').inputValue()) === '2026-10-01', 'with 750 mL and the bottling date, not today');
  await editSheet.getByLabel('Bottles filled').fill('6');
  await editSheet.getByRole('button', { name: 'Add another size' }).click();
  await editSheet.getByRole('group', { name: 'Bottle size 2' }).getByLabel('Bottles filled').fill('2');
  await editSheet.getByRole('group', { name: 'Bottle size 2' }).getByRole('combobox', { name: 'Unit' }).selectOption('ml');
  await editSheet.getByRole('group', { name: 'Bottle size 2' }).getByRole('textbox', { name: 'Size', exact: true }).fill('375');
  await editSheet.getByRole('button', { name: 'Save changes' }).click(); await editSheet.waitFor({ state: 'detached' });
  const after = await until(async () => { const c = await cellarOf(); return c.bottles.length === 2 ? c : null; });
  ok(after && JSON.stringify(after.bottles) === JSON.stringify([[2, 375, '2026-10-01'], [5, 750, '2026-10-01']]), 'saved: 6 × 750 mL (1 poured, so 5 left) and 2 × 375 mL');
  ok(/6 × 750 mL/.test(after.note) && /2 × 375 mL/.test(after.note), `the entry says so: ${after.note}`);
  await p.locator('.timeline button, .timeline-item', { hasText: /^Bottled/ }).first().click();
  ok(await until(async () => (await p.getByRole('dialog').last().getByRole('group', { name: 'Bottle size 2' }).count()) === 1), 'and opens again with both sizes');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
