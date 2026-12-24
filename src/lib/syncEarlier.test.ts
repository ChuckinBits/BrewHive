// Going back to an earlier day, with the real server between two devices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sqliteSync } from '../../server/src/node.ts';
import { handleSync, type SyncServer } from '../../server/src/sync.ts';
import { fromBase64Url } from './shortLink.ts';
import { dayBefore, earlierDays, planEarlier, readEarlier, stamped, type GoBack } from './syncEarlier.ts';
import { join, makeLinkCode, newAccount, turnOn } from './syncAccount.ts';
import { syncApi, type DeviceApi } from './syncApi.ts';
import { syncNow, type SyncDeviceStore } from './syncEngine.ts';
import { recordKeys, type RecordKeys } from './syncKeys.ts';
import { memoryDevice } from './syncMemory.ts';
import type { SyncRecord } from './syncMerge.ts';
import { isPhotoWaiting, newMarks, photoWork, syncPhotos } from './syncPhotos.ts';
import { keyOf, type SyncKey } from './syncScope.ts';

/** This device's own time, as a day is where you are. */
const at = (day: number, time = '12:00') => new Date(`2026-12-${String(day).padStart(2, '0')}T${time}`);
let now = at(1);

async function twoDevices() {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  const server: SyncServer = {
    store: sqliteSync(),
    ownCode: 'BREW',
    now: () => now,
    photos: {
      bytes: 10_000,
      allBytes: 10_000,
      files: {
        put: async (path, body, size) => kept.set(path, new Uint8Array(await new Response(body).arrayBuffer())).get(path)!.length === size,
        get: async (path) => (kept.has(path) ? { body: new Response(kept.get(path)).body!, size: kept.get(path)!.length } : null),
        remove: async (paths) => paths.forEach((p) => kept.delete(p)),
      },
    },
  };
  const api = syncApi('https://cloud.example.com', async (url, options) => {
    const { body } = options;
    return handleSync(new Request(url, { ...options, signal: null, headers: { ...options.headers, ...(body instanceof ArrayBuffer ? { 'Content-Length': String(body.byteLength) } : {}) } }), server);
  });
  const { account } = await turnOn(api, 'BREW', await newAccount());
  const { code } = await makeLinkCode(api.as(account.token), account);
  const other = await join(api, code);
  const keys = await recordKeys(fromBase64Url(account.dataKey));
  return { server, phone: device(api.as(account.token), keys), pc: device(api.as(other.token), keys) };
}

function device(api: DeviceApi, keys: RecordKeys) {
  const memory = memoryDevice();
  const marks = newMarks();
  const jpegs = new Map<string, ArrayBuffer>();
  const store: SyncDeviceStore = {
    async read() {
      const all = await memory.read();
      return { ...all, notYet: isPhotoWaiting(all, marks) };
    },
    async save(write) {
      for (const { key, now: record } of write.records) if (key.startsWith('photos/') && record.deletedAt) jpegs.delete(record.id);
      return memory.save(write);
    },
  };
  const records = async () => void (await syncNow(store, api, keys));
  const put = (key: SyncKey, change: object) => {
    const old = memory.records.get(key);
    const stamp = now.toISOString();
    memory.records.set(key, { createdAt: stamp, deletedAt: null, ...old, ...change, id: key.split('/')[1], updatedAt: stamp } as SyncRecord);
  };
  return {
    records: memory.records,
    jpegs,
    put,
    remove: (key: SyncKey) => (jpegs.delete(key.split('/')[1]), put(key, { deletedAt: now.toISOString(), ...(key.startsWith('photos/') ? { bytes: 0 } : {}) })),
    get: (key: SyncKey) => memory.records.get(key),
    async sync() {
      await records();
      await syncPhotos({
        api, keys, marks, records,
        look: async () => photoWork(await store.read(), new Set(jpegs.keys()), marks),
        photos: { here: async () => new Set(jpegs.keys()), read: async (id) => jpegs.get(id) ?? null, save: async (id, jpeg) => !!jpegs.set(id, jpeg) },
      });
    },
    earlier: () => readEarlier(api, keys),
    go(changes: GoBack[]) {
      for (const { key, now: record } of stamped(changes, now.toISOString())) memory.records.set(key, record);
    },
  };
}
type Device = ReturnType<typeof device>;
const batch = (name: string, more: object = {}) => ({ name, beverageType: 'mead', status: 'primary', startDate: '2026-11-20', volumeL: 4, volumeUnit: 'gal', ingredients: [], ...more });
const days = async (d: Device, today = '2026-12-24') => earlierDays(await d.earlier(), d.records, today).map((x) => `${x.day.slice(5)} ${x.what}`);
const plan = async (d: Device, day: string) => planEarlier(await d.earlier(), d.records, day);
const cyser = keyOf('batches', 'cyser');
const bochet = keyOf('batches', 'bochet');

