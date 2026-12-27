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
// What came before a split is shared: changed on the batch that was split, followed by every split,
// folded away on a split's timeline. Sugar fed after the OG counts in a recipe saved from the batch.
// Splits saved by older versions, with an OG that fell behind or an extra OG entry, are put right.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const read = (store) => p.evaluate(async (store) => { const d = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); }); const all = await new Promise((r) => { const q = d.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); }); d.close(); return all; }, store);
  const write = (records) => p.evaluate(async (records) => { const d = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); }); const t = d.transaction(Object.keys(records), 'readwrite'); for (const [s, list] of Object.entries(records)) for (const x of list) t.objectStore(s).put(x); await new Promise((r) => { t.oncomplete = r; }); d.close(); }, records);
  const stat = async (label) => ((await p.locator('.stat', { has: p.locator('.stat-label', { hasText: new RegExp('^' + label) }) }).locator('.stat-value').first().textContent().catch(() => '')) ?? '').trim();
  const titles = async () => (await p.locator('.timeline-title').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
  const sheet = () => p.getByRole('dialog').last();
  const toggle = () => p.getByRole('button', { name: /^Before the split/ });
  const go = async (url, name) => { await p.goto(url); await p.waitForFunction((name) => document.querySelector('.topbar h1')?.textContent === name && document.querySelector('.hero'), name); };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  // Juice at 1.052, honey fed to 1.077, aiming for 10%, finished at 1.000
  const base = { createdAt: '2026-11-27T12:00:00.000Z', updatedAt: '2026-11-27T12:00:00.000Z', deletedAt: null };
  const line = { id: 'h', name: 'Raw honey', amount: '4 lb', quantity: '4', unit: 'lb', stage: 'primary' };
  const e = (id, type, date, value, more = {}) => ({ ...base, id, batchId: 'cran', type, date, value, note: '', ...more });
  await write({
    batches: [{ ...base, id: 'cran', name: 'Cranberry Apple', recipeId: null, beverageType: 'cyser', style: 'Cyser', status: 'secondary', startDate: '2026-11-27', volumeL: 7.570823568, volumeUnit: 'gal', og: 1.052, targetFG: 1, targetMode: 'abv', targetAbv: 10, ingredients: [line, { id: 'k', name: 'Sorbate', amount: '2 tsp', quantity: '2', unit: 'tsp', stage: 'aging' }], icon: 'apple', color: '#b3202a', rating: null, notes: '' }],
    events: [e('og', 'gravity', '2026-11-27T00:00', 1.052, { og: true }), e('hn', 'ingredient', '2026-11-27T14:00', null, { ingredient: 'Raw honey', amount: '4 lb', quantity: '4', unit: 'lb', ingredientLineId: 'h' }), e('feed', 'feeding', '2026-11-27T15:00', 1.077), e('g1', 'gravity', '2026-12-01T12:00', 1.012), e('fg', 'gravity', '2026-12-15T12:00', 1, { final: true })],
  });
  const parentUrl = BASE + '/#/batches/cran';
  await p.goto(parentUrl); await p.reload(); await p.waitForSelector('.hero');

  // 1. The recipe keeps the OG and what was fed, and finishes from both
  await p.getByRole('button', { name: 'Save as recipe' }).click();
  await sheet().getByRole('button', { name: /^Save/ }).last().click();
  await p.waitForURL(/#\/recipes\//); await p.waitForSelector('.stats');
  ok(await until(async () => (await stat('Target OG')) === '1.052' && (await p.locator('.stat-extra').first().textContent()) === '+25 pts fed'), 'the recipe says Target OG 1.052, +25 pts fed');
  ok((await stat('Finishes')) === '1.001', 'and finishes around 1.001, not 0.976');
  await p.screenshot({ path: `${out}/splithistory-1-recipe.png` });
  const recipeUrl = p.url();
  await p.goto(recipeUrl + '/edit'); await p.waitForSelector('form');
  const fed = p.getByRole('textbox', { name: /^Step feeding adds/ });
  ok((await fed.inputValue()) === '25' && (await p.getByText(/1\.052 comes to 1\.077 in all/).count()) === 1, 'its form has the 25 points, and what they come to');
  await fed.fill('35');
  ok(await until(async () => (await p.getByText(/Finishes around 1\.011/).count()) === 1), 'changing them moves where it finishes');
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.version-banner');
  ok(await until(async () => (await p.locator('.version-banner').textContent()).includes('Step feeding +25 pts → +35 pts')), 'and shows as a change to the version');

  // 2. Split it
  await go(parentUrl, 'Cranberry Apple');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Racked', exact: true }).click();
  await sheet().getByLabel('Racked into').selectOption({ label: 'Jar C · 1 gal · free' });
  await sheet().getByRole('button', { name: 'Add another vessel' }).click();
  await sheet().getByLabel('Racked into 2').selectOption({ label: 'Jar D · 1 gal · free' });
  await sheet().getByRole('button', { name: 'Save entry' }).click();
  await p.getByRole('dialog', { name: 'Make sub-batches?' }).getByRole('button', { name: /^Split into 2/ }).click();
  await p.waitForFunction(() => document.querySelector('.topbar')?.textContent.includes('Cranberry Apple A')); await p.waitForSelector('.hero');
  const aUrl = p.url();

  // 3. The shared history is folded under its own heading
  ok(await until(async () => (await toggle().getAttribute('aria-expanded')) === 'false' && (await titles()).length === 0), 'on a split, what came before it is folded away');
  ok((await p.getByText('Nothing logged since the split.').count()) === 1, 'and it says nothing was logged since');
  ok(/6 entries/.test(await toggle().textContent()), 'the heading counts the 6 shared entries');
  await p.getByRole('button', { name: 'Add entry' }).click();
  await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Note', exact: true }).click();
  await sheet().getByRole('textbox', { name: 'Note (optional)' }).fill('Clearing nicely');
  const when = sheet().locator('input[type=datetime-local]');
  const now = await when.inputValue();
  await when.fill('2026-12-02T12:00'); await sheet().getByRole('button', { name: 'Save entry' }).click();
  ok(await until(async () => /before the split on .* Log it on Cranberry Apple/.test((await sheet().getByRole('alert').textContent().catch(() => '')) ?? '')), 'an entry dated before the split is sent to the original batch');
  await when.fill(now); await sheet().getByRole('button', { name: 'Save entry' }).click();
  ok(await until(async () => (await titles()).join() === 'Note'), 'logged now, it is the only entry showing');
  await p.screenshot({ path: `${out}/splithistory-2-folded.png`, fullPage: true });
  await toggle().click();
  ok(await until(async () => (await p.locator('.before-split .timeline-row').count()) === 6 && (await titles()).length === 7), 'opened, the shared history is under it');
  await p.locator('.before-split').scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${out}/splithistory-3-open.png`, fullPage: true });
  await p.reload(); await p.waitForSelector('.hero');
  ok(await until(async () => (await toggle().getAttribute('aria-expanded')) === 'true'), 'and it stays open next time');
  // Tapped, a shared ingredient opens for editing on the original, scrolled to it
  await p.locator('.before-split').getByRole('button', { name: /^Added Raw honey, .* from Cranberry Apple$/ }).click();
  ok(await until(async () => (await p.locator('.topbar h1').textContent()) === 'Cranberry Apple' && (await sheet().getByLabel('Quantity').inputValue().catch(() => '')) === '4'), 'tapping the honey opens it for editing on the original');
  const row = p.locator('#entry-hn');
  const inView = () => row.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
  ok(await until(inView), 'scrolled to its place on the timeline');
  await p.screenshot({ path: `${out}/splithistory-5-opened.png` });
  await sheet().getByRole('button', { name: 'Close' }).click(); await sheet().waitFor({ state: 'detached' });
  ok((await inView()) && (await row.locator('button').first().evaluate((el) => el === document.activeElement)) && p.url() === parentUrl, 'closed, it is still there, and a reload would not open it again');
  await p.screenshot({ path: `${out}/splithistory-6-closed.png` });
  await p.goBack();
  ok(await until(async () => (await p.locator('.topbar h1').textContent()) === 'Cranberry Apple A' && (await p.getByRole('dialog').count()) === 0), 'and Back returns to the split');

  // 4. The split's form shows the shared parts read-only, and saving it adds no second OG
  await p.goto(aUrl + '/edit'); await p.waitForSelector('form');
  const ogField = p.getByRole('textbox', { name: 'Original gravity' });
  ok(await until(async () => (await ogField.inputValue()) === '1.052' && !(await ogField.isEditable()) && !(await p.getByLabel('Start date').isEditable())), "a split's OG and start date are read-only");
  const editor = p.locator('.ingredient-editor');
  ok((await editor.getByRole('button', { name: /Raw honey/ }).count()) === 0 && (await editor.getByRole('button', { name: /Sorbate/ }).count()) === 1, 'so is the honey already added; the sorbate still to add can be changed');
  await p.locator('.shared-note').scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${out}/splithistory-4-form.png` });
  await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await titles()).filter((t) => /^Original gravity/.test(t)).length === 1), 'saving it leaves one OG on the timeline');

  // 5. Changed on the original: OG to 1.077, step feed removed, honey to 5 lb. Both splits follow.
  await go(parentUrl, 'Cranberry Apple');
  ok((await toggle().count()) === 0, 'the original shows its timeline as it is');
  await p.getByRole('button', { name: /^Edit Original gravity/ }).click();
  await sheet().locator('input[name=gravity]').fill('1.077'); await sheet().locator('input[type=datetime-local]').fill('2026-11-27T15:00');
  await sheet().getByRole('button', { name: 'Save changes' }).click(); await sheet().waitFor({ state: 'detached' });
  await p.getByRole('button', { name: /^Edit Step feeding/ }).click();
  await sheet().getByRole('button', { name: 'Remove entry' }).click(); await sheet().getByRole('button', { name: 'Remove', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  await p.getByRole('button', { name: /^Edit Added Raw honey/ }).click();
  await sheet().getByLabel('Quantity').fill('5'); await sheet().getByRole('button', { name: 'Save changes' }).click(); await sheet().waitFor({ state: 'detached' });
  const splits = async () => (await read('batches')).filter((x) => x.parentId === 'cran' && !x.deletedAt);
  ok(await until(async () => { const s = await splits(); return s.length === 2 && s.every((x) => x.og === 1.077 && x.ingredients[0].amount === '2.5 lb' && x.ingredients[1].amount === '1 tsp'); }), 'both splits take the OG and their half of the honey');
  await go(aUrl, 'Cranberry Apple A');
  ok(await until(async () => (await stat('OG')) === '1.077' && (await stat('ABV')) === '10.1%'), 'the split shows OG 1.077 and 10.1%');

  // 6. The original takes entries from before the split, and only those
  await go(parentUrl, 'Cranberry Apple'); await p.getByRole('button', { name: 'Add entry' }).click();
  const kinds = p.getByRole('radiogroup', { name: 'What happened?' });
  ok((await kinds.getByRole('radio', { name: 'Racked', exact: true }).count()) === 0 && (await kinds.getByRole('radio', { name: 'Stage change', exact: true }).count()) === 0, 'no racking or stage changes on a batch that was split');
  await kinds.getByRole('radio', { name: 'pH and acid', exact: true }).click();
  await sheet().getByRole('textbox', { name: /pH/ }).first().fill('3.4');
  await sheet().locator('input[type=datetime-local]').fill('2027-06-01T12:00'); await sheet().getByRole('button', { name: 'Save entry' }).click();
  ok(await until(async () => /after the split/.test((await sheet().getByRole('alert').textContent().catch(() => '')) ?? '')), 'a later date is sent to the splits');
  await sheet().locator('input[type=datetime-local]').fill('2026-12-02T12:00'); await sheet().getByRole('button', { name: 'Save entry' }).click(); await sheet().waitFor({ state: 'detached' });
  await go(aUrl, 'Cranberry Apple A');
  ok(await until(async () => (await titles()).some((t) => /^pH 3\.4/.test(t))), 'an earlier one shows on the split');

  // 7. As older versions left it: one split's OG cleared, the other's behind with an OG entry of its own
  const [x, y] = await splits();
  await write({ batches: [{ ...x, og: null }, { ...y, og: 1.052 }], events: [{ ...base, id: 'extra', batchId: y.id, type: 'gravity', date: '2026-11-27T00:00', value: 1.052, note: '', og: true }] });
  for (const s of [x, y]) {
    await p.goto(`${BASE}/#/batches/${s.id}`); await p.reload(); await p.waitForSelector('.hero');
    ok(await until(async () => (await stat('OG')) === '1.077' && (await stat('ABV')) === '10.1%' && (await titles()).filter((t) => /^Original gravity/.test(t)).length === 1), `${s.name} is put right when BrewHive opens`);
  }

  // 8. The original deleted: a split keeps its OG, and can be changed on its own
  await go(parentUrl, 'Cranberry Apple'); await p.getByRole('button', { name: 'Delete', exact: true }).click(); await sheet().getByRole('button', { name: 'Delete batch' }).click(); await p.waitForSelector('.shelf-item');
  await p.goto(aUrl + '/edit'); await p.waitForSelector('form');
  ok(await until(async () => (await ogField.inputValue()) === '1.077' && (await ogField.isEditable())), 'with the original deleted, a split keeps its OG and can change it');

  ok(errors.length === 0, 'no console errors ' + errors.join(' | '));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
