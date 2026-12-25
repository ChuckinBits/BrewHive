// Photos between devices, with the real server between them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sqliteSync } from '../../server/src/node.ts';
import { handleSync, type PhotoFiles, type SyncServer } from '../../server/src/sync.ts';
import { fromBase64Url } from './shortLink.ts';
import { join, makeLinkCode, newAccount, turnOn, type SyncAccount } from './syncAccount.ts';
import { SyncError, syncApi, type DeviceApi } from './syncApi.ts';
import { syncNow, type SyncDeviceStore, type SyncWrite } from './syncEngine.ts';
import { recordKeys, type RecordKeys } from './syncKeys.ts';
import { memoryDevice } from './syncMemory.ts';
import type { SyncRecord } from './syncMerge.ts';
import { isPhotoWaiting, newMarks, photoWork, syncPhotos } from './syncPhotos.ts';
import { keyOf, placeOf, staysHere } from './syncScope.ts';

let clock = Date.parse('2026-12-24T10:00:00Z');
const tick = () => new Date((clock += 1000)).toISOString();
const text = (bytes: ArrayBuffer | null | undefined) => (bytes ? new TextDecoder().decode(bytes) : null);

class Net {
  kept = new Map<string, Uint8Array<ArrayBuffer>>();
  files: PhotoFiles = {
    put: async (path, body, size) => {
      this.kept.set(path, new Uint8Array(await new Response(body).arrayBuffer()));
      return this.kept.get(path)!.length === size;
    },
    get: async (path) => (this.kept.has(path) ? { body: new Response(this.kept.get(path)).body!, size: this.kept.get(path)!.length } : null),
    remove: async (paths) => paths.forEach((p) => this.kept.delete(p)),
  };
  server: SyncServer = { store: sqliteSync(), ownCode: 'BREW', photos: { files: this.files, bytes: 10_000, allBytes: 10_000 } };
  asked: string[] = [];
  /** True loses the request. */
  lose: (asked: string) => boolean = () => false;
  api = syncApi('https://cloud.example.com', async (url, options) => {
    const asked = `${options.method} ${new URL(url).pathname.replace(/^\/sync/, '').replace(/(photos)\/.*/, '$1')}`;
    this.asked.push(asked);
    if (this.lose(asked)) throw new Error('offline');
    const { body } = options;
    return handleSync(new Request(url, { ...options, signal: null, headers: { ...options.headers, ...(body instanceof ArrayBuffer ? { 'Content-Length': String(body.byteLength) } : {}) } }), this.server);
  });
}

class Device {
  memory = memoryDevice();
  jpegs = new Map<string, ArrayBuffer>();
  marks = newMarks();
  samples: Record<string, string[]> = {};
  api: DeviceApi;
  keys: RecordKeys;
  account: SyncAccount;
  constructor(api: DeviceApi, keys: RecordKeys, account: SyncAccount) {
    this.api = api;
    this.keys = keys;
    this.account = account;
  }
  static from = async (net: Net, account: SyncAccount) => new Device(net.api.as(account.token), await recordKeys(fromBase64Url(account.dataKey)), account);

  store: SyncDeviceStore = {
    read: async () => {
      const all = await this.memory.read();
      return { ...all, staysHere: staysHere(all.records, this.samples), notYet: isPhotoWaiting(all, this.marks) };
    },
    save: async (write: SyncWrite) => {
      for (const { key, now } of write.records) if (placeOf(key).store === 'photos' && now.deletedAt) this.jpegs.delete(now.id);
      return this.memory.save(write);
    },
  };
  records = async () => void (await syncNow(this.store, this.api, this.keys));
  look = async () => photoWork(await this.store.read(), new Set(this.jpegs.keys()), this.marks);
  photos = () =>
    syncPhotos({
      ...this,
      photos: {
        here: async () => new Set(this.jpegs.keys()),
        read: async (id) => this.jpegs.get(id) ?? null,
        save: async (id, jpeg) => {
          if (this.photo(id)?.deletedAt !== null) return false;
          this.jpegs.set(id, jpeg);
          return true;
        },
      },
    });
  async sync() {
    await this.records();
    return this.photos();
  }
  photo = (id: string) => this.memory.records.get(keyOf('photos', id));
  add(id: string, jpeg = `jpeg ${id}`, more: object = {}) {
    const at = tick();
    const full = new TextEncoder().encode(jpeg).buffer;
    this.jpegs.set(id, full);
    this.memory.records.set(keyOf('photos', id), { id, batchId: 'b', eventId: null, cellarId: null, recipeId: null, width: 4, height: 3, bytes: full.byteLength, quality: 'standard', caption: '', takenAt: at.slice(0, 16), frame: null, createdAt: at, updatedAt: at, deletedAt: null, ...more } as SyncRecord);
  }
  edit(id: string, change: object) {
    this.memory.records.set(keyOf('photos', id), { ...this.photo(id)!, updatedAt: tick(), ...change });
  }
  remove(id: string) {
    this.jpegs.delete(id);
    this.edit(id, { deletedAt: tick(), bytes: 0 });
  }
}

