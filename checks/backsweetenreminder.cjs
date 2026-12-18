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
// "Backsweeten or bottle" (the reminder suggested after stabilizing): Done asks which, backsweetening
// ticks it off, and splitting a batch gives each sub-batch its own copy (undoing brings one back).
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sheet = () => p.getByRole('dialog').last();
  const card = p.locator('.reminders-card');
  const items = (loc) => loc.locator('.due-item').filter({ hasText: 'Backsweeten or bottle' });
  const due = p.locator('#due-drop');
  const bell = p.locator('.due-bell');
  const openDue = async () => { await bell.waitFor(); if ((await bell.getAttribute('aria-expanded')) === 'false') await bell.click(); await due.waitFor(); };
  const open = async (url) => { await p.goto(url); await p.waitForSelector('.hero'); };

  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  await p.getByRole('link', { name: /Bramble Melomel #2/ }).click(); await p.waitForSelector('.hero');
  const parentUrl = p.url();

  // 1. Stabilize, and take the suggested "Backsweeten or bottle", due an hour ago
  await p.getByRole('button', { name: 'Add entry' }).click();
  await sheet().getByRole('radio', { name: 'Stabilized' }).click();
  await sheet().getByRole('button', { name: 'Save entry' }).click();
  await until(async () => (await p.getByRole('dialog').count()) === 0 || (await sheet().getByRole('button', { name: /^Keep it in/ }).count()) > 0);
  if (await p.getByRole('dialog').count()) await sheet().getByRole('button', { name: /^Keep it in/ }).click();
  const bar = p.locator('.suggest-bar');
  ok(await until(async () => /Backsweeten or bottle in 2 days/.test(await text(bar))), 'stabilized: "Backsweeten or bottle in 2 days?"');
  await bar.getByRole('button', { name: 'Change' }).click();
  await sheet().getByRole('button', { name: 'Pick…' }).click();
  await sheet().getByLabel('Due').fill(local(new Date(Date.now() - 3600_000)));
  await sheet().getByRole('button', { name: 'Add reminder' }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await items(card).count()) === 1), 'the batch has "Backsweeten or bottle"');

  // 2. Rack into Jars C and D and split: each sub-batch gets the reminder, the split batch keeps none
  const splitInto = async (rackFrom) => {
    await rackFrom();
    const d = p.getByRole('dialog').last();
    await d.getByLabel('Amount in Jar C').fill('0.5'); await d.getByLabel('Amount in Jar D').fill('0.5');
    await d.getByRole('button', { name: /^(Log racking|Save entry)$/ }).click();
    const split = p.getByRole('dialog', { name: 'Make sub-batches?' });
    await split.getByRole('button', { name: 'Split into 2 batches' }).click();
    await p.waitForURL((u) => u.toString() !== parentUrl); await p.waitForSelector('.hero');
    return p.url();
  };
  const aUrl = await splitInto(async () => {
    await p.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Secondary' }).click();
    const rack = p.getByRole('dialog', { name: 'Racked into a new vessel?' });
    await rack.getByLabel('Racked into').selectOption({ label: 'Jar C · 1 gal · free' });
    await rack.getByRole('button', { name: 'Add another vessel' }).click();
    await rack.getByLabel('Racked into 2').selectOption({ label: 'Jar D · 1 gal · free' });
  });
  ok(await until(async () => (await text(p.locator('.topbar'))).includes('Bramble Melomel #2 A') && (await items(card).count()) === 1), 'split: Bramble Melomel #2 A has its own "Backsweeten or bottle"');
  await open(parentUrl);
  ok(await until(async () => (await p.locator('.split-note').count()) === 1 && (await card.count()) === 0), 'and the split batch has no reminders left');
  await p.goto(BASE + '/#/'); await openDue();
  ok(await until(async () => (await items(due).count()) === 2 && /Bramble Melomel #2 A/.test(await text(due)) && /Bramble Melomel #2 B/.test(await text(due))), 'Due has one for A and one for B');
  await p.screenshot({ path: `${out}/backsweetenreminder-1-due.png` });

  // 3. Undo split: the batch gets one back, not two
  await open(parentUrl);
  await p.getByRole('button', { name: 'Undo split' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Undo split' }).click();
  ok(await until(async () => (await p.locator('.step-on').count()) === 1 && (await items(card).count()) === 1), 'Undo split: the batch has one "Backsweeten or bottle" again');

  // 4. Split again, from a Racked entry
  const aAgain = await splitInto(async () => {
    await p.getByRole('button', { name: 'Add entry' }).click();
    await p.getByRole('radiogroup', { name: 'What happened?' }).getByRole('radio', { name: 'Racked', exact: true }).click();
    const d = p.getByRole('dialog').last();
    await d.getByLabel('Racked into').selectOption({ label: 'Jar C · 1 gal · in it now' });
    await d.getByRole('button', { name: 'Add another vessel' }).click();
    await d.getByLabel('Racked into 2').selectOption({ label: 'Jar D · 1 gal · in it now' });
  });
  ok(aAgain !== aUrl && (await until(async () => (await items(card).count()) === 1)), 'split again: A has it');

  // 5. Done on A's asks which: Backsweeten opens Sugar added, not ticked to ferment
  await items(card).getByRole('button', { name: 'Done' }).click();
  const choose = p.getByRole('dialog', { name: 'Backsweeten or bottle' });
  ok(await until(async () => (await choose.count()) === 1 && (await choose.getByRole('button', { name: 'Backsweeten' }).count()) === 1 && (await choose.getByRole('button', { name: 'Bottle' }).count()) === 1), 'Done asks: Backsweeten or Bottle');
  await p.screenshot({ path: `${out}/backsweetenreminder-2-choose.png` });
  await choose.getByRole('button', { name: 'Backsweeten' }).click();
  const entry = sheet();
  ok(await until(async () => (await choose.count()) === 0 && (await entry.getByRole('radio', { name: 'Sugar added', checked: true }).count()) === 1 && !(await entry.getByLabel(/^This will ferment/).isChecked())), 'Backsweeten: Sugar added, not ticked to ferment');
  await entry.getByRole('button', { name: 'Save entry' }).click();
  ok(await until(async () => (await p.getByRole('dialog').count()) === 0 && (await p.locator('.timeline-title', { hasText: /Backsweetened|Sugar added/ }).count()) >= 1), 'saved on the timeline');
  ok(await until(async () => (await items(card).count()) === 0), 'and backsweetening ticked A\'s reminder off');

  // 6. B's is still there: Done, Bottle opens bottling
  await p.goto(BASE + '/#/'); await openDue();
  ok(await until(async () => (await items(due).count()) === 1 && /Bramble Melomel #2 B/.test(await text(items(due)))), 'Due still has B\'s');
  await items(due).getByRole('button', { name: 'Done' }).click();
  await p.getByRole('dialog', { name: 'Backsweeten or bottle' }).getByRole('button', { name: 'Bottle' }).click();
  ok(await until(async () => (await text(p.locator('.topbar'))).includes('Bramble Melomel #2 B') && (await p.getByRole('dialog', { name: 'Bottle this batch' }).count()) === 1), 'on B, Bottle opens bottling');

  ok(errors.length === 0, 'no console errors ' + errors.join(' | '));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
