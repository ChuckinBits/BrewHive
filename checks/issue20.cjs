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
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.chips');
  await p.getByRole('link', { name: /Winter Spice/ }).click(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Bottle this batch' }).click();
  const d = p.getByRole('dialog');
  // The sizes are drawn again once your bottles are listed, and one typed in that very moment is lost.
  await d.getByLabel('From your bottles').waitFor();
  const text = async (l) => (await l.textContent()) ?? '';
  const line = (i) => d.getByRole('group', { name: `Bottle size ${i}` });
  const count = (i) => line(i).getByRole('textbox', { name: 'Bottles filled' });
  const size = (i) => line(i).getByRole('textbox', { name: /^Size/ });
  const unit = (i) => line(i).getByRole('combobox', { name: 'Unit' });
  ok(await until(async () => (await count(1).inputValue() === '5' && await size(1).inputValue() === '750' && await unit(1).inputValue() === 'ml')), '1 gal batch starts at 5 × 750 mL');
  ok(await until(async () => ((await d.locator('.bottle-total').textContent()).startsWith('Total: 3.75 L of 3.79 L'))), 'running total against the batch volume');
  await size(1).fill('375');
  ok(await until(async () => (await count(1).inputValue() === '10')), 'changing the size recalculates the count');
  await size(1).fill('750');
  // A count typed in for the only size: the tip still says what's left in whole mL.
  await count(1).fill('3'); await count(1).fill('4');
  ok(await until(async () => /instead of 785 mL\./.test(await text(d.locator('.bottle-tip')).catch(() => ''))), 'a count typed in: the tip says 785 mL is left, with no decimals');
  await count(1).fill('5');
  const autoBox = d.getByRole('checkbox', { name: /Auto-calculate bottles/ });
  ok(await autoBox.isChecked(), 'Auto-calculate bottles starts ticked');
  await d.getByRole('button', { name: 'Add another size' }).click();
  ok(await until(async () => (await count(2).inputValue() === '0')), 'another size starts at 0');
  await unit(2).selectOption('ml'); await size(2).fill('375');
  ok(await until(async () => (await count(1).inputValue()) === '5'), 'a size alone changes nothing: still 5 × 750 mL');
  await count(2).fill('2');
  ok(await until(async () => (await count(1).inputValue() === '4')), '2 × 375 mL: the 750s go from 5 to 4');
  ok(await autoBox.isChecked(), 'and Auto-calculate stays ticked');
  await d.getByRole('button', { name: 'Add another size' }).click();
  await unit(3).selectOption('ml'); await size(3).fill('500'); await count(3).fill('1');
  ok(await until(async () => (await count(1).inputValue() === '3') && (await count(2).inputValue() === '2')), '1 × 500 mL: 3 × 750 and 2 × 375, the least change that fits');
  ok(await until(async () => ((await d.locator('.bottle-total').textContent()).startsWith('Total: 3.5 L of 3.79 L'))), 'total for 3 × 750, 2 × 375, 1 × 500');
  ok(await until(async () => /16 oz bottles get closer/.test(await text(d.locator('.bottle-tip')).catch(() => ''))), 'a tip: your 16 oz bottles would leave less behind');
  const tipText = await text(d.locator('.bottle-tip'));
  await d.locator('.bottle-tip').getByRole('button', { name: 'Use 16 oz bottles' }).click();
  ok(await until(async () => (await size(4).inputValue()) === '16' && (await unit(4).inputValue()) === 'floz' && (await count(3).inputValue()) === '1'), 'Use 16 oz bottles adds them, keeping the 1 × 500 entered: ' + tipText);
  ok(await until(async () => (await d.locator('.bottle-tip').count()) === 0), 'and the tip goes');
  await line(4).getByRole('button', { name: 'Remove this size' }).click();
  ok(await until(async () => (await count(1).inputValue() === '3') && (await count(2).inputValue() === '2')), 'removed again: 3 × 750 and 2 × 375');
  await count(1).fill('6');
  ok(await until(async () => /more than this batch holds \(3\.79 L\)\. To bottle it anyway, untick Auto-calculate bottles/.test(await text(line(1).getByRole('alert')).catch(() => ''))), 'more than the batch: an error saying to untick Auto-calculate');
  ok((await count(2).inputValue()) === '2' && (await count(3).inputValue()) === '1', 'and the others stay put');
  await d.getByRole('button', { name: 'Add to cellar' }).click();
  await p.waitForTimeout(400);
  ok((await d.count()) === 1 && !p.url().endsWith('#/cellar'), 'it is not saved');
  await autoBox.uncheck();
  ok(await until(async () => (await line(1).getByRole('alert').count()) === 0), 'unticked, the error goes');
  await count(1).fill('2'); await count(2).fill('4');
  ok((await count(1).inputValue()) === '2' && (await count(3).inputValue()) === '1', 'and every count stays as typed');
  await autoBox.check();
  ok(await until(async () => (await count(1).inputValue() === '3') && (await count(3).inputValue() === '0')), 'ticked again: the 4 × 375 last entered stays, 3 × 750 and no 500s fill the rest');
  await line(3).getByRole('button', { name: 'Remove this size' }).click();
  ok(await until(async () => (await line(3).count() === 0)), 'a line can be removed');
  await d.getByRole('button', { name: 'Add another size' }).click();
  await unit(3).selectOption('other'); await count(3).fill('1');
  ok(await until(async () => (await line(3).getByRole('textbox', { name: 'Size (mL)' }).count() === 1)), 'Other asks for size in mL');
  await d.getByRole('button', { name: 'Add to cellar' }).click();
  ok(await until(async () => (await d.getByText('Name the container, such as Growler.').count() === 1)), 'Other needs a container name');
  await line(3).getByRole('button', { name: 'Remove this size' }).click();
  await d.getByRole('button', { name: 'Add another size' }).click();
  await unit(3).selectOption('floz');
  ok(await until(async () => (await size(3).inputValue() === '12')), 'fluid ounce starts at 12');
  await line(3).getByRole('button', { name: 'Remove this size' }).click();
  ok(await until(async () => (await count(1).inputValue() === '3') && (await count(2).inputValue() === '4')), 'back to 3 × 750 mL and 4 × 375 mL');
  // 4 quarts are a hair over 1 gal, by rounding.
  await unit(1).selectOption('quart'); await count(1).fill('4');
  ok(await until(async () => (await count(1).inputValue() === '4') && (await count(2).inputValue() === '0')), '4 quarts fill the 1 gal batch: no 375s, not -1');
  await unit(1).selectOption('ml'); await count(1).fill('3'); await count(2).fill('4');
  ok(await until(async () => (await count(1).inputValue() === '3') && (await count(2).inputValue() === '4') && (await size(1).inputValue() === '750')), 'and back to 3 × 750 mL and 4 × 375 mL');
  await p.screenshot({ path: process.argv[2] + '/20-sheet.png', fullPage: false });
  await d.getByRole('button', { name: 'Add to cellar' }).click();
  ok(await until(async () => p.url().endsWith('#/cellar')), 'several sizes go to the cellar list');
  const links = () => p.getByRole('link', { name: /Winter Spice/ }).count();
  ok(await until(async () => (await links()) === 2), 'one cellar entry per size (' + (await links()) + ')');
  await p.goto(BASE + '/#/batches'); await p.waitForSelector('.chips');
  await p.getByRole('button', { name: /^Bottled/ }).click();
  await p.getByRole('link', { name: /Winter Spice/ }).click(); await p.waitForSelector('.hero');
  ok(await until(async () => (await p.getByText('3 × 750 mL, 4 × 375 mL').count() === 1)), 'one Bottled entry lists every line');
  console.log(errors.length ? 'ERRORS ' + errors : 'no console errors'); await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
