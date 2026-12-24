import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkOpener, lockDataKey, newDataKey, newLinkCode, newRecoveryKey, openDataKey, readLinkCode, readRecoveryKey, recordKeys, recoveryOpener } from './syncKeys.ts';

test('a recovery key reads back however it’s typed, and a mistake is noticed', async () => {
  const key = await newRecoveryKey();
  assert.match(key, /^([0-9A-HJKMNP-TV-Z]{4} ){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  const bytes = await readRecoveryKey(key);
  assert.equal(bytes?.length, 16);
  assert.deepEqual(await readRecoveryKey(key.toLowerCase().replaceAll(' ', '-').replaceAll('0', 'o').replaceAll('1', 'l')), bytes);
  assert.equal(await readRecoveryKey(key.slice(0, -1)), null);
  assert.equal(await readRecoveryKey(''), null);
  let missed = 0;
  for (let i = 0; i < 28; i++) {
    const chars = [...key.replaceAll(' ', '')];
    chars[i] = chars[i] === 'A' ? 'B' : 'A';
    if (await readRecoveryKey(chars.join(''))) missed++;
  }
  // One mistake in 4,096 can slip through, and then no account has that key.
  assert.ok(missed <= 1);
});

test('a link code is 12 characters', () => {
  const code = newLinkCode();
  assert.match(code, /^\S{4} \S{4} \S{4}$/);
  assert.equal(readLinkCode(code.toLowerCase()), code.replaceAll(' ', ''));
  assert.equal(readLinkCode('K7QM 2XV9'), null);
  assert.equal(readLinkCode('K7QM 2XV9 TRZU'), null);
});

test('the data key opens with what locked it, and nothing else', async () => {
  const dataKey = newDataKey();
  for (const [a, b] of [
    [await recoveryOpener(await newRecoveryKey()), await recoveryOpener(await newRecoveryKey())],
    [await linkOpener(newLinkCode()), await linkOpener(newLinkCode())],
  ]) {
    const wrapped = await lockDataKey(dataKey, a!);
    assert.equal(wrapped.length, 82);
    assert.deepEqual(await openDataKey(wrapped, a!), dataKey);
    await assert.rejects(openDataKey(wrapped, b!));
    assert.notEqual(a!.token, a!.hash);
  }
});

test('the same recovery key always gives the same token, on any device', async () => {
  // Fixed, so a change here that would lock people out is noticed.
  const opener = await recoveryOpener('0000 0000 0000 0000 0000 0000 0' + (await zeroCheck()));
  assert.equal(opener?.token, '3IbO9929ku-CDQbi7akjMdvuVQVTKk-qH1wc2S7jE_w');
});
/** The last three characters of the key that's all zeros. */
async function zeroCheck(): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(16)));
  const bits = (hash[0] << 4) | (hash[1] >> 4);
  return [bits >> 10, (bits >> 5) & 31, bits & 31].map((n) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[n]).join('');
}

test('a locked record says nothing about itself, and only opens under its own name', async () => {
  const dataKey = newDataKey();
  const keys = await recordKeys(dataKey);
  const name = await keys.nameOf('batches/bramble');
  assert.match(name, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(await (await recordKeys(dataKey)).nameOf('batches/bramble'), name);
  assert.notEqual(await (await recordKeys(newDataKey())).nameOf('batches/bramble'), name);
  const data = await keys.lock(name, { name: 'Bramble Melomel' });
  assert.notEqual(await keys.lock(name, { name: 'Bramble Melomel' }), data);
  assert.deepEqual(await keys.open(name, data), { name: 'Bramble Melomel' });
  await assert.rejects(keys.open(await keys.nameOf('batches/other'), data));
  await assert.rejects((await recordKeys(newDataKey())).open(name, data));
});
