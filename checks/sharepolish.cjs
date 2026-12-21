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
// The share sheet, polished: a spinner while the card is drawn, a Steps switch on every card,
// ingredients by stage when some go in later, editable text for every place, and a long recipe's
// steps running on in the caption.
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  const out = process.argv[2] || '/tmp';
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  const chip = (name) => p.getByRole('radiogroup', { name: 'Share to' }).getByRole('radio', { name, exact: true });
  const preview = p.locator('.share-preview img');
  const drawn = async () => !(await p.locator('.share-preview[aria-busy="true"]').count()) && (await preview.count()) === 1;
  const caption = () => p.locator('#share-text').inputValue();
  const copy = async (name) => { await p.getByRole('button', { name }).click(); await p.waitForTimeout(200); return p.evaluate(() => navigator.clipboard.readText()); };

  // Orchard Cyser: its cinnamon goes in at Secondary
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  ok(await until(drawn), 'the card is drawn');

  // A spinner while it's drawn again, over the last card
  await p.evaluate(() => { const orig = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (cb, ...a) { setTimeout(() => orig.call(this, cb, ...a), 1500); }; });
  await p.getByRole('button', { name: 'Dark' }).click();
  ok(await until(async () => (await p.getByRole('status').filter({ hasText: 'Drawing the card…' }).count()) === 1), 'while it is drawn again, a spinner says "Drawing the card…"');
  ok((await preview.count()) === 1 && (await p.locator('.share-preview-drawing').count()) === 1, 'over the last card, dimmed');
  ok(await until(drawn, 8000), 'and it goes once the new card is ready');
  ok(!(await p.getByRole('status').filter({ hasText: 'Drawing the card…' }).count()), 'no spinner left');
  await p.evaluate(() => location.reload());
  await p.getByRole('button', { name: 'Share recipe' }).click();

  // Steps: a switch, on at first, on every card
  for (const name of ['Instagram', 'X']) {
    await chip(name).click();
    ok((await p.getByRole('switch', { name: 'Steps' }).getAttribute('aria-checked')) === 'true', `${name}: the Steps switch is there and on`);
  }
  await chip('Instagram').click();
  ok(await until(async () => (await caption()).includes('Steps:\n1. Warm a little juice')), 'the caption carries the steps');
  ok((await caption()).includes('Ingredients:\nPrimary:\n• 1 gal Apple juice') && (await caption()).includes('Secondary:\n• 1 Cinnamon sticks'), 'and the ingredients by stage, as some go in at Secondary');
  ok(await until(drawn), 'drawn');
  let src = await preview.getAttribute('src');
  await p.getByRole('switch', { name: 'Steps' }).click();
  ok(await until(async () => (await drawn()) && (await preview.getAttribute('src')) !== src), 'Steps off draws the card again');
  ok(!(await caption()).includes('Steps:'), 'and takes them out of the caption');
  await chip('Messages').click();
  ok(!(await caption()).includes('\nSteps\n'), 'and out of the text, for every place');
  await p.getByRole('switch', { name: 'Steps' }).click();
  ok(await until(async () => (await caption()).includes('\nSteps\n1. Warm')), 'on again, they are back');
  ok((await caption()).includes('Ingredients\nPrimary:\n- 1 gal Apple juice'), 'plain text splits the ingredients by stage too');
  await chip('Reddit').click();
  ok((await caption()).includes('**Ingredients**\n\n*Primary*\n\n- 1 gal Apple juice'), 'and Reddit, with each stage in italics');

  // The text is shown and can be changed, for every place
  await chip('X').click();
  ok((await p.getByLabel('Caption').count()) === 1, 'X shows its caption');
  const count = () => p.locator('.share-count').textContent();
  const made = await caption();
  // X counts any link as 23 characters
  const counted = made.replace(/https:\/\/\S+/g, 'x'.repeat(23)).length;
  ok((await count()) === `${counted} / 280`, `with a count against X's 280 (${await count()})`);
  await p.getByLabel('Caption').fill('Brewing this again. ' + made);
  ok((await count()) === `${counted + 20} / 280`, 'the count follows what is typed');
  ok((await p.getByRole('button', { name: 'Reset' }).count()) === 1, 'Reset shows once it is changed');
  ok((await copy('Copy caption')).startsWith('Brewing this again. Orchard Cyser'), 'Copy caption copies the changed text');
  await chip('Bluesky').click();
  ok(!(await caption()).startsWith('Brewing') && !(await p.getByRole('button', { name: 'Reset' }).count()), 'another place has its own text');
  await chip('X').click();
  ok((await caption()).startsWith('Brewing this again.'), 'and coming back, the change is still there');
  await p.getByRole('button', { name: 'Reset' }).click();
  ok((await caption()) === made, 'Reset brings back the text it made');
  await p.getByLabel('Caption').fill('x'.repeat(290));
  ok(await until(async () => (await p.locator('.share-count-over').count()) === 1), 'past the limit, the count says so');
  await p.getByRole('button', { name: 'Reset' }).click();
  await p.getByRole('button', { name: 'Close' }).click();

  // A recipe with every ingredient in Primary has one plain list
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  await chip('Messages').click();
  ok(await until(async () => (await caption()).includes('Ingredients\n- 3 lb Clover honey')), 'all in Primary: no stage names');
  await p.getByRole('button', { name: 'Close' }).click();

  // A long recipe: the card shows what fits, and a short caption carries the steps it leaves out
  await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Orchard Cyser' }).first().click();
  await p.getByRole('link', { name: 'Edit recipe' }).click();
  await p.getByLabel('Steps').fill(Array.from({ length: 16 }, (_, i) => `Do part ${i + 1} and wait a day.`).join('\n'));
  await p.getByRole('button', { name: /^Save/ }).click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  // The new steps are an unsaved change: sharing saves a version first.
  await p.getByRole('dialog').getByRole('button', { name: /^Save (to|as) version \d+ and share$/ }).first().click();
  await chip('Threads').click();
  ok(await until(async () => /More steps:\n(\d+)\. Do part \1 and/.test(await caption()), 8000), 'Threads: the caption carries the steps the card leaves out, under "More steps:"');
  const first = Number((await caption()).match(/More steps:\n(\d+)\./)[1]);
  ok(first > 1 && (await caption()).includes('16. Do part 16') && !(await caption()).includes('\n1. Do part 1 '), `from step ${first} on, with their own numbers`);
  ok((await caption()).length <= 500, `within Threads' 500 (${(await caption()).length})`);
  await chip('Instagram').click();
  ok(await until(async () => (await caption()).includes('Steps:\n1. Do part 1 and') && (await caption()).includes('16. Do part 16')), 'Instagram has room for every step');
  await p.locator('.sheet').last().screenshot({ path: `${out}/share-polish.png` });

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
