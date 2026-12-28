const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// A first visit: the welcome asks what you mostly brew and Simple or Advanced, and offers to show you around, which loads the
// sample batches and starts Lesson 1, Getting around. A lesson rings what to tap, keeps its tip
// above the tab bar as the page scrolls, shows an arrow when what to tap is off screen, and moves on
// when a step's done (or with Next). Lessons in More lists the lessons, and Batches never does;
// clearing the samples keeps your own batches. Someone with batches already gets no welcome.
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
const until = async (read, ms = Number(process.env.CHECK_WAIT || 6000)) => {
  const end = Date.now() + ms;
  for (;;) { const v = await read(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); }
};
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.__brewhiveWelcome = true; });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
  const text = async (loc) => ((await loc.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const tip = p.getByRole('region', { name: /^Lesson: / });
  const title = () => text(tip.locator('.coach-tip-title'));
  const atStep = (name) => until(async () => (await tip.count()) === 1 && (await title()) === name);
  const ring = p.locator('.coach-ring');
  /** The ring is around the element tagged `tag`: within a few pixels of it, all round. */
  const ringsAround = (tag) => until(async () => {
    if ((await ring.count()) === 0) return false;
    const r = await ring.boundingBox();
    const t = await p.locator(`[data-tour="${tag}"]`).first().boundingBox();
    return !!r && !!t && Math.abs(r.x + 6 - t.x) < 3 && Math.abs(r.y + 6 - t.y) < 3 && Math.abs(r.width - 12 - t.width) < 3;
  });
  const next = () => tip.getByRole('button', { name: /^(Next|Finish)$/ }).click();
  /** Scrolls to it with the arrow if it's off screen, then checks the ring is round it. */
  const reach = async (tag) => {
    await p.waitForTimeout(250);
    const a = p.getByRole('button', { name: /^Scroll (down|up) to it$/ });
    if (await a.count()) await a.click();
    return ringsAround(tag);
  };

  // The welcome
  await p.goto(BASE + '/');
  await p.getByRole('heading', { name: 'Welcome to BrewHive' }).waitFor();
  ok((await p.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: /^Simple/ }).getAttribute('aria-checked')) === 'true', 'a first visit welcomes, with Simple picked');
  ok(await p.getByRole('checkbox', { name: /Show me around/ }).isChecked(), 'and Show me around ticked');
  await p.screenshot({ path: out + '/welcome.png' });
  await p.getByRole('button', { name: 'Start' }).click();

  // Lesson 1, Getting around
  ok(await atStep('Batches'), 'Start loads the samples and begins Lesson 1');
  ok(await until(async () => (await p.locator('.shelf-item').count()) > 5), 'with the sample batches');
  ok(/Getting around/i.test(await text(tip)) && /Step 1 of 17/.test(await text(tip)), 'the tip: Getting around, step 1 of 17 (no currency step in Simple)');
  const tipBox = await tip.boundingBox(); const tabs = await p.getByRole('navigation', { name: 'Main' }).boundingBox();
  ok(tipBox.y + tipBox.height <= tabs.y && tabs.y - (tipBox.y + tipBox.height) < 20, 'pinned just above the tab bar');
  ok(await until(async () => {
    const r = (await ring.count()) ? await ring.boundingBox() : null;
    return !!r && r.x >= 0 && r.x + r.width <= 390 && r.y + r.height <= 844 && r.width > 370 && r.y < tabs.y + 8 && r.y + r.height > tabs.y + 60;
  }), 'the ring is around all four tabs, on the screen all round');
  await p.waitForTimeout(300); await p.screenshot({ path: out + '/lesson-tabs.png' });
  await next();
  ok(await atStep('Shelf or List'), 'Next: Shelf or List');
  ok(await ringsAround('view'), 'the ring is around both');
  await p.screenshot({ path: out + '/lesson-ring.png' });
  // Folding the tip, to see more of the screen
  const tall = (await tip.boundingBox()).height;
  await tip.getByRole('button', { name: 'Fold the tip' }).click();
  ok(await until(async () => (await tip.boundingBox()).height < tall / 2), 'the down arrow folds the tip to one line');
  ok(/Shelf or List/.test(await text(tip)) && /2 of 17/.test(await text(tip)) && (await tip.locator('.coach-tip-text').count()) === 0, 'which still names the step');
  const tipBottom = async () => { const b = await tip.boundingBox(); return b.y + b.height; };
  ok(Math.abs((await tipBottom()) - tabs.y) < 20, 'and stays just above the tab bar');
  const fab = await p.locator('.fab').boundingBox(); const folded = await tip.boundingBox();
  ok(fab.y + fab.height <= folded.y, 'the + button sits above the tip, not under it');
  await p.waitForTimeout(300); await p.screenshot({ path: out + '/lesson-folded.png' });
  await tip.getByRole('button', { name: 'Show the tip' }).click();
  ok(await until(async () => (await tip.locator('.coach-tip-text').count()) === 1), 'the up arrow opens it again');
  await tip.getByRole('button', { name: 'Fold the tip' }).click();
  await tip.locator('.coach-tip-folded-title').click();
  ok(await until(async () => (await tip.locator('.coach-tip-text').count()) === 1), 'so does tapping the folded line');
  await tip.getByRole('button', { name: 'Fold the tip' }).click();
  await p.getByRole('button', { name: 'List view' }).click();
  await p.waitForTimeout(700);
  ok(/2 of 17/.test(await text(tip)) && (await p.getByRole('button', { name: 'List view' }).getAttribute('aria-pressed')) === 'true', 'picking List stays on the step, to compare the two');
  await tip.getByRole('button', { name: 'Show the tip' }).click();
  await tip.getByRole('button', { name: 'Back' }).click(); ok(await atStep('Batches'), 'Back goes to the first step');
  await p.waitForTimeout(700); ok(await atStep('Batches'), 'and stays there');
  await next(); await atStep('Shelf or List');
  await p.getByRole('button', { name: 'Shelf view' }).click();
  await next();
  ok(await atStep('Where each batch is'), 'Next goes on with the view you like');
  ok(await ringsAround('batch-filters'), 'the ring goes round the filters');

  // The tip stays put as the page scrolls; the ring follows
  const before = await tip.boundingBox(); const ringBefore = await ring.boundingBox();
  await p.mouse.wheel(0, 50); await p.waitForTimeout(400);
  const afterTip = await tip.boundingBox(); const ringAfter = await ring.boundingBox();
  ok(Math.abs(afterTip.y - before.y) < 1, 'scrolling: the tip stays where it is');
  ok(ringAfter && ringAfter.y < ringBefore.y - 30, 'and the ring follows what it points at');
  await p.mouse.wheel(0, -50);
  await next();

  // Tabs
  ok(await atStep('Recipes') && await ringsAround('tab-recipes'), 'Recipes: the ring is on the Recipes tab');
  await p.getByRole('link', { name: 'Recipes' }).click();
  ok(await until(async () => /A recipe is a way to make/.test(await text(tip))), 'on Recipes, the tip says what they are for');
  await p.waitForTimeout(300); ok((await ring.count()) === 0, 'with nothing ringed: the page is what to look at');
  await tip.getByRole('button', { name: 'Back' }).click();
  await p.waitForTimeout(700);
  ok(/5 of 17|4 of 17/.test(await text(tip)) && await ringsAround('tab-recipes') && (await p.locator('.tab-on').textContent()) === 'Batches', 'Back from a tab goes back to the screen before, and stays');
  await p.getByRole('link', { name: 'Recipes' }).click();
  ok(await until(async () => /A recipe is a way to make/.test(await text(tip))), 'and on again');
  // Off the step's screen: the tip says where it is
  await p.getByRole('link', { name: 'Batches' }).click();
  ok(await until(async () => /This step is on Recipes/.test(await text(tip))), 'away from it: "This step is on Recipes"');
  await tip.getByRole('button', { name: 'Go to Recipes' }).click();
  ok(await until(async () => /A recipe is a way/.test(await text(tip))), 'Go to Recipes goes back');
  await next();
  await p.getByRole('link', { name: 'Cellar' }).click();
  ok(await until(async () => /The cellar holds the bottles/.test(await text(tip))), 'Cellar, and what it is for');
  await p.waitForTimeout(300); ok((await ring.count()) === 0, 'nothing ringed there either');
  await next();
  await p.getByRole('link', { name: 'More' }).click();
  ok(await atStep('More'), 'More');
  // The arrow to Backups, passed over with Next, doesn't stay for Settings, which is on screen
  await next(); await atStep('Your brew log is yours');
  ok(await until(async () => (await p.getByRole('button', { name: 'Scroll down to it' }).count()) === 1), 'Backups is below the screen: an arrow points down');
  await next(); await atStep('Settings');
  ok(await ringsAround('more-settings') && (await p.getByRole('button', { name: /^Scroll (down|up) to it$/ }).count()) === 0, 'Next without tapping it: Settings is ringed, with no arrow left over');
  await tip.getByRole('button', { name: 'Back' }).click();
  ok(await atStep('Your brew log is yours') && /no account/.test(await text(tip)) && /Save a backup file/.test(await text(tip)) && await reach('backup'), 'Backups: everything stays on this device, so save a backup');
  await next();
  ok(await atStep('Settings') && await reach('more-settings') && /Your turn/.test(await text(tip)), 'Settings, at the top of More, is yours to tap');
  await p.getByRole('link', { name: /^Settings/ }).click();
  ok(await atStep('What you mostly brew') && await reach('brews'), 'on Settings, it starts with what you mostly brew');
  await next();
  ok(await atStep('Mode') && /You're in Simple/.test(await text(tip)) && await reach('more-mode'), 'Mode: says which you picked');
  /** What's ringed is clear of the tip, so one tap of the arrow is enough. The ring shows as soon as any of it is on screen, so the page may still be gliding there: wait for this. */
  const clearOfTip = async (tag) => {
    const t = await p.locator(`[data-tour="${tag}"]`).first().boundingBox(); const tb = await tip.boundingBox();
    return t.y >= 0 && t.y + t.height <= tb.y;
  };
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(250);
  const up = p.getByRole('button', { name: 'Scroll up to it' });
  ok(await until(async () => (await up.count()) === 1), 'scrolled to the bottom: an arrow points up');
  await up.click();
  ok(await ringsAround('more-mode') && await until(() => clearOfTip('more-mode')), 'one tap of it scrolls all the way back up, clear of the tip');
  await next(); ok(await atStep('Volume and weight') && await reach('units-volume'), 'Volume and weight');
  // Mid-scroll, before a frame has passed, the ring is still round it: it moves with the page.
  const drift = await p.evaluate(() => {
    const t = document.querySelector('[data-tour="units-volume"]'); const r = document.querySelector('.coach-ring');
    const gap = () => r.getBoundingClientRect().top - t.getBoundingClientRect().top;
    const before = gap(); window.scrollBy(0, 60); const after = gap(); window.scrollBy(0, -60);
    return Math.abs(after - before);
  });
  ok(drift < 1, 'the ring scrolls with the page, with no lag');
  await next(); ok(await atStep('Temperature') && await reach('units-temp'), 'Temperature');
  await next(); ok(await atStep('Appearance') && await reach('appearance'), 'Appearance (no currency in Simple)');
  await next(); ok(await atStep('All set') && /clear them here/.test(await text(tip)), 'last: All set, with where the samples are cleared');

  // Below the screen: an arrow, which scrolls to it
  await p.waitForTimeout(700); await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(200);
  const arrow = p.getByRole('button', { name: 'Scroll down to it' });
  ok(await until(async () => (await arrow.count()) === 1), 'it is below the screen: an arrow points down');
  await p.screenshot({ path: out + '/lesson-arrow.png' });
  ok((await ring.count()) === 0, 'and no ring until it shows');
  await arrow.click();
  ok(await ringsAround('sample-data'), 'tapping the arrow scrolls to it, and the ring shows');
  ok(await until(() => clearOfTip('sample-data')), 'in one tap, clear of the tip');
  ok((await arrow.count()) === 0, 'and the arrow goes');
  ok((await tip.getByRole('button', { name: 'Finish' }).count()) === 1, 'the last step has Finish');
  await tip.getByRole('button', { name: 'Back' }).click();
  ok(await atStep('Appearance'), 'Back goes back a step');
  await next(); await atStep('All set'); await next();
  ok(await until(async () => (await tip.count()) === 0), 'Finish ends the lesson');

  // Batches says nothing of lessons: they're in More, done ticked
  /** Batches, with its shelf up, has no card about lessons. */
  const noCard = async (page) => {
    await page.goto(BASE + '/'); await page.locator('.shelf-item').first().waitFor(); await page.waitForTimeout(300);
    return (await page.getByRole('main').getByText(/Get started|You're all set|Lesson/i).count()) === 0;
  };
  ok(await noCard(p), 'a lesson done: no card about lessons on Batches');
  await p.goto(BASE + '/#/more');
  const lessons = p.locator('section[aria-label="Lessons"]');
  const lessonsToggle = lessons.getByRole('button', { name: /^Lessons/ });
  ok(/1 of 1 done/.test(await text(lessonsToggle)) && (await lessonsToggle.getAttribute('aria-expanded')) === 'false', 'More: Lessons is folded, 1 of 1 done');
  await lessonsToggle.click();
  ok((await lessons.getByRole('button', { name: 'Take again: Getting around' }).count()) === 1, 'More lists it, done, to take again');
  await lessons.getByRole('button', { name: 'Take again: Getting around' }).click();
  ok(await atStep('Batches'), 'Again starts it over, on Batches');
  await tip.getByRole('button', { name: 'Stop the lesson' }).click();
  ok(await until(async () => (await tip.count()) === 0), '× stops it');
  ok(await noCard(p), 'a lesson stopped: no card on Batches either');

  // Advanced: a currency step
  await p.goto(BASE + '/#/settings'); await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Advanced' }).click();
  await until(async () => (await p.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Advanced' }).getAttribute('aria-pressed')) === 'true');
  await p.goto(BASE + '/#/more'); await lessonsToggle.click();
  await lessons.getByRole('button', { name: 'Take again: Getting around' }).click();
  ok(await until(async () => /Step 1 of 18/.test(await text(tip))), 'in Advanced it has 18 steps, with currency');
  await tip.getByRole('button', { name: 'Stop the lesson' }).click();

  // Clear the sample data: the samples go, your own batch stays
  await p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('brewhive'); q.onsuccess = () => r(q.result); });
    const now = new Date().toISOString();
    await new Promise((r) => { const tx = db.transaction('batches', 'readwrite'); tx.objectStore('batches').put({ id: 'mine', name: 'My First Mead', status: 'planned', startDate: now.slice(0, 10), createdAt: now, updatedAt: now, deletedAt: null, ingredients: [], og: null, fg: null, volumeL: null, targetOG: null, targetFG: null, notes: '', icon: 'honey', extraIcons: [], color: '#e8a33a', rating: null, beverageType: 'mead', style: '' }); tx.oncomplete = r; });
    db.close();
  });
  await p.goto(BASE + '/#/settings');
  await p.getByRole('button', { name: 'Clear the sample data' }).click();
  await p.getByRole('dialog', { name: 'Clear the sample data?' }).getByRole('button', { name: 'Clear the sample data' }).click();
  await p.getByText('Sample data cleared').waitFor();
  await p.goto(BASE + '/');
  ok(await until(async () => (await p.locator('.shelf-item').evaluateAll((l) => l.map((x) => x.textContent.trim()).filter(Boolean))).join('|') === 'My First MeadPlanned', 10000), 'the samples go, and your own batch stays');
  await p.goto(BASE + '/#/recipes');
  ok(await until(async () => (await p.locator('.shelf-item').count()) === 0), 'sample recipes go too');
  await p.goto(BASE + '/#/more'); await lessonsToggle.click();

  // A lesson brings the samples back if they've gone
  await lessons.getByRole('button', { name: 'Take again: Getting around' }).click();
  ok(await until(async () => (await p.locator('.shelf-item').evaluateAll((l) => l.filter((x) => x.textContent.trim()).length)) > 5, 10000), 'taking a lesson loads the samples again: ' + errors.join(' | ') + ' ' + p.url() + ' ' + (await p.locator('.shelf-item').count()));
  await tip.getByRole('button', { name: 'Stop the lesson' }).click();

  // Someone with batches already: no welcome. Not shown around: an empty shelf, in the mode picked.
  const p2 = await ctx.newPage(); await p2.goto(BASE + '/'); await p2.waitForSelector('.shelf-item');
  ok((await p2.getByRole('heading', { name: 'Welcome to BrewHive' }).count()) === 0, 'with batches already, no welcome');
  const fresh = await b.newContext({ viewport: { width: 390, height: 844 } });
  await fresh.addInitScript(() => { window.__brewhiveWelcome = true; });
  const p3 = await fresh.newPage();
  await p3.goto(BASE + '/'); await p3.getByRole('heading', { name: 'Welcome to BrewHive' }).waitFor();
  await p3.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: /^Advanced/ }).click();
  await p3.getByRole('checkbox', { name: /Show me around/ }).uncheck();
  await p3.getByRole('button', { name: 'Start' }).click();
  ok(await until(async () => (await p3.getByRole('button', { name: 'Load sample data' }).count()) === 1), 'not shown around: an empty shelf');
  ok((await p3.getByRole('region', { name: /^Lesson: / }).count()) === 0, 'and no lesson');
  ok((await p3.locator('.bring-in .bring-row strong').allInnerTexts()).join() === 'Restore a BrewHive backup,Sync with another device,Import from MeadCorner', 'the empty shelf has the ways to bring in a brew log');
  await p3.screenshot({ path: out + '/empty-shelf.png' });
  await p3.getByRole('button', { name: 'Load sample data' }).click();
  await p3.getByText('Sample data added').waitFor();
  ok(await noCard(p3), 'with batches on the shelf, still no card about lessons');
  await p3.goto(BASE + '/#/settings');
  ok((await p3.getByRole('group', { name: 'Mode' }).getByRole('button', { name: 'Advanced' }).getAttribute('aria-pressed')) === 'true', 'in the mode picked');

  // Bringing in a brew log from the welcome
  const newcomer = async () => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 } });
    await c.addInitScript(() => { window.__brewhiveWelcome = true; });
    const q = await c.newPage(); q.on('pageerror', (e) => errors.push(e.message));
    await q.goto(BASE + '/'); await q.getByRole('heading', { name: 'Welcome to BrewHive' }).waitFor();
    await q.getByRole('radio', { name: 'Cider', exact: true }).click();
    await q.getByRole('radio', { name: /^Advanced/ }).click();
    await q.getByRole('button', { name: /^Already have a brew log/ }).click();
    return q;
  };
  const picked = async (q) => { await q.goto(BASE + '/#/more'); return text(q.locator('[data-tour="more-settings"]')); };
  const at = '2026-01-02T00:00:00.000Z';
  const base = { createdAt: at, updatedAt: at, deletedAt: null };
  const recipe = { ...base, id: 'r1', name: 'Backed Up Mead', beverageType: 'mead', style: '', icon: 'traditional', batchVolumeL: 4, ingredients: [], steps: [], notes: '' };
  const restore = async (settings) => {
    const q = await newcomer();
    const backup = { app: 'brewhive', formatVersion: 1, exportedAt: at, data: { recipes: [recipe], ...(settings ? { settings: [{ id: 'app', ...settings }] } : {}) } };
    await q.locator('input[name=backup-file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    const sheet = q.getByRole('dialog', { name: 'Restore this backup?' }); await sheet.waitFor();
    ok((await q.locator('.welcome').count()) === 1, 'a backup shows what is in it, still on the welcome');
    await sheet.getByRole('button', { name: 'Restore', exact: true }).click();
    ok(await until(async () => (await q.locator('.welcome').count()) === 0), 'restoring it ends the welcome');
    ok(await until(async () => (await q.getByText(/^Backup restored/).count()) === 1), 'and says so');
    await q.goto(BASE + '/#/recipes');
    ok(await until(async () => (await q.getByText('Backed Up Mead').count()) > 0), 'its recipe is there');
    return q;
  };
  let q = await restore({ units: 'metric', theme: 'system', currency: 'USD', mode: 'simple', brews: 'wine' });
  ok(/Simple · Wine · Metric/.test(await picked(q)), 'with the settings from the backup, not the ones picked: ' + (await picked(q)));
  await q.reload(); await q.getByRole('navigation', { name: 'Main' }).waitFor();
  ok((await q.locator('.welcome').count()) === 0, 'and no welcome after a reload');
  q = await restore(null);
  ok(/Advanced · Cider/.test(await picked(q)), 'a backup with no settings keeps what was picked');
  q = await newcomer();
  await q.getByRole('button', { name: /^Import from MeadCorner/ }).click();
  await q.getByRole('heading', { name: 'From MeadCorner' }).waitFor();
  ok(/Advanced · Cider/.test(await picked(q)), 'MeadCorner goes straight to its file, with what was picked');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
