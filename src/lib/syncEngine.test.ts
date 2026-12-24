// Several devices with the real server between them, going offline and changing the same things.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sqliteSync } from '../../server/src/node.ts';
import { MAX_RECORD, handleSync } from '../../server/src/sync.ts';
import type { Recipe } from '../db/types.ts';
import { canonical } from './restorePlan.ts';
import { fromBase64Url } from './shortLink.ts';
import { changeRecoveryKey, join, linkedDevices, makeLinkCode, nameThisDevice, newAccount, recover, turnOn, type SyncAccount } from './syncAccount.ts';
import { SyncError, syncApi, type DeviceApi } from './syncApi.ts';
import { SYNC_FORMAT, syncNow, type SyncDeviceStore, type SyncResult, type Synced } from './syncEngine.ts';
import { newRecoveryKey, recordKeys, type RecordKeys } from './syncKeys.ts';
import type { SyncRecord } from './syncMerge.ts';
import { keyOf, staysHere, type SyncKey } from './syncScope.ts';
import { saveAsNewVersion, withVersions } from './versions.ts';

let clock = Date.parse('2026-12-24T10:00:00Z');
const tick = () => new Date((clock += 1000)).toISOString();

/** The network, which can lose a request or its answer. */
class Net {
  server = { store: sqliteSync(), ownCode: 'BREW' };
  lose: (() => 'request' | 'answer' | null) = () => null;
  /** Runs before each request gets there: another device syncing at the same moment. */
  before: () => Promise<void> = async () => {};
  bodies: string[] = [];
  api = syncApi('https://cloud.example.com', async (url, options) => {
    await this.before();
    const lost = this.lose();
    if (lost === 'request') throw new Error('offline');
    if (typeof options.body === 'string') this.bodies.push(options.body);
    const response = await handleSync(new Request(url, options), this.server);
    if (lost === 'answer') throw new Error('offline');
    return response;
  });
}

class Device implements SyncDeviceStore {
  records = new Map<SyncKey, SyncRecord>();
  synced = new Map<SyncKey, Synced>();
  cursor = 0;
  samples: Record<string, string[]> = {};
  /** Runs once, just before the next save: someone editing while it syncs. */
  meanwhile: (() => void) | null = null;
  api: DeviceApi;
  keys: RecordKeys;
  account: SyncAccount;
  constructor(api: DeviceApi, keys: RecordKeys, account: SyncAccount) {
    this.api = api;
    this.keys = keys;
    this.account = account;
  }
  static async from(net: Net, account: SyncAccount) {
    return new Device(net.api.as(account.token), await recordKeys(fromBase64Url(account.dataKey)), account);
  }
  async read() {
    return { records: new Map(this.records), synced: new Map(this.synced), cursor: this.cursor, staysHere: staysHere(this.records, this.samples) };
  }
  async save(write: Parameters<SyncDeviceStore['save']>[0]) {
    this.meanwhile?.();
    this.meanwhile = null;
    if (write.records.some(({ key, was }) => canonical(this.records.get(key)) !== canonical(was))) return false;
    for (const { key, now } of write.records) this.records.set(key, structuredClone(now));
    for (const { key, synced } of write.synced) this.synced.set(key, structuredClone(synced));
    if (write.cursor !== undefined) this.cursor = write.cursor;
    return true;
  }
  sync = (): Promise<SyncResult> => syncNow(this, this.api, this.keys);

  put(store: Parameters<typeof keyOf>[0], id: string, data: object) {
    const now = tick();
    const old = this.records.get(keyOf(store, id));
    this.records.set(keyOf(store, id), { createdAt: now, deletedAt: null, ...old, ...data, id, updatedAt: now });
  }
  batch(id: string, data: object = {}) {
    const start = { name: id, startDate: '2026-12-01', status: 'primary', beverageType: 'mead', style: '', notes: '', ingredients: [], recipeId: null, rating: null };
    this.put('batches', id, this.records.has(keyOf('batches', id)) ? data : { ...start, ...data });
  }
  entry(id: string, batchId: string) {
    this.put('events', id, { batchId, type: 'note', date: '2026-12-24T10:00', value: null, note: id });
  }
  get = (store: Parameters<typeof keyOf>[0], id: string) => this.records.get(keyOf(store, id));
}

/** Devices linked to one account. */
async function devices(count: number, net = new Net()): Promise<Device[]> {
  const made = await newAccount();
  const { account } = await turnOn(net.api, 'brew', made);
  const all = [await Device.from(net, account)];
  while (all.length < count) all.push(await Device.from(net, await recover(net.api, made.recoveryKey)));
  return all;
}
/** Until nobody has anything new for anyone. */
async function settle(all: Device[]) {
  for (let i = 0; i < 2; i++) for (const d of all) await d.sync();
}
const log = (d: Device) => canonical(Object.fromEntries(d.records));
const agree = (all: Device[]) => all.slice(1).forEach((d) => assert.equal(log(d), log(all[0])));

