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
// Styles: cider has a list, a style of your own is kept (it was a form inside a form, which never
// told the app), and something without a style shows its type.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  const type = p.locator('select', { has: p.locator('option[value="wine"]') }).first();
  const style = p.locator('form.form .select-button[aria-haspopup="dialog"]').last();
  const sheet = p.getByRole('dialog', { name: 'Choose a style' });
  const heroSays = (start) => until(async () => (await p.locator('.hero-sub').count()) === 1 && (await p.locator('.hero-sub').innerText()).startsWith(start));
  const start = async (hash, name, kind) => {
    await p.goto(BASE + '/#' + hash);
    await until(async () => (await p.locator('form.form input[type=text]').first().inputValue().catch(() => 'x')) === '');
    await p.locator('form.form input[type=text]').first().fill(name);
    await type.selectOption(kind);
  };
  const save = () => p.locator('form.form > button[type=submit], form.form .button-row button[type=submit]').last().click();
  const own = async (text, enter) => {
    await style.click();
    await sheet.locator('input[name=custom-style]').fill(text);
    if (enter) await p.keyboard.press('Enter');
    else await sheet.getByRole('button', { name: 'Use this style' }).click();
    return (await until(async () => (await sheet.count()) === 0)) && (await style.innerText()).trim() === text;
  };

  await p.goto(BASE + '/'); await p.waitForSelector('.empty');
  await start('/batches/new', 'Plain', 'cider'); await save();
  ok(await heroSays('Cider · '), 'a cider without a style says Cider');
  await start('/batches/new', 'Listed', 'cider'); await style.click();
  const names = await sheet.locator('.style-choice strong').allTextContents();
  ok(names.length === 13 && names[0] === 'Modern' && names.includes('Ice cider') && names.includes('Perry'), 'cider has its own styles');
  await p.screenshot({ path: out + '/styles-cider.png' });
  await sheet.getByRole('button', { name: /^English/ }).click(); await save();
  ok(await heroSays('English · '), 'one from the list is kept');

  await start('/batches/new', 'Mine', 'mead');
  ok(await own('Session cyser'), 'Something else fills in the style, on a mead');
  ok((await p.locator('form.form input[type=text]').first().inputValue()) === 'Mine', 'and leaves the rest of the form alone');
  await save();
  ok(await heroSays('Session cyser · '), 'and it is saved');
  await start('/batches/new', 'Skins', 'wine');
  ok((await own('Orange wine', true)) && p.url().endsWith('/batches/new'), 'Enter does the same on a wine, without saving the batch');
  await save();
  ok(await heroSays('Orange wine · '), 'and it is saved too');

  await start('/recipes/new', 'Plain recipe', 'wine'); await save();
  ok(await heroSays('Wine'), 'a wine recipe without a style says Wine');
  await start('/recipes/new', 'My recipe', 'cider');
  ok(await own('Farmhouse'), 'Something else on a recipe'); await save();
  ok(await heroSays('Farmhouse'), 'is saved');

  await start('/cellar/new', 'Bought bottles', 'cider'); await save();
  ok(await heroSays('Cider · '), 'bottles added by hand can be a cider');
  await p.getByRole('link', { name: 'Edit cellar entry' }).click(); await type.waitFor();
  ok((await type.inputValue()) === 'cider', 'and still are when edited');
  ok(await own('Farmhouse'), 'Something else on bottles'); await save();
  ok(await heroSays('Farmhouse · '), 'is saved as well');

  // Bottles from before they had a type of their own go by their batch.
  const id = await p.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const all = (s) => new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
    const batch = (await all('batches')).find((x) => x.name === 'Plain');
    const { beverageType, ...entry } = (await all('cellar'))[0];
    const tx = db.transaction('cellar', 'readwrite');
    tx.objectStore('cellar').put({ ...entry, id: 'from-batch', name: 'From the batch', batchId: batch.id, style: '' });
    await new Promise((res) => { tx.oncomplete = res; });
    db.close();
    return 'from-batch';
  });
  await p.goto(BASE + '/#/cellar/' + id); await p.reload();
  ok(await heroSays('Cider · '), "bottles go by their batch's type");
  await p.goto(BASE + `/#/cellar/${id}/edit`); await type.waitFor();
  ok((await type.inputValue()) === 'cider', 'also when edited');
  await p.screenshot({ path: out + '/styles-bottles.png' });
  ok(errors.length === 0, 'no errors: ' + errors.join('; '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