test('each day says what happened on it, and going back undoes it on every device', async () => {
  const { phone, pc } = await twoDevices();
  now = at(20);
  phone.put(cyser, batch('Cyser', { notes: 'First' }));
  phone.put(bochet, batch('Bochet'));
  await phone.sync();
  await pc.sync();
  now = at(21, '23:50');
  pc.put(cyser, { notes: 'Second' });
  await pc.sync();
  now = at(22, '00:05');
  await phone.sync();
  phone.put(cyser, { notes: 'Third' });
  phone.remove(bochet);
  phone.put(keyOf('events', 'e'), { batchId: 'cyser', type: 'note', date: '2026-12-22T00:05', note: 'Racked' });
  await phone.sync();
  now = at(24);
  await pc.sync();
  assert.deepEqual(await days(pc), ['12-22 Bochet deleted. Cyser changed. 1 timeline entry added', '12-21 Cyser changed']);
  const from22 = await plan(pc, '2026-12-22');
  assert.deepEqual([from22.back.map((c) => c.key), from22.changed.map((c) => c.now.notes), from22.addedRows[0].name], [[bochet], ['Second'], '1 timeline entry']);
  const from21 = await plan(pc, '2026-12-21');
  assert.deepEqual(from21.changed.map((c) => c.now.notes), ['First']);
  pc.go([...from21.back, ...from21.changed]);
  await pc.sync();
  await phone.sync();
  assert.deepEqual([phone.get(cyser)!.notes, phone.get(bochet)!.deletedAt, phone.get(keyOf('events', 'e'))!.deletedAt], ['First', null, null]);
  // It's a change of its own, and the 21st is as it was again.
  assert.deepEqual(await days(phone), ['12-24 Cyser changed', '12-22 Bochet deleted. Cyser changed. 1 timeline entry added']);
});

test('a photo that was deleted comes back on every device, while the server has it', async () => {
  const { phone, pc, server } = await twoDevices();
  now = at(20);
  phone.put(cyser, batch('Cyser'));
  for (const id of ['one', 'two']) {
    phone.jpegs.set(id, new TextEncoder().encode(`jpeg ${id}`).buffer);
    phone.put(keyOf('photos', id), { batchId: 'cyser', eventId: null, cellarId: null, recipeId: null, width: 4, height: 3, bytes: 8, quality: 'standard', caption: '', takenAt: '2026-12-20T10:00', frame: null });
  }
  await phone.sync();
  await pc.sync();
  now = at(22);
  phone.remove(cyser);
  phone.remove(keyOf('photos', 'one'));
  // A recipe's cover: it only left the batch.
  phone.put(keyOf('photos', 'two'), { batchId: null, recipeId: 'r' });
  await phone.sync();
  await pc.sync();
  assert.deepEqual([pc.jpegs.size, (await phone.earlier()).photos.size], [1, 1]);
  const { back, changed, backRows } = await plan(pc, '2026-12-22');
  assert.deepEqual([back.length, changed.length, backRows.map((r) => r.name)], [3, 0, ['Cyser', '1 photo', '1 photo']]);
  pc.go(back);
  await pc.sync();
  await phone.sync();
  for (const d of [phone, pc]) assert.deepEqual([d.jpegs.size, new TextDecoder().decode(d.jpegs.get('one')), d.get(keyOf('photos', 'two'))!.batchId], [2, 'jpeg one', 'cyser']);
  // Once it's gone from the server, it isn't offered.
  phone.remove(keyOf('photos', 'one'));
  await phone.sync();
  await server.store.dropDeleted('2027-01-01');
  assert.deepEqual((await plan(phone, '2026-12-22')).back, []);
});

