const { chromium } = require('playwright');
const BASE = process.env.BREWHIVE_URL || 'http://localhost:4173';
// On a phone, Add photos offers Take photo (straight to the camera) or Choose photos: Android's
// photo picker doesn't offer the camera when several photos may be picked. A computer goes
// straight to its files (the other photo checks).
const fs = require('fs');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const photo = `${out}/camera.jpg`;
  await p.goto(BASE + '/'); await p.getByRole('button', { name: 'Load sample data' }).click(); await p.waitForSelector('.shelf-item');
  const b64 = await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#c80'; x.fillRect(0, 0, 800, 600);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); const a = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const v of a) s += String.fromCharCode(v); return btoa(s);
  });
  fs.writeFileSync(photo, Buffer.from(b64, 'base64'));

  await p.locator('.shelf-item', { hasText: 'Winter Spice' }).first().tap(); await p.waitForSelector('.hero');
  await p.getByRole('button', { name: 'Add photos' }).tap();
  const choice = p.getByRole('dialog', { name: 'Take or choose photos' });
  await choice.waitFor();
  ok((await choice.getByRole('button', { name: 'Take photo' }).count()) === 1 && (await choice.getByRole('button', { name: 'Choose photos' }).count()) === 1, 'a phone offers Take photo and Choose photos');
  await p.screenshot({ path: out + '/camera-choice.png' });

  const [cam] = await Promise.all([p.waitForEvent('filechooser'), choice.getByRole('button', { name: 'Take photo' }).tap()]);
  ok((await cam.element().getAttribute('capture')) === 'environment' && !cam.isMultiple(), 'Take photo opens the camera (the back one), for one photo');
  await cam.setFiles(photo);
  const add = p.getByRole('dialog', { name: 'Add photo' });
  await add.waitFor();
  ok(true, 'the photo taken opens Add photo');
  await add.getByRole('button', { name: 'Close' }).tap();

  await p.getByRole('button', { name: 'Add photos' }).tap(); await choice.waitFor();
  const [lib] = await Promise.all([p.waitForEvent('filechooser'), choice.getByRole('button', { name: 'Choose photos' }).tap()]);
  ok(lib.isMultiple() && !(await lib.element().getAttribute('capture')), 'Choose photos opens the library, for several');
  await lib.setFiles([photo, photo]);
  await p.getByRole('dialog', { name: 'Add photos' }).waitFor();
  ok(true, 'and opens Add photos with them');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));

  // An iPhone asks Photo Library, Take Photo or Choose File itself: straight there, no second menu
  const ip = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' })).newPage();
  await ip.goto(BASE + '/'); await ip.getByRole('button', { name: 'Load sample data' }).click(); await ip.waitForSelector('.shelf-item');
  await ip.locator('.shelf-item', { hasText: 'Winter Spice' }).first().tap(); await ip.waitForSelector('.hero');
  const [iosPick] = await Promise.all([ip.waitForEvent('filechooser'), ip.getByRole('button', { name: 'Add photos' }).tap()]);
  ok(iosPick.isMultiple() && !(await iosPick.element().getAttribute('capture')), "an iPhone goes straight to its own menu (no choice of ours first), for several");
  ok((await ip.getByRole('dialog', { name: 'Take or choose photos' }).count()) === 0, 'with no Take or choose sheet');
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