async function two() {
  const net = new Net();
  const { account } = await turnOn(net.api, 'BREW', await newAccount());
  const phone = await Device.from(net, account);
  const { code } = await makeLinkCode(phone.api, account);
  return { net, phone, pc: await Device.from(net, await join(net.api, code)) };
}
const batch = (id: string, more: object = {}) => ({ id, name: 'Cyser', beverageType: 'mead', status: 'primary', startDate: '2026-12-01', volumeL: 4, volumeUnit: 'gal', ingredients: [], createdAt: tick(), updatedAt: tick(), deletedAt: null, ...more }) as unknown as SyncRecord;

test('a photo gets to the other device, and the server can’t read it', async () => {
  const { net, phone, pc } = await two();
  phone.add('one', 'the first jpeg', { caption: 'Pitch day' });
  assert.deepEqual(await phone.sync(), { sent: 1, got: 0 });
  assert.deepEqual(net.asked.filter((a) => /photos|POST \/records/.test(a)), ['PUT /photos', 'POST /records'], 'the photo goes before its record');
  assert.ok([...net.kept].every(([path, bytes]) => !path.includes('one') && !text(bytes.buffer)!.includes('jpeg')));
  assert.deepEqual(await pc.sync(), { sent: 0, got: 1 });
  assert.deepEqual([text(pc.jpegs.get('one')), pc.photo('one')!.caption, pc.photo('one')!.bytes], ['the first jpeg', 'Pitch day', 14]);
  // Then there's nothing left to ask for.
  net.asked = [];
  await phone.sync();
  await pc.sync();
  assert.deepEqual(net.asked, ['GET /records', 'GET /records']);
});

test('a caption goes without the photo, and a deleted photo goes everywhere', async () => {
  const { net, phone, pc } = await two();
  phone.add('one');
  await phone.sync();
  await pc.sync();
  net.asked = [];
  pc.edit('one', { caption: 'Racked' });
  await pc.sync();
  await phone.sync();
  assert.ok(phone.photo('one')!.caption === 'Racked' && !net.asked.some((a) => /photos/.test(a)));
  phone.remove('one');
  await phone.sync();
  assert.equal((await phone.api.space()).photos, 0);
  await pc.sync();
  assert.ok(pc.photo('one')!.deletedAt && !pc.jpegs.has('one'));
});

test('a photo deleted on one device stays deleted when its caption changed on the other', async () => {
  const { phone, pc } = await two();
  phone.add('one');
  await phone.sync();
  await pc.sync();
  phone.remove('one');
  pc.edit('one', { caption: 'Later' });
  await phone.sync();
  await pc.sync();
  await phone.sync();
  assert.ok(phone.photo('one')!.deletedAt && pc.photo('one')!.deletedAt && !pc.jpegs.size && (await phone.api.space()).photos === 0);
});

test('a photo added to a batch that was deleted elsewhere brings the batch back', async () => {
  const { phone, pc } = await two();
  phone.memory.records.set('batches/b', batch('b'));
  await phone.sync();
  await pc.sync();
  phone.memory.records.set('batches/b', { ...phone.memory.records.get('batches/b')!, deletedAt: tick(), updatedAt: tick() });
  pc.add('one');
  await phone.sync();
  await pc.sync();
  await phone.sync();
  assert.deepEqual([phone.memory.records.get('batches/b')!.deletedAt, text(phone.jpegs.get('one'))], [null, 'jpeg one']);
});

test('one brought back from a backup is sent again', async () => {
  const { phone, pc } = await two();
  phone.add('one');
  await phone.sync();
  await pc.sync();
  phone.remove('one');
  await phone.sync();
  await pc.sync();
  phone.add('one');
  assert.deepEqual(await phone.sync(), { sent: 1, got: 0 });
  await pc.sync();
  assert.deepEqual([pc.photo('one')!.deletedAt, text(pc.jpegs.get('one'))], [null, 'jpeg one']);
});

