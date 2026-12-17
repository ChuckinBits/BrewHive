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
// Changing a batch's volume offers to scale its ingredients: from a recipe's size, or the batch's own.
// Yeast stays as it is, counted ones round up, ones already added to the timeline stay, and Undo.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const all = (store) => p.evaluate((store) => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).getAll(); q.onsuccess = () => { res(q.result); r.result.close(); }; }; }), store);
  const list = async () => (await p.locator('.ingredient-editor').textContent()) ?? '';
  const note = () => p.locator('.scale-note');
  const volume = () => p.getByLabel('Volume', { exact: true });

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // 1. From a recipe for 1 gal
  await p.goto(BASE + '/#/recipes'); await p.getByText('First Traditional', { exact: true }).first().click();
  await p.getByRole('link', { name: 'Start a batch' }).click(); await p.waitForSelector('form');
  ok((await note().count()) === 0, 'at the recipe\'s volume, nothing to scale');
  await volume().fill('3');
  ok(await until(async () => /The recipe is for 1 gal\. Scale its ingredients to 3 gal\?/.test((await note().textContent()) ?? '')), 'changing the volume offers to scale: "The recipe is for 1 gal. Scale its ingredients to 3 gal?"');
  await p.screenshot({ path: `${out}/scale-offer.png` });
  await note().getByRole('button', { name: 'Scale ×3' }).click();
  let text = await list();
  ok(/9 lb/.test(text) && /3 gal, topped up/.test(text) && /12 g, split in 3/.test(text), 'honey, water and nutrient ×3, notes kept: ' + text.replace(/\s+/g, ' ').slice(0, 160));
  ok(/1 packet/.test(text), 'the yeast stays at 1 packet');
  ok(/Ingredients scaled ×3 to 3 gal\. Lalvin 71B kept as it is\./.test(await note().textContent()), 'it says so, and which stayed');
  await p.screenshot({ path: `${out}/scale-done.png` });
  await note().getByRole('button', { name: 'Undo' }).click();
  ok(await until(async () => /3 lb/.test(await list()) && /4 g, split in 3/.test(await list())), 'Undo puts the recipe\'s amounts back');
  ok(/Scale its ingredients to 3 gal/.test(await note().textContent()), 'and offers again');
  await note().getByRole('button', { name: 'Scale ×3' }).click();
  await volume().fill('2');
  ok(await until(async () => /The ingredients are for 3 gal\. Scale them to 2 gal\?/.test((await note().textContent()) ?? '')), 'changing it again offers from 3 gal');
  await note().getByRole('button', { name: /^Scale ×0\.67$/ }).click();
  text = await list();
  ok(/6 lb/.test(text) && /8 g/.test(text) && /2 gal, topped up/.test(text), 'scaled from the exact amounts: 6 lb, 8 g, 2 gal');
  await volume().fill('2.5');
  await note().getByRole('button', { name: 'Keep as is' }).click();
  ok((await note().count()) === 0, 'Keep as is leaves them');
  await volume().fill('2');
  await p.getByLabel('Name').fill('Scaled Traditional');
  await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  const made = (await all('batches')).find((x) => x.name === 'Scaled Traditional');
  ok(made && made.ingredients.map((l) => l.amount).join('|') === '6 lb|2 gal, topped up|1 packet|8 g, split in 3', 'the batch is saved with them: ' + made?.ingredients.map((l) => l.amount).join(', '));

  // 2. An existing batch: ones already added stay as they are
  await p.goto(BASE + '/'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel #2' }).first().click(); await p.waitForSelector('.hero');
  const id = p.url().match(/#\/batches\/([^/?]+)/)[1];
  await p.getByRole('link', { name: 'Edit batch' }).click(); await p.waitForSelector('form');
  await volume().fill('2');
  ok(await until(async () => /The ingredients are for 1 gal\. Scale them to 2 gal\? Ones already added stay as they are\./.test((await note().textContent()) ?? '')), 'editing a batch offers too, and says added ones stay');
  await note().getByRole('button', { name: 'Scale ×2' }).click();
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  const batch = (await all('batches')).find((x) => x.id === id);
  const amount = (name) => batch.ingredients.find((l) => l.name === name)?.amount;
  ok(amount('Pectic enzyme') === '1 tsp', 'the pectic enzyme, not added yet, is 1 tsp');
  ok(amount('Clover honey') === '3 lb' && amount('Lalvin EC-1118') === '1 packet', 'the honey, already added, and the yeast stay');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
