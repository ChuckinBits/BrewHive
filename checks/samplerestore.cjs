const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// Sample data is added once: Settings then has no Add sample data. Deleting a sample batch or recipe
// brings Restore sample data, which puts back only what was deleted, with its timeline.
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 6000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
  const add = p.getByRole('button', { name: 'Add sample data' });
  const restore = p.getByRole('button', { name: 'Restore sample data' });
  const clear = p.getByRole('button', { name: 'Clear the sample data' });
  const toast = async (t) => { await p.getByText(t, { exact: true }).last().waitFor(); };
  /** What's kept in each store (not deleted), as id lists. */
  const kept = () => p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const read = {};
    for (const s of ['batches', 'recipes', 'cellar', 'equipment', 'events', 'pours', 'reminders', 'stock', 'shopping', 'packaging']) {
      const all = await new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); });
      read[s] = all.filter((x) => !x.deletedAt).map((x) => x.id).sort();
    }
    db.close();
    return read;
  });
  const settings = async () => { await p.goto(BASE + '/#/settings'); await p.getByRole('heading', { name: 'Sample data and erasing' }).waitFor(); };
  const remove = async (list, name, open, confirm, done) => {
    await p.goto(BASE + list); await p.locator('.shelf-item', { hasText: name }).first().click();
    await p.getByRole('button', { name: open, exact: true }).first().click();
    await p.getByRole('dialog').getByRole('button', { name: confirm }).click(); await toast(done);
  };

  await settings();
  ok((await add.count()) === 1 && (await restore.count()) === 0 && (await clear.count()) === 0, 'no samples yet: only Add sample data');
  await add.dblclick(); await toast('Sample data added');
  ok(await until(async () => (await add.count()) === 0 && (await clear.count()) === 1) && (await restore.count()) === 0, 'once added, Add is gone and Clear is there');
  const first = await kept();
  ok(first.batches.length === 11 && first.recipes.length === 3, 'a double tap adds them once: 11 batches, 3 recipes');
  await p.screenshot({ path: out + '/samples-added.png' });

  await remove('/#/', 'Winter Spice', 'Delete', 'Delete batch', 'Batch deleted');
  await remove('/#/recipes', 'Orchard Cyser', 'Delete', 'Delete recipe', 'Recipe deleted');
  const less = await kept();
  ok(less.batches.length === 10 && less.recipes.length === 2, 'a sample batch and a sample recipe deleted');
  await settings();
  ok(await until(async () => (await restore.count()) === 1) && (await add.count()) === 0, 'Settings has Restore sample data, and no Add');
  await restore.scrollIntoViewIfNeeded(); await p.screenshot({ path: out + '/samples-restore.png' });
  await restore.click(); await toast('Sample data restored');
  ok(JSON.stringify(await kept()) === JSON.stringify(first), 'restoring puts back just those two: everything is as it was, with nothing doubled');
  ok(await until(async () => (await restore.count()) === 0), 'and Restore goes');
  await p.goto(BASE + '/#/'); await p.locator('.shelf-item', { hasText: 'Winter Spice' }).click();
  ok(await until(async () => (await p.getByText('Into the oak barrel, onto the spices').count()) > 0), 'the batch has its timeline');

  // Every sample batch deleted: the empty shelf restores rather than adding a second set of recipes
  await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const tx = db.transaction('batches', 'readwrite'); const s = tx.objectStore('batches');
    s.getAll().onsuccess = (e) => { for (const x of e.target.result) s.put({ ...x, deletedAt: new Date().toISOString() }); };
    await new Promise((r) => { tx.oncomplete = r; }); db.close();
  });
  await p.reload();
  await p.goto(BASE + '/#/'); await restore.click(); await toast('Sample data restored');
  ok(JSON.stringify(await kept()) === JSON.stringify(first), 'an emptied shelf offers Restore too, with no second set of recipes');

  await settings(); await clear.click();
  await p.getByRole('dialog').getByRole('button', { name: 'Clear the sample data' }).click(); await toast('Sample data cleared');
  ok(await until(async () => (await add.count()) === 1 && (await restore.count()) === 0 && (await clear.count()) === 0), 'cleared: Add is back, with no Restore');
  await add.click(); await toast('Sample data added');
  const again = await kept();
  ok(again.batches.length === 11 && again.recipes.length === 3, 'and adds one set again');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
