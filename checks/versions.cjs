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
// Recipe versions: the version tag, the unsaved changes banner (Save to the current version while
// nothing points to it, otherwise only Save as a new one), saving first before a batch or a share,
// the versions list (brew any version, restore, rename, delete, make a copy), Compare, steps drafted
// from a batch's timeline, and the quiet mode when versions are off.
(async () => {
  const out = process.argv[2] || '/tmp';
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const text = async (sel) => ((await p.locator(sel).first().textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const dialog = () => p.getByRole('dialog');
  const openBramble = async () => {
    await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click(); await p.waitForSelector('.hero');
  };
  const editHoney = async (amount) => {
    await p.getByRole('link', { name: 'Edit recipe' }).click();
    await p.locator('.staged-row', { hasText: 'Clover honey' }).click();
    await dialog().getByLabel('Quantity').fill(amount);
    await dialog().locator('button[type=submit]').click();
    await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  };
  const editAge = async (months) => {
    await p.getByRole('link', { name: 'Edit recipe' }).click();
    await p.getByLabel('Age for', { exact: true }).fill(String(months));
    await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForSelector('.hero');
  };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');

  // 1. The sample Bramble Melomel has two versions, and nothing unsaved
  await openBramble();
  ok(await until(async () => (await text('.hero-version')) === 'v2 · More honey · 2 versions ›'), 'the recipe says which version it is: ' + (await text('.hero-version')));
  ok((await p.getByRole('link', { name: 'Version 2 · More honey, 2 versions' }).count()) === 1, 'shown short, as v2, but read out as Version 2');
  ok((await p.locator('.version-banner').count()) === 0, 'with nothing unsaved, no banner');
  ok((await p.getByRole('link', { name: 'Start a batch' }).count()) === 1, 'and Start a batch is a plain link');

  // 2. An edit that matters: version 2 was brewed, so only a new version
  await editHoney('4');
  ok(await until(async () => (await text('.version-banner h2')) === 'Unsaved changes since v2'), 'changing the honey shows the banner');
  ok((await text('.version-banner-summary')) === 'Clover honey 3 lb → 4 lb', 'with what changed: ' + (await text('.version-banner-summary')));
  ok((await text('.version-banner-why')) === 'v2 was brewed in Bramble Melomel #2, so changes become a new version.', 'and why it has to be a new version');
  ok((await p.getByRole('button', { name: 'Save to version 2' }).count()) === 0 && (await p.getByRole('button', { name: 'Save as version 3' }).count()) === 1, 'only Save as version 3 is offered');
  await p.getByRole('button', { name: 'See changes' }).click();
  ok(await until(async () => (await dialog().locator('.diff-change').textContent()).includes('Clover honey 3 lb → 4 lb')), 'See changes lists it, marked as a change');
  await dialog().getByRole('button', { name: 'Close' }).click();
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-1-banner.png` });

  // 3. Save as version 3, named Sweeter
  await p.getByRole('button', { name: 'Save as version 3' }).click();
  await dialog().getByLabel('Name (optional)').fill('Sweeter');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-2-save.png` });
  await dialog().getByRole('button', { name: 'Save version 3' }).click();
  ok(await until(async () => (await text('.hero-version')) === 'v3 · Sweeter · 3 versions ›' && (await p.locator('.version-banner').count()) === 0), 'saved: Version 3 · Sweeter, and the banner goes');

  // 4. Version 3 isn't brewed yet: Save to version 3
  await editAge(9);
  ok(await until(async () => (await text('.version-banner h2')) === 'Unsaved changes to v3'), 'another change: "Unsaved changes to v3"');
  ok((await p.getByRole('button', { name: 'Save to version 3' }).count()) === 1 && (await p.getByRole('button', { name: 'Save as version 4' }).count()) === 1, 'with Save to version 3 and Save as version 4');
  await p.getByRole('button', { name: 'Save to version 3' }).click();
  ok(await until(async () => (await text('.hero-version')) === 'v3 · Sweeter · 3 versions ›' && (await p.locator('.version-banner').count()) === 0), 'Save to version 3 keeps three versions');

  // 5. Start a batch with unsaved changes asks first, and the batch says which version
  await editAge(10);
  await p.getByRole('button', { name: 'Start a batch' }).click();
  ok(await until(async () => (await dialog().getByRole('button', { name: 'Save to version 3 and start' }).count()) === 1), 'Start a batch asks: Save to version 3 and start');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-3-start.png` });
  await dialog().getByRole('button', { name: 'Save to version 3 and start' }).click(); await p.waitForSelector('form');
  await p.getByLabel('Name').fill('Bramble Melomel #3'); await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.locator('dd', { hasText: 'Bramble Melomel' }).first().textContent()).includes('v3 · Sweeter')), 'the batch says: Bramble Melomel · Version 3 · Sweeter');
  await openBramble();
  ok((await p.locator('.version-banner').count()) === 0, 'and the recipe has nothing unsaved');

  // 6. Now version 3 is brewed: changes become a new version. Discard puts it back.
  await editHoney('5');
  ok(await until(async () => (await text('.version-banner-why')).includes('v3 was brewed in Bramble Melomel #3')), 'once brewed, version 3 takes no more changes');
  await p.getByRole('button', { name: 'Discard' }).click(); await dialog().getByRole('button', { name: 'Discard changes' }).click();
  ok(await until(async () => (await p.locator('.version-banner').count()) === 0 && (await text('.staged-row:has-text("Clover honey")')).includes('4 lb')), 'Discard goes back to version 3: 4 lb of honey');

  // 7. The versions list
  await p.locator('.hero-version a').click(); await p.waitForSelector('.version-list');
  const cards = await p.locator('.version-card-top strong').allTextContents();
  ok(JSON.stringify(cards) === JSON.stringify(['v3 · Sweeter', 'v2 · More honey', 'v1 · Original']), 'every version, newest first: ' + cards.join(' | '));
  ok((await p.locator('.version-current .version-pill').first().textContent()) === 'Current', 'the current one is marked');
  ok((await p.locator('.version-card').nth(2).textContent()).includes('Bramble Melomel #1'), 'version 1 lists Bramble Melomel #1, brewed from it');
  ok((await p.locator('.version-card').nth(0).textContent()).includes('Bramble Melomel #3'), 'and version 3 the new batch');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-4-list.png`, fullPage: true });

  // 8. One version: its changes against the current one, and Start a batch from it
  await p.locator('.version-card-btn', { hasText: 'v1 · Original' }).click();
  ok(await until(async () => (await dialog().locator('.version-diff').textContent()).includes('Clover honey 4 lb → 2.5 lb')), 'version 1 against the current one: Clover honey 4 lb → 2.5 lb');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-5-version.png` });
  await dialog().getByRole('link', { name: 'Start a batch from version 1' }).click(); await p.waitForSelector('form');
  ok(await until(async () => (await p.locator('.staged-row', { hasText: 'Clover honey' }).first().textContent()).includes('2.5 lb')), 'a batch from version 1 starts with its 2.5 lb of honey');
  await p.getByLabel('Name').fill('Bramble Melomel #4'); await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.locator('dd', { hasText: 'Bramble Melomel' }).first().textContent()).includes('v1 · Original')), 'and says it came from Version 1 · Original');
  await openBramble();
  ok((await text('.hero-version')) === 'v3 · Sweeter · 3 versions ›', 'the recipe stays on version 3');

  // 9. Restore version 2: a new version 4, a copy of it
  await p.locator('.hero-version a').click(); await p.waitForSelector('.version-list');
  await p.locator('.version-card-btn', { hasText: 'v2 · More honey' }).click();
  await dialog().getByRole('button', { name: 'Restore' }).click();
  await p.getByRole('dialog', { name: 'Restore v2?' }).getByRole('button', { name: 'Restore' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await text('.hero-version')) === 'v4 · 4 versions ›' && (await text('.staged-row:has-text("Clover honey")')).includes('3 lb')), 'restored as version 4, with version 2\'s 3 lb of honey');

  // 10. Rename version 4, and delete version 2 with a warning about its batch
  await p.locator('.hero-version a').click(); await p.waitForSelector('.version-list');
  ok((await p.locator('.version-card').first().textContent()).includes('Restored from v2'), 'version 4 says it was restored from version 2');
  await p.locator('.version-card-btn', { hasText: 'v4' }).click();
  await dialog().getByRole('button', { name: 'Rename' }).click();
  await dialog().getByLabel('Name (optional)').fill('Back to basics'); await dialog().getByRole('button', { name: 'Save name' }).click();
  ok(await until(async () => (await p.locator('.version-card-top strong').first().textContent()) === 'v4 · Back to basics'), 'renamed: Version 4 · Back to basics');
  await dialog().getByRole('button', { name: 'Close' }).click();
  await p.locator('.version-card-btn', { hasText: 'v2 · More honey' }).click();
  await dialog().getByRole('button', { name: 'Delete', exact: true }).click();
  ok(await until(async () => /Bramble Melomel #2\. It keeps everything; it’ll just no longer link to it\./.test(await p.getByRole('dialog', { name: 'Delete v2?' }).textContent())), 'deleting warns that Bramble Melomel #2 was brewed from it');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-6-delete.png` });
  await dialog().getByRole('button', { name: 'Delete v2' }).click();
  ok(await until(async () => JSON.stringify(await p.locator('.version-card-top strong').allTextContents()) === JSON.stringify(['v4 · Back to basics', 'v3 · Sweeter', 'v1 · Original'])), 'gone, and the numbers stay: 4, 3, 1');
  await p.goto(BASE + '/#/batches'); await p.getByRole('button', { name: /^All/ }).click();
  await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.locator('dd', { hasText: 'Bramble Melomel' }).first().textContent()).includes('v2, since deleted')), 'Bramble Melomel #2 now says its version was deleted');

  // 11. Compare two versions side by side
  await openBramble(); await p.locator('.hero-version a').click(); await p.waitForSelector('.version-list');
  await p.getByRole('link', { name: 'Compare two versions' }).click(); await p.waitForSelector('.compare-table');
  await p.locator('select[name=compare-a]').selectOption('3');
  const diff = await p.locator('.compare-diff').allTextContents();
  ok(diff.some((r) => r.startsWith('Clover honey') && r.includes('4 lb') && r.includes('3 lb')), 'Compare shows the honey: 4 lb against 3 lb · ' + diff.join(' | '));
  ok(diff.some((r) => r.startsWith('Age for')), 'and the age');
  await p.getByLabel('Show everything, not only differences').check();
  ok(await until(async () => (await p.locator('.compare-table tbody tr').count()) > diff.length + 2), 'Show everything adds the rows that are the same');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-7-compare.png`, fullPage: true });

  // 12. Make a copy from version 3: a recipe of its own, credited
  await p.goBack(); await p.waitForSelector('.version-list');
  await p.locator('.version-card-btn', { hasText: 'v3 · Sweeter' }).click();
  await dialog().getByRole('button', { name: 'Make a copy' }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.locator('.topbar-title').textContent()) === 'Bramble Melomel (Sweeter)'), 'the copy is called Bramble Melomel (Sweeter)');
  ok(await until(async () => (await text('.hero-version:has-text("Based on")')) === 'Based on Bramble Melomel, v3 · Sweeter'), 'credited: Based on Bramble Melomel, version 3 · Sweeter');
  ok((await text('.hero-version a.version-tag')) === 'v1 · 1 version ›', 'and starts at version 1');

  // 13. Steps drafted from a batch's timeline, with notes or without; they become unsaved changes
  await p.goto(BASE + '/#/batches'); await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Update recipe' }).click();
  await dialog().getByLabel('Draft steps from this batch’s timeline').check();
  const drafted = await dialog().locator('.drafted-steps li').allTextContents();
  ok(drafted.some((s) => s === 'Pitch Lalvin EC-1118.') && drafted.includes('Add Fermaid O on days 2 and 4.'), 'drafted from the timeline, without amounts or days, except for the nutrients added twice: ' + drafted.join(' | '));
  ok(!drafted.some((s) => /Punched down/.test(s)), 'notes left out');
  // Unticked, the recipe won't list the nutrients, so the steps say how much.
  const fermaid = dialog().getByLabel(/^Added Fermaid O/);
  await fermaid.uncheck();
  ok(await until(async () => { const s = await dialog().locator('.drafted-steps li').allTextContents(); return s.includes('Add Fermaid O (3 g, split in 2) on day 2.') && s.includes('Add Fermaid O (1.5 g) on day 4.'); }), 'left off the recipe’s ingredients, Fermaid O keeps its amounts in the steps');
  await fermaid.check();
  await dialog().getByLabel('Include days').check();
  ok(await until(async () => (await dialog().locator('.drafted-steps li').allTextContents()).includes('Days 2 and 4: Add Fermaid O.')), 'Include days starts the steps with their days');
  ok(!(await dialog().locator('.drafted-steps li').allTextContents()).some((s) => /^Day 1:/.test(s)), 'but never “Day 1”');
  await dialog().getByLabel('Include days').uncheck();
  await dialog().getByLabel('Include notes').check();
  ok(await until(async () => (await dialog().locator('.drafted-steps li').allTextContents()).some((s) => /Punched down the fruit cap/.test(s))), 'Include notes brings in the note');
  await p.waitForTimeout(350); await p.screenshot({ path: `${out}/versions-8-steps.png` });
  await dialog().getByRole('button', { name: 'Add to the steps' }).click();
  await dialog().getByRole('button', { name: /^Update recipe/ }).click(); await p.waitForTimeout(400);
  await openBramble();
  ok(await until(async () => (await p.locator('.steps-list li').allTextContents()).some((s) => /Pitch Lalvin EC-1118/.test(s))), 'the recipe has the drafted steps after its own');
  ok(await until(async () => (await p.locator('.version-banner').count()) === 1), 'as unsaved changes, ready to save as a version');

  // 14. Versions off (Advanced › Customize): quiet. No tag or banner, and starting a batch saves the
  // changes for you: into the current version while nothing points to it, otherwise as a new one.
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: /^Customize/ }).click();
  await p.getByRole('switch', { name: /^Recipe versions/ }).click();
  await openBramble();
  ok(await until(async () => (await p.locator('.hero-version').count()) === 0 && (await p.locator('.version-banner').count()) === 0), 'with versions off: no version tag, no banner');
  const quietBatch = async (name) => {
    await p.getByRole('link', { name: 'Start a batch' }).click(); await p.waitForSelector('form');
    await p.getByLabel('Name').fill(name); await p.getByRole('button', { name: 'Start batch' }).click(); await p.waitForSelector('.hero');
  };
  await quietBatch('Bramble Melomel #5');
  ok(!(await p.locator('dd', { hasText: 'Bramble Melomel' }).first().textContent()).includes(' · v'), 'the batch shows no version either');
  await openBramble(); await editAge(12);
  ok((await p.locator('.version-banner').count()) === 0, 'an edit saves quietly');
  await quietBatch('Bramble Melomel #6');
  await p.goto(BASE + '/#/settings'); await p.getByRole('button', { name: /^Customize/ }).click();
  await p.getByRole('switch', { name: /^Recipe versions/ }).click();
  await openBramble();
  ok(await until(async () => (await text('.hero-version')) === 'v5 · 4 versions ›'), 'turned back on: #5 took version 4, unbrewed till then, and #6 a new version 5: ' + (await text('.hero-version')));
  await p.locator('.hero-version a').click(); await p.waitForSelector('.version-list');
  ok((await p.locator('.version-card').first().textContent()).includes('Saved when Bramble Melomel #6 started'), 'the list says version 5 was saved when #6 started');
  ok((await p.locator('.version-card').nth(1).textContent()).includes('Bramble Melomel #5'), 'and version 4 lists #5');

  // 15. Simple mode is quiet too
  await p.goto(BASE + '/#/settings'); await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Simple' }).click();
  await openBramble();
  ok(await until(async () => (await p.locator('.hero-version').count()) === 0), 'Simple mode shows no versions');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