test('a second device gets everything, by code, and changes go both ways', async () => {
  const net = new Net();
  const [phone] = await devices(1, net);
  phone.batch('Bramble');
  phone.entry('Pitched', 'Bramble');
  assert.deepEqual(await phone.sync(), { received: 0, sent: 2, clashes: [], unreadable: 0, tooBig: [] });
  const { code } = await makeLinkCode(phone.api, phone.account);
  const computer = await Device.from(net, await join(net.api, code));
  assert.equal((await computer.sync()).received, 2);
  computer.batch('Bramble', { notes: 'Smells great' });
  await settle([computer, phone]);
  assert.equal(phone.get('batches', 'Bramble')?.notes, 'Smells great');
  agree([phone, computer]);
  assert.deepEqual(await phone.sync(), { received: 0, sent: 0, clashes: [], unreadable: 0, tooBig: [] });
});

test('the server is never sent anything readable', async () => {
  const net = new Net();
  const [phone] = await devices(1, net);
  phone.batch('Bramble', { notes: 'secret-notes' });
  await nameThisDevice(phone.api, phone.account, 'Kitchen phone');
  await phone.sync();
  const sent = net.bodies.join('\n');
  assert.ok(sent.includes('"changes"'));
  for (const word of ['Bramble', 'secret-notes', 'batches', 'primary', 'Kitchen', phone.account.dataKey, phone.account.token]) assert.ok(!sent.includes(word), word);
  assert.deepEqual((await linkedDevices(phone.api, phone.account)).devices.map((d) => d.name), ['Kitchen phone']);
});

test('coming back with a recovery key, and changing it', async () => {
  const net = new Net();
  const made = await newAccount();
  const phone = await Device.from(net, (await turnOn(net.api, 'brew', made)).account);
  phone.batch('Bramble');
  await phone.sync();
  const back = await Device.from(net, await recover(net.api, made.recoveryKey.toLowerCase()));
  await back.sync();
  agree([phone, back]);
  const next = await newRecoveryKey();
  await changeRecoveryKey(back.api, back.account, next);
  await assert.rejects(recover(net.api, made.recoveryKey), { why: 'recovery' });
  const again = await Device.from(net, await recover(net.api, next));
  await again.sync();
  agree([phone, again]);
  await assert.rejects(recover(net.api, 'K7QM'), { why: 'mistyped' });
  await assert.rejects(join(net.api, 'K7QM 2XV9 TRZ4'), { why: 'link' });
});

test('offline changes to one batch are put together', async () => {
  const [a, b] = await devices(2);
  a.batch('Bramble');
  await settle([a, b]);
  a.batch('Bramble', { notes: 'From a', targetFG: 1.005 });
  a.entry('a1', 'Bramble');
  b.batch('Bramble', { rating: 8, targetFG: 1.01 });
  b.entry('b1', 'Bramble');
  await a.sync();
  const { clashes } = await b.sync();
  assert.deepEqual(clashes.map((c) => [c.field, c.used.targetFG, c.other.targetFG]), [['targetFG', 1.01, 1.005]]);
  await a.sync();
  agree([a, b]);
  const { notes, rating, targetFG } = a.get('batches', 'Bramble')!;
  assert.deepEqual([notes, rating, targetFG, a.records.size], ['From a', 8, 1.01, 3]);
});

test('an entry logged on a batch another device deleted brings the batch back', async () => {
  for (const loggedFirst of [true, false]) {
    const [a, b] = await devices(2);
    a.batch('Bramble');
    a.batch('Cyser');
    await settle([a, b]);
    for (const id of ['Bramble', 'Cyser']) a.put('batches', id, { deletedAt: tick() });
    b.entry('Racked', 'Bramble');
    await settle(loggedFirst ? [b, a, b] : [a, b, a]);
    agree([a, b]);
    assert.equal(a.get('batches', 'Bramble')?.deletedAt, null);
    assert.ok(a.get('batches', 'Cyser')?.deletedAt);
  }
});

test('a batch that’s logged on and then deleted here stays deleted', async () => {
  const [a, b] = await devices(2);
  a.batch('Bramble');
  await settle([a, b]);
  a.entry('Racked', 'Bramble');
  a.put('batches', 'Bramble', { deletedAt: tick() });
  await settle([a, b]);
  agree([a, b]);
  assert.ok(b.get('batches', 'Bramble')?.deletedAt);
});

