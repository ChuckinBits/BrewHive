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
// Two BrewHive pages on one device, and one stops halfway through a save, as a phone can do to a page in
// the background. The other says why it can't open and opens by itself later. A save that was already
// asked for finishes without its page, so it holds nobody up.
(async () => {
  const b = await chromium.launch();
  const out = process.argv[2] || '/tmp';
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' });
  const errors = [];
  const page = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => errors.push(e.message)); return p; };
  const first = await page();
  await first.goto(BASE + '/');
  await first.getByRole('navigation', { name: 'Main' }).waitFor();

  // A save that goes on for as long as it's asked for more
  await first.evaluate(() => new Promise((started) => {
    const open = indexedDB.open('brewhive');
    open.onsuccess = () => {
      const settings = open.result.transaction([...open.result.objectStoreNames], 'readwrite').objectStore('settings');
      const next = () => { started(); if (!window.__letGo) settings.get('app').onsuccess = next; };
      next();
    };
  }));
  const second = await page();
  await second.goto(BASE + '/#/cellar');
  let loads = 0; second.on('load', () => loads++);
  const problem = second.getByRole('alert').filter({ hasText: "BrewHive couldn't open its data" });
  ok(await until(async () => (await problem.count()) === 1, 15000), 'while another page is stuck in a save, BrewHive says it couldn’t open its data');
  const text = (await problem.textContent()).replace(/\s+/g, ' ');
  ok(/keeps trying, and opens by itself once it can/.test(text) && /force stop your browser/.test(text) && /Don’t clear the browser’s data or uninstall/.test(text), 'on Android with what to do if it stays, and what not to');
  await second.screenshot({ path: `${out}/pausedpage-stuck.png` });
  await first.evaluate(() => { window.__letGo = true; });
  ok(await until(async () => (await second.getByRole('navigation', { name: 'Main' }).count()) === 1) && loads === 0, 'it opens by itself once the other page lets go, without a reload');
  ok(/#\/cellar$/.test(second.url()) && (await problem.count()) === 0, 'on the page it was opened for');

  // Stopped right after asking for its last write
  await first.goto(BASE + '/#/recipes/new');
  await first.getByLabel('Name', { exact: true }).fill('House Traditional');
  await first.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'recipes') queueMicrotask(() => { const end = Date.now() + 9000; while (Date.now() < end); });
      return request;
    };
  });
  void first.locator('form button[type="submit"]').click().catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
  const from = Date.now();
  await second.goto(BASE + '/#/recipes'); await second.reload();
  await second.locator('.shelf-item', { hasText: 'House Traditional' }).waitFor({ timeout: 5000 }).catch(() => {});
  ok((await second.locator('.shelf-item', { hasText: 'House Traditional' }).count()) === 1 && Date.now() - from < 6000, 'a page stopped right after saving doesn’t hold up the other, and what it saved is there');
  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
