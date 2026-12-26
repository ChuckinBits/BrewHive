const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// What you mostly brew: asked on a first visit and set in Settings, it's what new batches, recipes and
// bottles start as, with its icon. Someone who was never asked starts with what most of their batches
// are. Picking an icon suggests a name and style for a cider or wine too, never over ones typed in.
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 6000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2] || '/tmp';
  const b = await chromium.launch();
  const errors = [];
  const visit = async (welcome) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
    if (welcome) await ctx.addInitScript(() => { window.__brewhiveWelcome = true; });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE + '/');
    const name = p.locator('form.form input[type=text]').first();
    const type = p.locator('form.form select', { has: p.locator('option[value="wine"]') }).first();
    /** The form as it is: name, icon, type and style. */
    const form = async () => [await name.inputValue(), (await p.locator('.icon-picker-text strong').innerText()).trim(), await type.inputValue(), (await p.locator('form.form .select-button[aria-haspopup="dialog"]').allInnerTexts()).at(-1)?.trim()].join('|');
    const says = (want) => until(async () => (await form().catch(() => '')) === want);
    const open = async (hash) => { await p.goto(BASE + '/#/calculators'); await p.waitForSelector('.calc'); await p.goto(BASE + '/#' + hash); await p.waitForSelector('.icon-picker'); };
    const pick = async (icon, color) => {
      await p.locator('.icon-picker-button').click();
      await p.locator('.icon-choice', { hasText: new RegExp(`^\\d?${icon}$`) }).click();
      if (color) await p.getByRole('radio', { name: color, exact: true }).click();
      await p.getByRole('button', { name: 'Done' }).click();
    };
    return { p, name, type, says, open, pick, form };
  };

  /** The icon drawn on the vessel, book or bottle of an empty screen. */
  const drawn = (page, art) => page.locator(`${art} svg svg`).last().innerHTML();
  const emptyArt = async (page, hash) => { await page.goto(BASE + '/#' + hash); return drawn(page, '.empty-art'); };

  // A first visit, for a cider maker
  const a = await visit(true); const { p } = a;
  const asked = p.getByRole('radiogroup', { name: 'What you mostly brew' });
  await asked.waitFor();
  ok((await asked.getByRole('radio').allTextContents()).join() === 'Mead,Cider,Wine,Freestyle', 'a first visit asks what you mostly brew');
  ok((await asked.getByRole('radio', { name: 'Mead' }).getAttribute('aria-checked')) === 'true', 'with Mead picked to start');
  await asked.getByRole('radio', { name: 'Cider' }).click();
  await p.screenshot({ path: out + '/startingtype-welcome.png' });
  const apple = await drawn(p, '.welcome-art');
  await p.getByRole('checkbox', { name: /Show me around/ }).uncheck();
  await p.getByRole('button', { name: 'Start', exact: true }).click(); await asked.waitFor({ state: 'detached' });
  for (const [hash, what] of [['/', 'shelf'], ['/recipes', 'recipes'], ['/cellar', 'cellar']]) {
    ok(await until(async () => (await emptyArt(p, hash)) === apple), `the empty ${what} shows the apple from the welcome`);
    await p.screenshot({ path: `${out}/startingtype-empty-${what}.png` });
  }
  for (const hash of ['/batches/new', '/recipes/new', '/cellar/new']) {
    await a.open(hash);
    ok(await a.says('|Green apple|cider|Choose a style'), `${hash} starts as a cider with an apple, and no name or style`);
  }
  await a.open('/batches/new');
  ok((await a.name.getAttribute('placeholder')) === 'Orchard Cider', 'and an example name to match');
  ok((await p.locator('.gravity-group').count()) === 0, 'in Simple, there is no empty box under Volume');

  // Icons suggest a name and style
  await a.pick('Pear'); ok(await a.says('Perry|Green pear|cider|Perry'), 'Pear: a Perry');
  await a.pick('Raspberry'); ok(await a.says('Raspberry Cider|Red raspberry|cider|Fruit'), 'Raspberry: Fruit');
  await a.pick('Sugar', 'Brown'); ok(await a.says('New England Cider|Brown sugar|cider|New England'), 'brown Sugar: New England');
  await a.pick('Apple'); ok(await a.says('Apple Cider|Green apple|cider|Choose a style'), 'Apple: just a name');
  await a.type.selectOption('mead'); ok(await a.says('Apple Cyser|Green apple|mead|Cyser'), 'an apple that was picked stays as the type changes');

  // The starting icon follows the type; what's typed stays
  await a.open('/batches/new');
  await a.type.selectOption('wine'); ok(await a.says('|Purple grape|wine|Choose a style'), 'changing the type changes an icon nobody picked');
  await a.type.selectOption('other');
  ok(await until(async () => /^\|Splash\|other\|/.test(await a.form())), 'Freestyle gets a Splash');
  await a.type.selectOption('wine'); await a.name.fill('Backyard');
  await a.pick('Grape', 'Pink'); ok(await a.says('Backyard|Pink grape|wine|Rosé'), 'a pink Grape gives Rosé, and a name you typed stays');
  await a.pick('Bubbles', 'Gold'); ok(await a.says('Backyard|Gold bubbles|wine|Sparkling'), 'Bubbles give Sparkling');
  await p.locator('form.form .select-button[aria-haspopup="dialog"]').last().click();
  await p.getByRole('dialog', { name: 'Choose a style' }).getByRole('button', { name: /^Dessert/ }).click();
  await a.pick('Elderflower'); ok(await a.says('Backyard|Elderflower|wine|Dessert'), 'so does a style you chose');

  // Settings, from More
  await p.goto(BASE + '/#/more');
  const row = p.getByRole('link', { name: /^Settings/ });
  ok(await until(async () => /Simple · Cider · US units · Auto theme/.test(await row.innerText())), 'More has Settings, with how it is set up');
  await row.click(); await p.getByRole('heading', { name: 'Settings' }).waitFor();
  ok((await p.locator('.card h2').allTextContents()).join() === 'What you mostly brew,Mode,Units,Appearance,Photos,Sample data and erasing', 'Settings has it all in one place');
  ok((await asked.getByRole('radio', { name: 'Cider' }).getAttribute('aria-checked')) === 'true', 'with Cider picked');
  await p.screenshot({ path: out + '/startingtype-settings.png', fullPage: true });
  await asked.getByRole('radio', { name: 'Freestyle' }).click();
  ok(await until(async () => (await asked.getByRole('radio', { name: 'Freestyle' }).getAttribute('aria-checked')) === 'true'), 'it can be changed');
  await p.locator('.topbar').getByRole('link', { name: /back/i }).first().click();
  ok(await until(async () => /· Freestyle ·/.test(await row.innerText().catch(() => ''))), 'back goes to More, which says so');
  await a.open('/batches/new'); ok(await until(async () => /^\|Splash\|other\|/.test(await a.form())), 'and new batches start as that');
  ok(await until(async () => /#6FB4D6/i.test(await emptyArt(p, '/'))), 'and the empty shelf shows a Splash');

  // Never asked: by the batches there are, not counting samples
  const c = await visit(false);
  ok(await until(async () => /#F2A93B/i.test(await emptyArt(c.p, '/'))), 'never asked, with no batches: a drop of honey on the empty shelf');
  await c.p.getByRole('button', { name: 'Load sample data' }).click(); await c.p.getByText('Sample data added').waitFor();
  await c.open('/batches/new'); ok(await c.says('|Traditional|mead|Choose a style'), 'someone never asked starts with mead');
  await c.name.fill('House red'); await c.type.selectOption('wine');
  await c.p.getByRole('button', { name: 'Start batch' }).click(); await c.p.waitForSelector('.hero');
  await c.open('/batches/new'); ok(await c.says('|Purple grape|wine|Choose a style'), 'or with what most of their own batches are');
  await c.p.goto(BASE + '/#/settings');
  ok(await until(async () => (await c.p.getByRole('radio', { name: 'Wine' }).getAttribute('aria-checked')) === 'true'), 'which Settings shows');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
