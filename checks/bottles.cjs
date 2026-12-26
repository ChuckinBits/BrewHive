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
// Bottles and supplies: the common set, buying (average price), free and saved, broken, counting,
// bottling a batch (taking bottles, corks and capsules, and their price per bottle), keeping the
// empties from a pour, the shopping list, and Plan bottling.
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const out = process.argv[2] || '/tmp';
  const sheet = () => p.getByRole('dialog').last();
  const text = async (loc) => ((await loc.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const open = async (hash) => { await p.goto(BASE + '/' + hash); await p.waitForTimeout(500); };
  const section = () => p.getByRole('region', { name: 'Bottles and supplies' });
  const countOf = async (name) => (await text(section().locator('.library-row', { hasText: name }).locator('.pack-count'))).replace(/\D+$/, '').replace(/Low|Out/, '');
  const page = async (name) => { await open('#/equipment'); await section().getByRole('link', { name: new RegExp(name) }).click(); await p.waitForSelector('.stock-big'); };
  const big = () => text(p.locator('.stock-big'));
  const entrySheet = async (button, fill) => {
    await p.getByRole('button', { name: button, exact: true }).click();
    await fill(sheet());
    await sheet().locator('button[type="submit"]').click(); await sheet().waitFor({ state: 'detached' });
  };

  // 1. The common set, at none
  await open('#/equipment');
  await section().getByRole('button', { name: 'Add common bottles and supplies' }).click();
  ok(await until(async () => (await section().locator('.library-row').count()) === 8), 'Add common bottles and supplies adds 8');
  ok((await section().locator('.library-name').allTextContents()).join('|') === '12 oz flip-tops|16 oz flip-tops|375 ml wine bottles|750 ml wine bottles|#8 corks|#9 corks|Crown caps|Shrink capsules', 'bottles first, then corks, caps and capsules, including #8 corks');
  ok((await section().locator('.stock-pill').count()) === 0, 'none says Low or Out before it has any history');

  // 2. The worked example: $12 for 12, $24 for 12 averages $1.50
  await page('750 ml wine bottles');
  await entrySheet('+ Add', async (d) => { await d.getByLabel('How many').fill('12'); await d.getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Total' }).click(); await d.getByLabel('Price', { exact: true }).fill('12'); });
  ok(await until(async () => (await big()) === '12 empty' && /\$1\.00 each average/.test(await text(p.locator('.stock-facts')))), 'bought 12 for $12: 12 empty, $1.00 each');
  await p.getByRole('button', { name: '+ Add', exact: true }).click();
  await sheet().getByLabel('How many').fill('12'); await sheet().getByLabel('Price', { exact: true }).fill('24');
  ok(await until(async () => (await text(sheet().locator('.stock-preview'))) === "You'll have 24. Average becomes $1.50 (was $1.00)."), 'the sheet says the new average: $1.50');
  await sheet().locator('button[type="submit"]').click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => /\$1\.50 each average · last bought at \$2\.00/.test(await text(p.locator('.stock-facts')))), '$1.50 each average, last bought at $2.00');

  // 3. Broken, free or saved, counted
  await entrySheet('− Remove', async (d) => { await d.getByLabel('How many').fill('2'); await d.getByLabel('Note (optional)').fill('Dropped two'); });
  ok(await until(async () => (await big()) === '22 empty'), 'broke 2: 22 empty');
  await p.getByRole('button', { name: '+ Add', exact: true }).click();
  await sheet().getByRole('group', { name: 'How you got them' }).getByRole('button', { name: 'Free or saved' }).click();
  await sheet().getByLabel('How many').fill('4');
  ok(await until(async () => (await text(sheet().locator('.stock-preview'))) === "You'll have 26. They join at the average, $1.50."), 'free or saved join at the average');
  await sheet().locator('button[type="submit"]').click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await big()) === '26 empty' && /\$1\.50 each average/.test(await text(p.locator('.stock-facts')))), '26 empty, still $1.50');
  await entrySheet('Count', async (d) => d.getByLabel('How many you have').fill('25'));
  ok(await until(async () => (await big()) === '25 empty'), 'counted: 25 empty');
  ok((await p.locator('.stock-history .stock-row strong').allTextContents()).join('|') === 'Counted 25|Added 4 free or saved|Broke 2|Bought 12 · $24.00|Bought 12 · $12.00', 'the history, newest first');
  await p.getByRole('button', { name: 'Set a low warning' }).click(); await sheet().getByLabel('Warn me under').fill('12'); await sheet().getByRole('button', { name: 'Save' }).click(); await sheet().waitFor({ state: 'detached' });
  await p.screenshot({ path: out + '/bottles-page.png', fullPage: true });

  // Corks at $0.20, capsules at $0.10
  await page('#9 corks');
  await entrySheet('+ Add', async (d) => { await d.getByLabel('How many').fill('30'); await d.getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Total' }).click(); await d.getByLabel('Price', { exact: true }).fill('6'); });
  await page('Shrink capsules');
  await entrySheet('+ Add', async (d) => { await d.getByLabel('How many').fill('8'); await d.getByLabel('Price', { exact: true }).fill('0.80'); });
  ok(await until(async () => (await big()) === '8 on hand'), 'capsules: 8 on hand');

  // 4. Bottling takes them, and keeps their price per bottle
  await open('#/settings'); await p.getByRole('button', { name: 'Add sample data' }).click(); await p.waitForTimeout(900);
  await open('#/equipment');
  ok((await section().locator('.library-row').count()) === 8, 'sample data adds no bottles when you have your own');
  await open('#/'); await p.getByRole('link', { name: /Winter Spice/ }).first().click(); await p.waitForSelector('.hero');
  const batchUrl = p.url();
  await p.getByRole('button', { name: 'Plan bottling' }).click();
  const planCount = (n) => sheet().getByRole('group', { name: `Bottle size ${n}` }).getByRole('textbox', { name: /^Bottles filled/ });
  ok(await until(async () => (await sheet().getByLabel('From your bottles').inputValue()) !== '' && (await planCount(1).inputValue()) === '5'), 'Plan bottling: 750 ml bottles, about 5 from 1 gal');
  ok((await sheet().getByRole('group', { name: 'Bottle size 1' }).getByRole('textbox', { name: 'Size' }).inputValue()) === '750', 'with the same fields as bottling: From your bottles, then Bottles filled, Size and Unit');
  ok(/^Total: 3\.75 L of 3\.79 L/.test(await text(sheet().locator('.bottle-total'))), 'and the same guide: Total: 3.75 L of 3.79 L');
  await planCount(1).fill('10');
  ok(await until(async () => /untick Auto-calculate bottles/.test(await text(sheet().getByRole('alert')).catch(() => ''))), '10 × 750 mL is more than 1 gal holds: untick Auto-calculate to plan it');
  await sheet().getByRole('checkbox', { name: /Auto-calculate bottles/ }).uncheck();
  await sheet().getByLabel('Closed with').selectOption({ label: '#9 corks · 30 on hand' });
  await sheet().getByRole('button', { name: 'Add an extra, like a capsule' }).click();
  ok(!(await sheet().getByRole('combobox', { name: 'Extra', exact: true }).locator('option').allTextContents()).some((t) => t.startsWith('#9 corks')), 'an extra can be anything but what it is closed with');
  await sheet().getByRole('combobox', { name: 'Extra', exact: true }).selectOption({ label: 'Shrink capsules · 8 on hand' });
  ok((await sheet().getByRole('button', { name: 'Add another extra' }).count()) === 1, 'and there can be more extras');
  await sheet().getByRole('button', { name: 'Add another size' }).click();
  const second = sheet().getByRole('group', { name: 'Bottle size 2' });
  ok(await until(async () => (await planCount(2).inputValue()) === '0'), 'another size starts at 0');
  await second.getByLabel('From your bottles').selectOption({ label: '375 ml wine bottles · 0 empty' }); await planCount(2).fill('4');
  ok(await until(async () => /4 × 375 ml wine bottlesYou have 0, 4 short/.test(await text(sheet().getByRole('list', { name: 'What it takes' })))), 'another size: 4 × 375 ml bottles, 4 short');
  ok(/^Total: 9 L of 3\.79 L/.test(await text(sheet().locator('.bottle-total'))) && (await sheet().locator('.warning').count()) === 1, 'a guide to the volume: Total: 9 L of 3.79 L, with a warning that it is more than the batch holds');
  await second.getByRole('button', { name: 'Remove this size' }).click();
  // A custom size, as in bottling: tracked, it goes on the list as new bottles
  await sheet().getByRole('button', { name: 'Add another size' }).click();
  await second.getByRole('combobox', { name: 'Unit' }).selectOption('l'); await planCount(2).fill('1');
  ok(await until(async () => (await second.getByLabel('From your bottles').inputValue()) === '' && (await second.getByRole('checkbox', { name: /Track these bottles/ }).count()) === 1), 'a 1 L size you have none of: None, and asks to track them');
  await second.getByRole('checkbox', { name: /Track these bottles/ }).check();
  ok(await until(async () => /1 × 1 L bottlesYou have 0, 1 short/.test(await text(sheet().getByRole('list', { name: 'What it takes' })))), 'ticked: 1 × 1 L bottles, 1 short');
  ok(/10 × Shrink capsulesYou have 8, 2 short/.test(await text(sheet().getByRole('list', { name: 'What it takes' }))), 'what is short: capsules, 2');
  await sheet().getByRole('button', { name: "Add what's short to your shopping list" }).click(); await sheet().waitFor({ state: 'detached' });

  await p.getByRole('button', { name: 'Bottle this batch' }).click();
  const d = sheet();
  ok(await until(async () => (await d.getByLabel('From your bottles').locator('option:checked').textContent()) === '750 ml wine bottles · 25 empty'), 'bottling starts at the matching bottles');
  const size = d.getByRole('textbox', { name: 'Size' }); const from = d.getByLabel('From your bottles');
  const trackBox = d.getByRole('checkbox', { name: /Track these bottles/ });
  ok((await size.inputValue()) === '750' && (await size.isEditable()) && (await d.getByRole('combobox', { name: 'Unit' }).isEditable()), 'size and unit stay editable');
  ok((await d.getByLabel('Bottles filled').inputValue()) === '5', 'Bottles filled: 5, what 1 gal fills');
  await from.selectOption({ label: 'None' });
  ok(await until(async () => (await from.inputValue()) === ''), 'None can be picked as soon as it opens');
  await from.selectOption({ label: '750 ml wine bottles · 25 empty' });
  await size.fill('500');
  ok(await until(async () => (await from.locator('option:checked').textContent()) === 'None' && (await d.getByLabel('Bottles filled').inputValue()) === '7'), 'a size none of yours match: From your bottles goes to None, 7 bottles');
  ok((await trackBox.count()) === 1 && !(await trackBox.isChecked()), 'and it asks whether to track them, unticked');
  await size.fill('375');
  ok(await until(async () => (await from.locator('option:checked').textContent()).startsWith('375 ml wine bottles') && (await trackBox.count()) === 0), 'a size that matches picks those bottles, and stops asking');
  await from.selectOption({ label: '750 ml wine bottles · 25 empty' });
  ok(await until(async () => (await size.inputValue()) === '750' && (await d.getByLabel('Bottles filled').inputValue()) === '5'), 'picking the 750s sets 750 ml and 5 bottles');
  await d.getByRole('checkbox', { name: /Auto-calculate bottles/ }).uncheck(); // 10 × 750 mL is more than 1 gal
  await d.getByLabel('Bottles filled').fill('10');
  await d.getByLabel('Closed with').selectOption({ label: '#9 corks · 30 on hand' });
  await d.getByRole('button', { name: 'Add an extra, like a capsule' }).click(); await d.getByRole('combobox', { name: 'Extra', exact: true }).selectOption({ label: 'Shrink capsules · 8 on hand' });
  await d.getByLabel('Closed with').selectOption({ label: 'Shrink capsules · 8 on hand' });
  ok((await d.getByRole('combobox', { name: 'Extra', exact: true }).count()) === 0, 'closing with what was an extra takes it out of the extras');
  await d.getByLabel('Closed with').selectOption({ label: '#9 corks · 30 on hand' });
  await d.getByRole('button', { name: 'Add an extra, like a capsule' }).click(); await d.getByRole('combobox', { name: 'Extra', exact: true }).selectOption({ label: 'Shrink capsules · 8 on hand' });
  ok(await until(async () => /You have 8, 2 short\. The rest won't come off what you have\./.test(await text(d))), 'short of capsules: a warning, not a stop');
  await d.getByRole('button', { name: 'Add to cellar' }).click(); await d.waitFor({ state: 'detached' });
  await p.waitForURL(/#\/cellar\//);
  const cellarUrl = p.url();
  await open('#/equipment');
  ok(await until(async () => (await countOf('750 ml wine bottles')) === '15' && (await countOf('#9 corks')) === '20' && (await countOf('Shrink capsules')) === '0'), 'bottling 10 took them out: 15 bottles, 20 corks, 0 capsules');
  await page('#9 corks');
  ok(/Used 10 bottling Winter Spice/.test(await text(p.locator('.stock-history'))), "a cork's history: Used 10 bottling Winter Spice");
  // Editing the bottling keeps what it took, and changes it with the count
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  await p.locator('.timeline button, .timeline-item', { hasText: /^Bottled/ }).first().click();
  const ed = sheet();
  ok(await until(async () => (await ed.getByLabel('Bottles filled').inputValue()) === '10'), 'Edit bottling: 10 bottles');
  ok((await ed.getByLabel('From your bottles').locator('option:checked').textContent()).startsWith('750 ml wine bottles') && (await ed.getByLabel('Closed with').locator('option:checked').textContent()).startsWith('#9 corks') && (await ed.getByRole('combobox', { name: 'Extra', exact: true }).locator('option:checked').textContent()).startsWith('Shrink capsules'), 'with the bottles, corks and capsules it took');
  await ed.getByLabel('Bottles filled').fill('12');
  await ed.getByRole('button', { name: 'Save changes' }).click(); await ed.waitFor({ state: 'detached' });
  await open('#/equipment');
  ok(await until(async () => (await countOf('750 ml wine bottles')) === '13' && (await countOf('#9 corks')) === '18'), 'filled 12 instead of 10: 13 bottles and 18 corks left');
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  await p.locator('.timeline button, .timeline-item', { hasText: /^Bottled/ }).first().click();
  ok(await until(async () => (await sheet().getByLabel('Bottles filled').inputValue().catch(() => '')) === '12'), 'it opens at 12');
  await sheet().getByLabel('Bottles filled').fill('10'); await sheet().getByRole('button', { name: 'Save changes' }).click(); await sheet().waitFor({ state: 'detached' });
  await open('#/equipment');
  ok(await until(async () => (await countOf('750 ml wine bottles')) === '15' && (await countOf('#9 corks')) === '20'), 'and back to 10: 15 and 20 again');
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  const facts = p.locator('.fold-card', { has: p.getByRole('button', { name: 'Details', exact: true }) }).locator('dl.facts');
  ok(await until(async () => /Packaging ?\$1\.80 a bottle/.test(await text(facts))), 'the batch shows packaging: $1.80 a bottle ($1.50 + $0.20 + $0.10)');
  ok(/750 ml wine bottles \$1\.50, #9 corks \$0\.20, Shrink capsules \$0\.10\./.test(await text(p.locator('.facts-note').first().locator('xpath=..'))), 'with what each part adds');
  ok(/with packaging/.test(await text(facts)), 'and the cost per bottle includes it');

  // Stages: Plan bottling until bottled; Bottle this batch not while planned
  await open('#/'); await p.getByRole('link', { name: /Strawberry Sunrise/ }).first().click(); await p.waitForSelector('.hero');
  ok((await p.getByRole('button', { name: 'Bottle this batch' }).count()) === 0 && (await p.getByRole('button', { name: 'Plan bottling' }).count()) === 1, 'a planned batch: Plan bottling, but no Bottle this batch');
  await open('#/'); await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
  ok(await until(async () => /Primary/.test(await text(p.locator('.hero')))) && (await p.getByRole('button', { name: 'Plan bottling' }).count()) === 1 && (await p.getByRole('button', { name: 'Bottle this batch' }).count()) === 1, 'a batch in primary: both');
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  ok(await until(async () => /Bottled/.test(await text(p.locator('.hero'))) && (await p.getByRole('button', { name: 'Plan bottling' }).count()) === 0), 'once bottled: no Plan bottling');

  // 5. Keeping the empties from a pour
  await p.goto(cellarUrl); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Log a pour/ }).click();
  const keep = sheet().getByRole('checkbox', { name: /Keep the empty bottle/ });
  ok(await until(async () => (await keep.count()) === 1 && (await keep.isChecked())), 'a Drank pour offers Keep the empty bottle, ticked');
  await sheet().getByRole('button', { name: 'Gifted' }).click();
  ok(!(await keep.isChecked()), 'Gifted starts unticked: it leaves');
  await sheet().getByRole('button', { name: 'Drank' }).click();
  await sheet().getByRole('button', { name: 'Save pour' }).click(); await sheet().waitFor({ state: 'detached' });
  await open('#/equipment');
  ok(await until(async () => (await countOf('750 ml wine bottles')) === '16'), 'the empty came back: 16');
  await page('750 ml wine bottles');
  ok(/Kept 1 bottle from a pour of Winter Spice/.test(await text(p.locator('.stock-history'))) && /Bottled 10 bottles for Winter Spice/.test(await text(p.locator('.stock-history'))), 'the history shows the bottling and the kept bottle');

  // 6. The shopping list: out shows by itself; buying adds them
  await open('#/shopping');
  const low = p.getByRole('region', { name: 'Low or out' });
  ok(await until(async () => /Shrink capsules/.test(await text(low))), 'capsules, now out, are on the list by themselves');
  ok(/Shrink capsules · 2/.test(await text(p.getByRole('region', { name: 'Added by you' }))), 'and Plan bottling added the 2 short');
  await p.getByRole('button', { name: 'Bought Shrink capsules' }).click();
  ok(await until(async () => (await sheet().locator('h2').first().textContent()) === 'Bought Shrink capsules?'), 'Bought Shrink capsules?');
  await sheet().getByLabel('How many').fill('30'); await sheet().getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Total' }).click(); await sheet().getByLabel('Price', { exact: true }).fill('3');
  await sheet().locator('button[type="submit"]').click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => !/Shrink capsules/.test((await low.allTextContents()).join(' '))), 'bought: off the list');
  await p.getByRole('checkbox', { name: 'Tick off Shrink capsules' }).click();
  ok(await until(async () => (await sheet().locator('.stock-preview').textContent().catch(() => '')) === "Shrink capsules: you'll have 32."), "the planned item buys into the same count: you'll have 32");
  await sheet().getByRole('button', { name: 'Add to equipment' }).click(); await sheet().waitFor({ state: 'detached' });
  await open('#/equipment');
  ok(await until(async () => (await countOf('Shrink capsules')) === '32'), '32 capsules');

  // 7. Removing the bottling asks about its bottles in the cellar
  await p.goto(batchUrl); await p.waitForSelector('.hero');
  await p.locator('.timeline button, .timeline-item', { hasText: /^Bottled/ }).first().click();
  await until(async () => (await sheet().getByLabel('Bottles filled').inputValue().catch(() => '')) === '10');
  await sheet().getByRole('button', { name: 'Edit timeline entry' }).click();
  await sheet().getByRole('button', { name: 'Remove entry' }).click();
  const also = sheet().getByRole('checkbox', { name: /Also remove its \d+ bottles? from the cellar/ });
  ok(await until(async () => (await also.count()) === 1 && (await also.isChecked())), 'Remove asks: Also remove its bottles from the cellar, ticked');
  await sheet().getByRole('group', { name: 'Confirm removal' }).getByRole('button', { name: 'Remove', exact: true }).click();
  await p.waitForTimeout(600);
  await open('#/cellar');
  ok(await until(async () => !/Winter Spice/.test(await text(p.locator('main')))), 'its bottles left the cellar');
  await open('#/equipment');
  ok(await until(async () => (await countOf('750 ml wine bottles')) === '25' && (await countOf('#9 corks')) === '30'), 'and what they took came back: 25 bottles, 30 corks');

  // 8. Tracking bottles none of yours match
  await open('#/'); await p.getByRole('link', { name: /Bramble Melomel #2/ }).first().click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Bottle this batch' }).click();
  // The size is drawn again once your bottles are listed, and one typed in that very moment is lost.
  await sheet().getByLabel('From your bottles').waitFor();
  await sheet().getByRole('textbox', { name: 'Size' }).fill('500');
  await sheet().getByRole('checkbox', { name: /Track these bottles/ }).check();
  await sheet().getByRole('button', { name: 'Add to cellar' }).click(); await sheet().waitFor({ state: 'detached' });
  await open('#/equipment');
  ok(await until(async () => (await countOf('500 ml bottles')) === '0'), 'ticked: 500 ml bottles are added to your bottles, all filled: 0 empty');
  await page('500 ml bottles');
  ok(/Bottled \d+ bottles for Bramble Melomel #2/.test(await text(p.locator('.stock-history'))), 'with the bottling in their history');

  // 9. Equipment offers the same units as bottling
  await open('#/equipment');
  await p.getByRole('button', { name: 'Add bottles or supplies', exact: true }).click();
  ok((await sheet().getByLabel('Unit').locator('option').allTextContents()).join('|') === 'mL|Fluid ounce|Cup (237 mL)|Pint (473 mL)|Quart (946 mL)|Liter', 'adding bottles offers mL, fluid ounce, cup, pint, quart and liter');
  await sheet().getByLabel('Unit').selectOption('pint');
  ok(await until(async () => (await sheet().getByLabel('Size').inputValue()) === '1' && /16 oz bottles/.test(await text(sheet()))), 'a pint: 1, called 16 oz bottles');

  // 10. Adding bottles you have: a price makes them bought, the total by default; without one, a count
  ok((await sheet().getByLabel('Price', { exact: true }).count()) === 0, 'no price until you say how many');
  await sheet().getByLabel('How many you have (optional)').fill('24');
  ok((await sheet().getByRole('group', { name: 'Price for' }).getByRole('button', { name: 'Total' }).getAttribute('aria-pressed')) === 'true', 'with 24: a price, the total by default');
  await sheet().getByLabel('Price', { exact: true }).fill('18');
  ok(await until(async () => /\$0\.75 each\./.test(await text(sheet()))), '$18 for 24: $0.75 each');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await big()) === '24 empty' && /\$0\.75 each average/.test(await text(p.locator('.stock-facts')))), 'they open with 24 empty at $0.75 each');
  ok(/Bought 24/.test(await text(p.locator('.stock-history'))), 'recorded as bought');
  await open('#/equipment');
  await p.getByRole('button', { name: 'Add bottles or supplies', exact: true }).click();
  await sheet().getByRole('button', { name: 'Corks, caps and capsules' }).click();
  await sheet().getByLabel('Name').fill('Spare caps'); await sheet().getByLabel('How many you have (optional)').fill('40');
  await sheet().getByRole('button', { name: 'Add', exact: true }).click(); await sheet().waitFor({ state: 'detached' });
  ok(await until(async () => (await big()) === '40' || /40/.test(await big())), 'without a price: 40 on hand');
  ok(/Counted/.test(await text(p.locator('.stock-history'))) && !/average/.test(await text(p.locator('.stock-facts'))), 'recorded as a count, with no price');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
