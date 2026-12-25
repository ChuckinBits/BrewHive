const { chromium } = require('playwright');
const sharing = require('./lib/share.cjs');
const fs = require('fs');
const zlib = require('zlib');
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
// Recipes that travel: the link and the file in Share, opening one in another BrewHive (new to it or
// not), the preview, adding with its new ingredients and Undo, updating to a newer version, Make it
// mine, and the messages for a damaged link or the wrong file.
(async () => {
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const errors = [];
  const visitor = async (welcome = false, extra = {}) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', acceptDownloads: true, ...extra });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
    if (welcome) await ctx.addInitScript(() => { window.__brewhiveWelcome = true; });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
    return p;
  };
  const codeOf = (text) => (/#\/r\/([\w-]+)/.exec(text) || [])[1] || '';
  // {} while the link is still being made
  const read = (code) => !code ? {} : JSON.parse(code[0] === '1' ? zlib.inflateRawSync(Buffer.from(code.slice(1), 'base64url')).toString() : Buffer.from(code.slice(1), 'base64url').toString());
  const pack = (recipe) => '1' + zlib.deflateRawSync(Buffer.from(JSON.stringify(recipe))).toString('base64url');
  const flat = async (loc) => ((await loc.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

  // Chuck shares
  const p = await visitor();
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  const openBramble = async () => { await p.goto(BASE + '/#/recipes'); await p.locator('.shelf-item', { hasText: 'Bramble Melomel' }).first().click(); await p.locator('.hero-sub').waitFor(); };
  await openBramble();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  const s = sharing(p);
  const box = p.locator('#share-text');
  const text = () => box.inputValue();
  await s.to('Instagram');
  ok(!(await text()).includes('#/r/') && (await s.included((sheet) => sheet.getByText('Links can’t be tapped in Instagram posts').count())) === 1, 'Instagram’s caption has no recipe link, and says why');
  await s.to('Messages');
  ok((await s.isOn('Recipe link')) && (await until(async () => (await text()).includes('Add this recipe to BrewHive: https://brewhive.app/app/#/r/'))), 'elsewhere the recipe link is on, and in the text');
  let first = read(codeOf(await text()));
  ok(first.name === 'Bramble Melomel' && first.ingredients.length >= 4 && first.steps.length > 1, 'the link carries the recipe itself');
  ok(!first.by && !first.notes && !/cost|price|rating|ingredientId/i.test(JSON.stringify(first)), 'with no name, notes, rating or costs');
  await s.flip('Notes');
  ok(await until(async () => !!read(codeOf(await text())).notes), 'Notes switched on go in the link too');
  await box.fill('My words\n\n' + (await text()));
  await s.flip('Notes');
  ok(await until(async () => { const t = await text(); return t.startsWith('My words') && codeOf(t) && !read(codeOf(t)).notes; }), 'switched off again, they leave the link even in text you changed');
  await s.flip('Recipe link');
  ok(await until(async () => { const t = await text(); return t.startsWith('My words') && !t.includes('#/r/') && !t.includes('Add this recipe'); }), 'Recipe link off takes it out');
  await s.flip('Recipe link');
  await p.getByRole('button', { name: 'Reset' }).click();
  ok(!(await s.isOn('Your name')), 'Your name is off until turned on');
  await s.included(async (sheet) => { await sheet.getByRole('switch', { name: 'Your name' }).click(); await sheet.getByLabel('Name to show').fill('Chuck'); });
  ok(await until(async () => (await text()).includes('\nShared by Chuck\nMade with BrewHive') && read(codeOf(await text())).by === 'Chuck'), 'your name goes in the text and the link');
  await s.to('X');
  ok(await until(async () => (await text()).includes('#/r/')), 'X gets the link too');
  ok((await p.locator('.share-count-over').count()) === 0 && Number((await flat(p.locator('.share-count'))).split(' ')[0]) <= 280, 'counted the way X counts links');
  await s.to('Reddit');
  ok(await until(async () => (await text()).includes('[Add this recipe to BrewHive](https://brewhive.app/app/#/r/')), 'on Reddit it’s a proper link');
  const code = codeOf(await text());
  await s.row.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/sharerecipe-share.png` });
  await s.tab('Link').click();
  ok((await p.getByRole('radiogroup', { name: 'Who can see it' }).count()) === 0 && (await p.getByRole('button', { name: 'QR code' }).count()) === 0 && (await p.getByText(/The whole recipe is inside this link, so it’s long/).count()) === 1, 'Link says why it’s long, with nothing of BrewHive Cloud but how to turn it on');
  await p.screenshot({ path: `${out}/sharerecipe-link.png` });
  await p.getByRole('button', { name: 'Copy link' }).click();
  ok(await until(async () => codeOf(await p.evaluate(() => navigator.clipboard.readText())) === code), 'Copy link copies the same link as the text has');
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Recipe file' }).click()]);
  await d.saveAs(`${out}/bramble.brewhive`);
  ok(d.suggestedFilename() === 'bramble-melomel.brewhive' && JSON.parse(fs.readFileSync(`${out}/bramble.brewhive`, 'utf8')).name === 'Bramble Melomel', 'Recipe file saves a .brewhive file');
  await p.getByRole('button', { name: 'Close' }).click();
  await p.getByRole('button', { name: 'Share recipe' }).click();
  ok((await s.tab('Link').getAttribute('aria-pressed')) === 'true', 'Share opens on the tab it was on');
  await s.tab('Post').click();
  ok(await until(async () => codeOf(await text()) && read(codeOf(await text())).id === read(code).id), 'shared again, it goes under the same id');
  await p.getByRole('button', { name: 'Close' }).click();
  await p.goto(BASE + `/#/r/${code}`);
  ok(await until(async () => (await p.getByText('This is your own recipe').count()) === 1), 'your own link says it’s yours');
  await p.getByRole('button', { name: 'Open it' }).click();
  ok(await until(async () => (await p.getByRole('button', { name: 'Share recipe' }).count()) === 1), 'and opens your recipe');

  // A batch shares as a recipe
  await p.goto(BASE + '/#/'); await p.locator('.shelf-item').first().click();
  await p.getByRole('button', { name: /^Share/ }).first().click();
  await s.to('Messages');
  ok(await until(async () => codeOf(await text()) && /^From the batch /.test(read(codeOf(await text())).notes || '')), 'a batch’s link carries it as a recipe, with its results in the notes');

  // Sam, new to BrewHive, opens the link
  const q = await visitor(true);
  await q.goto(BASE + `/#/r/${code}`);
  ok(await until(async () => (await flat(q.locator('.hero-sub'))).startsWith('Shared by Chuck · Melomel · 1 gal')), 'someone new sees the recipe first, not the welcome');
  ok((await q.getByText('New here?').count()) === 1 && !(await q.locator('.tabbar').count()), 'with a line about BrewHive');
  ok((await q.getByText('✓ in your ingredients').count()) + (await q.getByRole('checkbox', { name: /to my ingredients/ }).count()) === first.ingredients.length, 'each ingredient is one of yours, or offered');
  await q.screenshot({ path: `${out}/sharerecipe-preview.png`, fullPage: true });
  await q.getByRole('button', { name: 'Add to my recipes' }).click();
  await q.getByRole('heading', { name: 'Welcome to BrewHive' }).waitFor();
  ok(true, 'after adding it, the welcome');
  await q.getByRole('checkbox', { name: /Show me around/ }).uncheck();
  await q.getByRole('button', { name: 'Start' }).click();
  ok(await until(async () => (await flat(q.locator('.hero-note'))).startsWith('Shared by Chuck · added')), 'and on to the recipe, which says who shared it');

  // Alex imports: the wrong things first
  const r = await visitor();
  await r.goto(BASE + '/#/recipes');
  await r.getByRole('link', { name: 'Import a recipe' }).click();
  const paste = async (value) => { await r.getByLabel('Or paste a link').fill(value); await r.getByRole('button', { name: 'Open the recipe' }).click(); };
  const says = (re) => until(async () => re.test(await flat(r.getByRole('alert'))));
  await paste('https://example.com/recipe'); ok(await says(/isn’t a BrewHive recipe link/), 'another site’s link says what a recipe link looks like');
  await paste(`https://brewhive.app/app/#/r/${code.slice(0, 80)}`); ok(await says(/cut short/), 'a link cut short says so');
  const choose = (name, body) => r.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
  await choose('backup.json', '{"app":"brewhive"}'); ok(await says(/backup, not a recipe/), 'a backup says where to restore it');
  await choose('x.csv', 'a,b'); ok(await says(/no BrewHive recipe/), 'any other file says it isn’t one');
  await r.screenshot({ path: `${out}/sharerecipe-import.png` });
  await choose('bramble.brewhive', fs.readFileSync(`${out}/bramble.brewhive`));
  ok(await until(async () => (await r.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'the recipe file opens the preview');
  await r.getByRole('link', { name: 'Back' }).click();
  // One with an ingredient no one has, twice; the second new one is left out
  const sent = { ...read(code), ingredients: [...read(code).ingredients, { name: 'Moon dust', quantity: '1', unit: 'g', category: 'other' }, { name: 'Star dust', amount: 'a pinch' }] };
  await paste(`Try this: https://brewhive.app/app/#/r/${pack(sent)}. So good!`);
  await r.getByRole('checkbox', { name: 'Add Star dust to my ingredients' }).uncheck();
  await r.getByRole('button', { name: 'Add to my recipes' }).click();
  const stored = (store) => r.evaluate(async (name) => { const db = await new Promise((res) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => res(o.result); }); const all = await new Promise((res) => { const g = db.transaction(name).objectStore(name).getAll(); g.onsuccess = () => res(g.result); }); db.close(); return all.filter((x) => !x.deletedAt); }, store);
  const dust = async () => (await stored('ingredients')).filter((i) => / dust$/.test(i.name)).map((i) => i.name).join();
  ok(await until(async () => (await stored('recipes')).length === 1 && (await dust()) === 'Moon dust'), 'adding it saves the recipe and the ingredients left ticked');
  await r.getByRole('button', { name: 'Undo' }).click();
  ok(await until(async () => (await stored('recipes')).length === 0 && (await dust()) === ''), 'Undo takes both back out');
  ok(await until(async () => (await r.getByRole('button', { name: 'Add to my recipes' }).count()) === 1), 'back on the preview');
  await r.getByRole('button', { name: 'Add to my recipes' }).click();
  await r.getByRole('button', { name: 'Make it mine' }).waitFor();
  await r.screenshot({ path: `${out}/sharerecipe-added.png` });

  // Its notes and rating are Alex's; the rest is Chuck's
  await r.getByRole('button', { name: 'Add notes' }).click();
  await r.getByRole('textbox', { name: 'Notes' }).fill('Try with raspberries'); await r.getByRole('button', { name: 'Save notes' }).click();
  ok(await until(async () => (await r.getByText('Try with raspberries').count()) === 1), 'notes can be added without a copy');
  await r.getByRole('button', { name: 'Edit recipe' }).click();
  const mine = r.getByRole('dialog', { name: 'Make it mine?' });
  ok(/kept as Chuck wrote it/.test(await flat(mine)), 'Edit offers a copy instead');
  await mine.getByRole('button', { name: 'Cancel' }).click();

  // The same again, then a newer version
  const theirs = r.url();
  await r.goto(BASE + `/#/r/${pack(sent)}`);
  ok(await until(async () => (await r.getByText('You already have this recipe').count()) === 1) && !(await r.getByRole('button', { name: 'Add to my recipes' }).count()), 'opened again, it says you have it');
  const next = { ...sent, version: sent.version + 1, versionName: 'Sweeter', targetOG: 1.12, ageFor: { amount: 9, unit: 'months' } };
  await r.goto(BASE + `/#/r/${pack(next)}`);
  const update = r.getByRole('region', { name: 'An update' });
  ok(await until(async () => /Chuck updated this recipe ?You have v\d+\. This is v\d+ · Sweeter\./.test(await flat(update))) && /Target OG 1.115 → 1.120/.test(await flat(update)) && /Age 6 → 9 months/.test(await flat(update)), 'a newer version shows what changed');
  ok((await r.getByRole('button', { name: 'Keep both' }).count()) === 1, 'Keep both is offered');
  await r.screenshot({ path: `${out}/sharerecipe-update.png` });
  await r.getByRole('button', { name: `Update to v${next.version}` }).click();
  ok(await until(async () => r.url() === theirs && (await r.getByText('Sweeter').count()) > 0 && (await r.getByText('Try with raspberries').count()) === 1), 'Update changes the recipe in place and keeps your notes');
  await r.getByRole('link', { name: /2 versions/ }).click();
  ok(await until(async () => (await r.getByText('Shared by Chuck').count()) === 2), 'the version before stays in the versions list');
  await r.goto(BASE + `/#/r/${pack(sent)}`);
  ok(await until(async () => (await r.getByText('You already have this recipe').count()) === 1), 'an older link you have a version of says so');

  // Make it mine
  await r.goto(theirs);
  await r.getByRole('button', { name: 'Make it mine' }).click();
  await mine.getByRole('button', { name: 'Make my own copy' }).click();
  ok(await until(async () => /Based on Bramble Melomel by Chuck, v\d/.test(await flat(r.locator('.hero')))) && (await r.getByRole('link', { name: 'Edit recipe' }).count()) === 1, 'Make it mine makes a copy to edit, credited to Chuck');
  ok(await until(async () => (await mine.count()) === 0), 'and the sheet closes');

  // A batch of theirs saves as your own recipe, not over theirs
  await r.goto(theirs); await r.getByRole('link', { name: 'Start a batch' }).click();
  await r.getByRole('button', { name: /^(Save|Start)/ }).last().click();
  await r.getByRole('button', { name: 'Save as recipe' }).click();
  await r.getByRole('dialog', { name: 'Save as recipe' }).getByRole('button', { name: /^Save/ }).click();
  ok(await until(async () => /Based on Bramble Melomel by Chuck/.test(await flat(r.locator('.hero')))), 'a batch of it saves as a new recipe of yours, based on it');

  // A very long recipe: hints when sharing it, and a warning when part of it doesn't fit
  await r.goto(BASE + '/#/recipes');
  const put = (steps, lines) => r.evaluate(async ([steps, lines]) => {
    const db = await new Promise((res) => { const o = indexedDB.open('brewhive'); o.onsuccess = () => res(o.result); });
    const now = new Date().toISOString();
    const rec = { id: 'big', createdAt: now, updatedAt: now, deletedAt: null, name: 'Feast Metheglin', beverageType: 'mead', style: '', batchSizeL: 19, targetOG: 1.12, targetFG: 1.01, rating: null, notes: '', isPublished: false, icon: 'traditional', color: '#e8a33a', steps, ingredients: Array.from({ length: lines }, (_, i) => ({ id: 'x' + i, name: 'Fruit ' + i, amount: i + ' lb' })) };
    await new Promise((res) => { const t = db.transaction('recipes', 'readwrite'); t.objectStore('recipes').put(rec); t.oncomplete = res; }); db.close();
  }, [steps, lines]);
  const words = Array.from({ length: 30 }, (_, i) => `Step ${i}: ` + Array.from({ length: 12 }, (_, j) => ((i * 7919 + j * 104729) % 1679616).toString(36)).join(' '));
  const openBig = async (to) => { await r.goto(BASE + '/#/recipes/big'); await r.reload(); await r.getByRole('button', { name: 'Share recipe' }).click(); await sharing(r).to(to); };
  const warns = (re) => until(async () => (await r.locator('.share-warning').allTextContents()).some((t) => re.test(t)));
  await put(words, 10); await openBig('Messages');
  ok(await warns(/^This is a long link \([\d,]+ characters\)\. Some apps cut long links short/), 'a long link says some apps may cut it short');
  await sharing(r).to('Discord');
  ok(await warns(/^Too long for a Discord message\. Turn the recipe link off in What’s included/), 'and on Discord, that it’s too long for a message');
  await sharing(r).flip('Recipe link');
  ok(await until(async () => (await r.locator('.share-warning').count()) === 0), 'with the link off, neither');
  await put(['Mix.'], 230); await openBig('Messages');
  ok(await warns(/has 230 ingredients, and a shared recipe can have up to 200\. The last 30 won’t reach/), 'past 200 ingredients, sharing says what’s left out');
  const bigCode = await until(async () => codeOf(await r.locator('#share-text').inputValue()));
  await r.goto(BASE + `/#/r/${bigCode}`);
  await r.goto(BASE + `/#/r/${pack({ ...read(bigCode), id: 'someone-elses' })}`);
  ok(await until(async () => /It has 230 ingredients, and BrewHive takes up to 200\. The last 30 are left out here\./.test(await flat(r.getByRole('region', { name: 'Part of this recipe is missing' })))), 'and so does the preview, for the person opening it');

  // A damaged link opened straight, and the Home Screen note on an iPhone
  await r.goto(BASE + '/#/r/1abc');
  ok(await says(/damaged or was cut short/), 'a damaged link says so');
  const phone = await visitor(false, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' });
  await phone.goto(BASE + `/#/r/${code}`);
  await phone.getByRole('button', { name: 'Copy link' }).click();
  ok(await until(async () => (await phone.evaluate(() => navigator.clipboard.readText())).includes('#/r/')), 'on an iPhone, a note for BrewHive on the Home Screen, with the link to copy');
  ok(errors.length === 0, 'no errors: ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
