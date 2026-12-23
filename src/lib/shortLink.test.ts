import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloudConfig } from './cloudAddress.ts';
import { decodeShared, encodeShared, type SharedRecipe } from './recipeShare.ts';
import { contentsOf, contentsText, countLinks, idOf, lock, newDeleteCode, newPublicId, newSecret, PUBLIC_ID, publicIdIn, secretIn, unlock } from './shortLink.ts';

const recipe: SharedRecipe = { brewhive: 'recipe', format: 1, id: 'abc', version: 2, name: 'Bramble Melomel', type: 'mead', ingredients: [{ name: 'Clover honey', quantity: '3', unit: 'lb' }], steps: ['Mix.'] };

test('a recipe locked with a link comes back the same', async () => {
  const code = await encodeShared(recipe);
  const secret = newSecret();
  const { id, data } = await lock(code, secret);
  assert.equal(await unlock(data, secret), code);
  assert.equal((await decodeShared(await unlock(data, secret))).name, 'Bramble Melomel');
  assert.equal(id, await idOf(secret));
});

test('what the server gets has neither the recipe nor the key in it', async () => {
  const secret = newSecret();
  const { id, data } = await lock(await encodeShared(recipe), secret);
  assert.match(id, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(id, secret);
  const sent = Buffer.from(data, 'base64url').toString('latin1');
  assert.ok(!sent.includes('Bramble') && !data.includes(secret));
  // The same recipe locked twice looks different each time.
  assert.notEqual((await lock(await encodeShared(recipe), secret)).data, data);
});

test('the wrong link, or a changed recipe, doesn’t open', async () => {
  const secret = newSecret();
  const { data } = await lock(await encodeShared(recipe), secret);
  await assert.rejects(unlock(data, newSecret()));
  const bytes = Buffer.from(data, 'base64url');
  bytes[40] ^= 1;
  await assert.rejects(unlock(bytes.toString('base64url'), secret));
  bytes[0] = 2;
  await assert.rejects(unlock(bytes.toString('base64url'), secret), /newer BrewHive/);
});

test('the format stays the same, so links already printed keep opening', async () => {
  const secret = 'AAECAwQFBgcICQoLDA0ODw';
  assert.equal(await idOf(secret), 'OOwLUenxuYy5Dp7IPm5urg');
  assert.equal(await unlock('ASd4Y7mwSJ_DhnjkYaz3lBni7xY6iFFwKKZlEGsBBWo', secret), '0e30');
});

test('secrets and delete codes are new each time, and long enough', () => {
  const secrets = new Set(Array.from({ length: 200 }, newSecret));
  assert.equal(secrets.size, 200);
  assert.ok([...secrets].every((s) => /^[A-Za-z0-9_-]{22}$/.test(s)));
  assert.match(newDeleteCode(), /^[A-Za-z0-9_-]{32}$/);
});

test('finds a short link in pasted text, and doesn’t mistake a long one for it', () => {
  const s = 'k7Qm2xV9tRz4LwB8sNcE1g';
  assert.equal(secretIn(`Try this: https://brewhive.app/r/#${s}. So good!`), s);
  assert.equal(secretIn(`<https://brewhive.app/r/#${s}>`), s);
  assert.equal(secretIn(`brewhive.app/app/#/s/${s}`), s);
  assert.equal(secretIn(`https://brew.example.com/#${s}`), s);
  assert.equal(secretIn(`https://brewhive.app/r/#${s.slice(0, 20)}`), null);
  assert.equal(secretIn(`https://brewhive.app/r/#${s}xyz`), null);
  assert.equal(secretIn('https://brewhive.app/app/#/r/1aaaaaaaaaaaaaaaaaaaaa'), null);
});

test('knows a link was made for the same recipe and choices', async () => {
  assert.equal(await contentsOf(recipe), await contentsOf({ ...recipe, id: 'another' }));
  assert.notEqual(await contentsOf(recipe), await contentsOf({ ...recipe, notes: 'Better after a year.' }));
});

test('says what goes along', () => {
  assert.equal(contentsText({ steps: true, notes: false, name: false }), 'It has what you chose in Share: steps, but not your notes or your name.');
  assert.equal(contentsText({ steps: true, notes: true, name: true }), 'It has what you chose in Share: steps, your notes and your name.');
  assert.equal(contentsText({ steps: false, name: false }), 'It has the recipe, but not steps or your name, as you chose in Share.');
  assert.equal(contentsText({}), 'It has the recipe as you see it in Share.');
});

test('counts links, and takes another server’s address', () => {
  const link = { secret: '', deleteCode: '', madeAt: '', contents: '' };
  assert.equal(countLinks([{}, { shortLinks: [link] }, { shortLinks: [link, link] }]), 3);
  assert.deepEqual(cloudConfig({ VITE_CLOUD_URL: 'https://links.example.com/', VITE_SHORT_LINK_START: 'https://brew.example.com/#' }), { address: 'https://links.example.com', publicAddress: 'https://links.example.com', linkStart: 'https://brew.example.com/#' });
  assert.equal(cloudConfig().linkStart, 'https://brewhive.app/r/#');
});

test('public ids are new each time and have nothing that’s hard to read in print', () => {
  const ids = new Set(Array.from({ length: 500 }, newPublicId));
  assert.equal(ids.size, 500);
  assert.ok([...ids].every((id) => PUBLIC_ID.test(id) && !/[0OoIl1]/.test(id)));
});

test('finds a public link in pasted text, from its own server only', () => {
  const start = 'cloud.brewhive.app/r/';
  assert.equal(publicIdIn('Try this: https://cloud.brewhive.app/r/k7Qm2xV9. So good!', start), 'k7Qm2xV9');
  assert.equal(publicIdIn('cloud.brewhive.app/r/k7Qm2xV9/report', start), 'k7Qm2xV9');
  for (const other of ['https://example.com/r/k7Qm2xV9', 'https://cloud.brewhive.app/r/k7Qm2x', 'https://cloud.brewhive.app/r/k7Qm2xV9ab', 'https://brewhive.app/r/#k7Qm2xV9tRz4LwB8sNcE1g', '']) {
    assert.equal(publicIdIn(other, start), null, other);
  }
  // And neither kind of short link is mistaken for the other.
  assert.equal(secretIn('https://cloud.brewhive.app/r/k7Qm2xV9'), null);
});