test('it carries on after losing the connection anywhere, and says how far it is', async () => {
  const { net, phone, pc } = await two();
  for (let i = 0; i < 25; i++) phone.add(`p${i}`);
  for (const d of [phone, pc]) {
    let n = 0;
    net.lose = () => ++n % 7 === 0;
    for (let tries = 0; tries < 60; tries++) {
      try {
        await d.sync();
        break;
      } catch (e) {
        assert.ok(e instanceof SyncError && e.why === 'offline');
        // As after a reload.
        if (tries % 2) d.marks = newMarks();
      }
    }
  }
  net.lose = () => false;
  assert.deepEqual([pc.jpegs.size, net.kept.size], [25, 25]);
  for (const [id, jpeg] of phone.jpegs) assert.equal(text(pc.jpegs.get(id)), text(jpeg));

  const { phone: other } = await two();
  for (let i = 0; i < 12; i++) other.add(`p${i}`);
  await other.records();
  const said: string[] = [];
  let records = 0;
  await syncPhotos({ ...other, photos: { here: async () => new Set(), read: async (id) => other.jpegs.get(id) ?? null, save: async () => true }, records: async () => { records++; await other.records(); }, progress: (done, total) => said.push(`${done}/${total}`) });
  assert.deepEqual([said[0], said.at(-1), records], ['0/12', '11/12', 2]);
});

test('when there’s no space, or no place for photos, they wait here and the rest syncs', async () => {
  const { net, phone, pc } = await two();
  net.server.photos!.bytes = 60;
  phone.add('one', 'x'.repeat(20));
  phone.add('two', 'x'.repeat(20));
  phone.memory.records.set('batches/b', batch('b'));
  await phone.sync();
  assert.deepEqual([phone.marks.stopped, (await phone.look()).held, (await phone.look()).send], ['space', ['one'], []]);
  await pc.sync();
  assert.deepEqual([...pc.memory.records.keys()].sort(), ['batches/b', 'photos/two'], 'the other device doesn’t hear of a photo it can’t get');
  // Deleting one makes space for the other.
  phone.remove('two');
  await phone.sync();
  await pc.sync();
  assert.equal(text(pc.jpegs.get('one')), 'x'.repeat(20));

  net.server.photos = undefined;
  phone.add('three');
  await phone.sync();
  assert.equal(phone.marks.stopped, 'off');
  phone.remove('one');
  await phone.sync();
  await pc.sync();
  assert.ok(pc.photo('one')!.deletedAt, 'one can still be deleted');
});

test('one that isn’t on the server after all is left, and sample photos stay here', async () => {
  const { net, phone, pc } = await two();
  phone.samples = { batches: ['sample'], recipes: ['r'] };
  phone.add('one');
  phone.add('s1', 'sample', { batchId: 'sample' });
  phone.add('s2', 'cover', { batchId: null, recipeId: 'r' });
  phone.add('empty', '');
  assert.equal((await phone.sync()).sent, 1);
  net.kept.clear();
  assert.deepEqual(await pc.sync(), { sent: 0, got: 0 });
  net.asked = [];
  await pc.sync();
  assert.deepEqual([pc.photo('one')!.bytes, net.asked], [8, ['GET /records']]);
});

test('past a day’s downloads, photos wait, the rest syncs, and they come later', async () => {
  const { net, phone, pc } = await two();
  net.server.limits = { devices: 6, links: 10, photo: 10_000, downloads: 1 };
  for (const id of ['one', 'two', 'three']) phone.add(id);
  await phone.sync();
  // The one that goes past it still comes.
  assert.deepEqual(await pc.sync(), { sent: 0, got: 1 });
  assert.ok(pc.marks.later && pc.jpegs.size === 1 && pc.photo('three'));
  net.asked = [];
  phone.memory.records.set('batches/b2', batch('b2'));
  await phone.sync();
  pc.add('mine');
  assert.deepEqual(await pc.sync(), { sent: 1, got: 0 });
  assert.ok(pc.memory.records.has('batches/b2') && !net.asked.includes('GET /photos'));
  net.server.limits.downloads = 1_000_000;
  pc.marks.later = false;
  assert.equal((await pc.sync()).got, 2);
});