test('a new recipe version on both devices, and the batch started from one', async () => {
  const [a, b] = await devices(2);
  const start = withVersions({ name: 'Trad', beverageType: 'mead', style: '', ingredients: [], steps: ['Mix'], targetOG: 1.1, createdAt: tick() } as unknown as Recipe);
  a.put('recipes', 'r', start);
  await settle([a, b]);
  a.put('recipes', 'r', saveAsNewVersion({ ...start, targetOG: 1.12 }, 'Stronger'));
  b.put('recipes', 'r', saveAsNewVersion({ ...start, targetOG: 1.08 }, 'Lighter'));
  b.batch('Light', { recipeId: 'r', recipeVersion: 2 });
  await settle([a, b]);
  agree([a, b]);
  const r = a.get('recipes', 'r') as unknown as Recipe;
  assert.deepEqual(r.versions!.map((v) => [v.number, v.name]), [[1, 'Original'], [2, 'Stronger'], [3, 'Lighter']]);
  assert.equal(a.get('batches', 'Light')?.recipeVersion, 3);
});

test('something saved while it’s syncing isn’t lost', async () => {
  const [a, b] = await devices(2);
  a.batch('Bramble');
  await settle([a, b]);
  a.batch('Bramble', { notes: 'From a' });
  await a.sync();
  b.meanwhile = () => b.batch('Bramble', { rating: 9 });
  await b.sync();
  await a.sync();
  agree([a, b]);
  assert.deepEqual([a.get('batches', 'Bramble')?.notes, a.get('batches', 'Bramble')?.rating], ['From a', 9]);
});

test('another device’s change that lands just before this one’s is merged, not replaced', async () => {
  const net = new Net();
  const [a, b] = await devices(2, net);
  a.batch('Bramble');
  await settle([a, b]);
  a.batch('Bramble', { notes: 'From a' });
  b.batch('Bramble', { rating: 9 });
  let requests = 0;
  net.before = async () => {
    // After b has read what's new, and before it sends its own.
    if (++requests === 2) await a.sync();
  };
  await b.sync();
  await a.sync();
  agree([a, b]);
  assert.deepEqual([a.get('batches', 'Bramble')?.notes, a.get('batches', 'Bramble')?.rating], ['From a', 9]);
});

test('a batch deleted along with its photos stays deleted, also when one of them stays as a recipe’s cover', async () => {
  const [a, b] = await devices(2);
  const photo = { batchId: 'Cyser', eventId: null, cellarId: null, recipeId: null, width: 4, height: 3, bytes: 9, quality: 'standard', caption: '', takenAt: '2026-12-01T10:00', frame: null };
  a.batch('Cyser');
  a.put('photos', 'cover', photo);
  await settle([a, b]);
  a.put('batches', 'Cyser', { deletedAt: '2026-12-24T10:00:00.000Z' });
  a.put('photos', 'cover', { batchId: null, recipeId: 'r' });
  await settle([a, b]);
  agree([a, b]);
  assert.ok(b.get('batches', 'Cyser')?.deletedAt);
});

test('samples and untouched starter ingredients stay on the device', async () => {
  const [a, b] = await devices(2);
  a.batch('Sample');
  a.entry('sample-entry', 'Sample');
  a.entry('added-to-it', 'Sample');
  a.put('cellar', 'bottle', { batchId: 'Sample', name: 'x', bottledDate: '2026-12-01', count: 1, bottleSizeMl: 750 });
  a.put('pours', 'pour', { cellarEntryId: 'bottle', date: '2026-12-02', count: 1, type: 'drank', note: '' });
  a.samples = { batches: ['Sample'], events: ['sample-entry'] };
  a.put('ingredients', 'starter-honey', { name: 'Honey', category: 'honey' });
  a.put('ingredients', 'starter-yeast', { name: 'Yeast', category: 'yeast' });
  a.put('ingredients', 'starter-yeast', { notes: 'My favorite' });
  a.batch('Mine');
  await settle([a, b]);
  assert.deepEqual([...b.records.keys()].sort(), ['batches/Mine', 'ingredients/starter-yeast']);
});

test('settings: a device that links takes the shared ones, and later changes go both ways', async () => {
  const [a, b] = await devices(2);
  a.records.set('settings/app', { id: 'app', units: 'us', mode: 'advanced' });
  b.records.set('settings/app', { id: 'app', units: 'metric', mode: 'simple' });
  await settle([a, b]);
  assert.deepEqual(b.get('settings', 'app'), { id: 'app', units: 'us', mode: 'advanced' });
  a.records.set('settings/app', { id: 'app', units: 'us', mode: 'simple' });
  b.records.set('settings/app', { id: 'app', units: 'metric', mode: 'advanced' });
  await settle([a, b]);
  agree([a, b]);
  assert.deepEqual(a.get('settings', 'app'), { id: 'app', units: 'metric', mode: 'simple' });
});

