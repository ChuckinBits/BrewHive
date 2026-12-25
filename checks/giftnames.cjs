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
// Who a gifted bottle went to: Given to in Log a pour, the names used before, and the bottle's pours.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  const sheet = () => p.getByRole('dialog');
  const kind = (name) => sheet().getByRole('button', { name, exact: true }).click();
  const field = () => sheet().getByLabel('Given to (optional)');
  const chips = async () => (await sheet().getByRole('group', { name: "Names you've used before" }).getByRole('button').allTextContents()).join('|');
  const chip = (name) => sheet().getByRole('button', { name, exact: true });
  const save = async (button) => { await sheet().getByRole('button', { name: button }).click(); await sheet().waitFor({ state: 'detached' }); };
  const row = (text) => p.locator('.timeline-row', { hasText: text });
  const pours = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('brewhive'); r.onsuccess = () => { const q = r.result.transaction('pours').objectStore('pours').getAll(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }));

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click();
  await p.goto(BASE + '/#/cellar'); await p.getByRole('link', { name: /First Traditional/ }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await row('Gifted 1 bottle to The neighbors').count()) === 1), 'a gifted pour says who it went to');

  // Only for gifts
  await p.getByRole('button', { name: 'Log a pour' }).click();
  ok((await field().count()) === 0, 'Drank has no Given to');
  await kind('Competition');
  ok((await field().count()) === 0, 'nor has Competition');
  await kind('Gifted');
  ok(await until(async () => (await field().count()) === 1 && (await chips()) === 'The neighbors|Jo'), 'Gifted has it, with the names used before, tasters too');

  // A new name
  await field().fill('Sam');
  ok(await until(async () => (await chip('The neighbors').count()) === 0), "names that don't match what's typed step aside");
  await save('Save pour');
  ok(await until(async () => (await row('Gifted 1 bottle to Sam').count()) === 1), 'a typed name shows in the pours');

  // Tapping a name, and tapping it again
  await p.getByRole('button', { name: 'Log a pour' }).click(); await kind('Gifted');
  ok(await until(async () => (await chips()) === 'Sam|The neighbors|Jo'), 'the latest name comes first');
  await chip('Sam').click();
  ok((await field().inputValue()) === 'Sam' && (await chip('Sam').getAttribute('aria-pressed')) === 'true', 'tapping a name fills it in');
  await p.screenshot({ path: out + '/giftnames.png' });
  await chip('Sam').click();
  ok((await field().inputValue()) === '', 'tapping it again clears it');
  await chip('The neighbors').click(); await kind('Drank'); await save('Save pour');
  ok(await until(async () => (await pours()).length === 5) && (await pours()).filter((x) => x.givenTo).length === 2, 'a name is not kept once the pour is not a gift');

  // Editing and clearing
  await p.getByRole('button', { name: /^Edit Gifted 1 bottle to Sam/ }).click();
  ok((await field().inputValue()) === 'Sam', 'editing a pour opens with its name');
  await field().fill('Priya'); await save('Save changes');
  ok(await until(async () => (await row('Gifted 1 bottle to Priya').count()) === 1 && (await row('to Sam').count()) === 0), 'the name can be changed');
  await p.getByRole('button', { name: /^Edit Gifted 1 bottle to Priya/ }).click(); await field().fill(''); await save('Save changes');
  ok(await until(async () => (await row('to Priya').count()) === 0 && (await p.locator('.timeline-title', { hasText: /^Gifted 1 bottle$/ }).count()) === 1), 'and left empty again');

  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