test('what was added to a recipe or the settings since stays', async () => {
  const { phone } = await twoDevices();
  const recipe = keyOf('recipes', 'r');
  const settings = keyOf('settings', 'app');
  const snapshot = { name: 'Bochet' };
  now = at(20);
  phone.put(recipe, { name: 'Bochet', beverageType: 'mead', batchSizeL: 4, volumeUnit: 'gal', ingredients: [], steps: [], notes: 'Before', versions: [{ number: 1, snapshot, createdAt: at(20).toISOString() }], currentVersion: 1 });
  phone.records.set(settings, { id: 'app', units: 'us', ingredientCategories: [{ id: 'honey', label: 'Honey' }] });
  await phone.sync();
  now = at(22);
  const saved = phone.get(recipe)!;
  phone.put(recipe, { notes: 'After', versions: [...(saved.versions as object[]), { number: 2, snapshot, createdAt: at(22).toISOString() }], currentVersion: 2 });
  phone.records.set(settings, { id: 'app', units: 'metric', ingredientCategories: [{ id: 'honey', label: 'Honey' }, { id: 'hops', label: 'Hops' }] });
  await phone.sync();
  assert.deepEqual(await days(phone), ['12-22 Bochet and Settings changed']);
  const { changed } = await plan(phone, '2026-12-22');
  const [r, s] = [recipe, settings].map((key) => changed.find((c) => c.key === key)!.now);
  assert.deepEqual([r.notes, (r.versions as { number: number }[]).map((v) => v.number), r.currentVersion], ['Before', [1, 2], 2]);
  assert.deepEqual([s.units, (s.ingredientCategories as { id: string }[]).map((c) => c.id), 'updatedAt' in s], ['us', ['honey', 'hops'], false]);
});

test('something made since stays as it is, or comes back as it last was', async () => {
  const { phone } = await twoDevices();
  now = at(22);
  phone.put(cyser, batch('Cyser', { notes: 'First' }));
  phone.put(bochet, batch('Bochet', { notes: 'First' }));
  await phone.sync();
  now = at(22, '13:00');
  phone.put(cyser, { notes: 'Second' });
  phone.put(bochet, { notes: 'Second' });
  await phone.sync();
  assert.deepEqual(await days(phone), []);
  now = at(22, '14:00');
  phone.remove(bochet);
  await phone.sync();
  assert.deepEqual(await days(phone), ['12-22 Bochet deleted. Cyser added']);
  const { back, changed } = await plan(phone, '2026-12-22');
  assert.deepEqual([back.map((c) => c.now.notes), changed], [['Second'], []]);
});

test('only whole days from the last 30 are offered', async () => {
  const { phone, server } = await twoDevices();
  server.maxEarlier = 1200;
  now = at(1);
  phone.put(cyser, batch('Cyser', { notes: '0' }));
  await phone.sync();
  for (const day of [2, 3, 4]) {
    now = at(day);
    phone.put(cyser, { notes: String(day) });
    await phone.sync();
  }
  const listed = await days(phone, '2026-12-05');
  assert.ok(listed.length > 0 && listed.length < 3 && listed[0].startsWith('12-04'), listed.join());
  assert.ok((await phone.earlier()).cut >= at(2, '00:00').getTime());
  assert.deepEqual(await days(phone, '2027-01-03'), listed.filter((d) => d.startsWith('12-05')));
  assert.deepEqual([dayBefore('2026-03-01'), dayBefore('2026-12-31', -1)], ['2026-02-28', '2027-01-01']);
});