test('a record that can’t be read is counted, and doesn’t stop the rest or this device’s copy', async () => {
  const [a, b] = await devices(2);
  a.batch('Bramble');
  a.batch('Cyser');
  await a.sync();
  const id = await a.keys.nameOf('batches/Bramble');
  const other = await a.keys.nameOf('batches/Cyser');
  // As if the server mixed two up.
  const rows = (await a.api.read(0)).records;
  await a.api.write([{ id, base: rows.find((r) => r.id === id)!.seq, data: rows.find((r) => r.id === other)!.data }]);
  b.batch('Bramble', { notes: 'b has it too' });
  const result = await b.sync();
  assert.deepEqual([result.unreadable, result.received, result.sent], [1, 1, 1]);
  await a.sync();
  assert.equal(a.get('batches', 'Bramble')?.notes, 'b has it too');
});

test('records from a newer BrewHive wait for an update', async () => {
  const [a, b] = await devices(2);
  const id = await a.keys.nameOf('batches/New');
  await a.api.write([{ id, base: 0, data: await a.keys.lock(id, { v: SYNC_FORMAT + 1, s: 'batches', r: {} }) }]);
  b.batch('Bramble');
  await assert.rejects(b.sync(), { why: 'update' });
  assert.equal(b.cursor, 0);
});

test('one record that’s too big doesn’t hold up the rest', async () => {
  const [a, b] = await devices(2);
  a.batch('Huge', { notes: 'x'.repeat(MAX_RECORD) });
  a.batch('Bramble');
  assert.deepEqual((await a.sync()).tooBig, ['batches/Huge']);
  await b.sync();
  assert.deepEqual([...b.records.keys()], ['batches/Bramble']);
});

test('a first sync of a big log takes several requests', async () => {
  const [a, b] = await devices(2);
  a.batch('Bramble');
  for (let i = 0; i < 1200; i++) a.entry(`e${i}`, 'Bramble');
  assert.equal((await a.sync()).sent, 1201);
  assert.equal((await b.sync()).received, 1201);
  agree([a, b]);
});

test('what comes in is saved a little at a time, and carries on where it stopped', async () => {
  const [a, b] = await devices(2);
  a.batch('Bramble');
  for (let i = 0; i < 119; i++) a.entry(`e${i}`, 'Bramble');
  await a.sync();
  const save = b.save.bind(b);
  const sizes: number[] = [];
  b.save = async (write) => {
    // BrewHive goes to the background after the second save (see deviceInFront in sync.ts).
    if (sizes.length === 2) throw new SyncError('background');
    sizes.push(write.records.length);
    return save(write);
  };
  await assert.rejects(b.sync(), { why: 'background' });
  assert.deepEqual([sizes, b.records.size], [[25, 25], 50]);
  b.save = save;
  assert.equal((await b.sync()).received, 70);
  agree([a, b]);
});

/** The same numbers every time, so a failure can be run again. */
function dice(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
}

for (let seed = 1; seed <= 25; seed++) {
  test(`three devices on a bad connection end up the same, run ${seed}`, async () => {
    const roll = dice(seed * 7919);
    const net = new Net();
    const all = await devices(3, net);
    const logged = new Set<string>();
    net.lose = () => (['request', 'answer'] as const)[roll(8)] ?? null;
    for (let step = 0; step < 120; step++) {
      const d = all[roll(3)];
      const id = `batch${roll(4)}`;
      const change = () => {
        const what = roll(6);
        if (what === 0) d.batch(id, { notes: `n${step}` });
        else if (what === 1) d.batch(id, { targetFG: 1 + roll(20) / 1000 });
        else if (what === 2) d.batch(id, { ingredients: [...((d.get('batches', id)?.ingredients as object[]) ?? []), { id: `i${step}`, name: `Honey ${step}`, amount: '' }] });
        else if (what === 3 && d.get('batches', id) && roll(3) === 0) d.put('batches', id, { deletedAt: tick() });
        else {
          d.batch(id);
          d.entry(`e${step}`, id);
          logged.add(`e${step}`);
        }
      };
      change();
      if (roll(3) === 0) {
        if (roll(4) === 0) d.meanwhile = change;
        let others = roll(3);
        net.before = async () => {
          if (others-- <= 0 || roll(2)) return;
          const other = all[(all.indexOf(d) + 1 + roll(2)) % 3];
          const again = net.before;
          net.before = async () => {};
          other.batch(id, { notes: `at once ${step}` });
          await other.sync().catch((e) => assert.equal(e.why, 'offline'));
          net.before = again;
        };
        await d.sync().catch((e) => assert.equal(e.why, 'offline'));
        net.before = async () => {};
        d.meanwhile = null;
      }
    }
    net.lose = () => null;
    await settle(all);
    agree(all);
    for (const d of all) for (const id of logged) assert.ok(d.get('events', id), `${id} was lost`);
    for (const d of all) assert.equal((await d.sync()).sent, 0);
  });
}
