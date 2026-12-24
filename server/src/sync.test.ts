import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sha256 } from './links.ts';
import { sqliteSync } from './node.ts';
import { folderFiles } from './photoFiles.ts';
import { KEEP_DAYS, LINK_MINUTES, MAX_CHANGES, MAX_DEVICES, MAX_PHOTO, MAX_RECORD, forgetSync, handleSync, plainCode, type PhotoFiles, type SyncServer } from './sync.ts';
import { newCodes } from './codes.ts';

const BASE = 'https://cloud.example.com/sync';
const token = (c: string) => c.repeat(43);
const name = (c: string) => c.repeat(22);
const WRAPPED = 'w'.repeat(82);
const setUp = (more: Partial<SyncServer> = {}): SyncServer => ({ store: sqliteSync(), ownCode: 'BREW-TEST', ...more });
const ask = async (server: SyncServer | null, method: string, path: string, bearer = '', body?: unknown, visitor = '') => {
  const r = await handleSync(new Request(BASE + path, { method, headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), server, visitor);
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
};
const turnOn = async (server: SyncServer, device = 'a', recovery = 'r', code = 'brew test') => ask(server, 'POST', '/accounts', '', { code, recovery: await sha256(token(recovery)), wrapped: WRAPPED, device: await sha256(token(device)) });
const write = (server: SyncServer, device: string, ...changes: [string, number, string][]) => ask(server, 'POST', '/records', token(device), { changes: changes.map(([id, base, data]) => ({ id: name(id), base, data })) });
const read = async (server: SyncServer, device: string, since = 0) => (await ask(server, 'GET', `/records?since=${since}`, token(device))).body;

test('off unless the server has it on', async () => {
  assert.deepEqual([(await ask(null, 'GET', '/records')).status, (await ask(null, 'GET', '/records')).body], [404, { error: 'off' }]);
});

test('turning it on takes a code, and sending it twice is fine', async () => {
  const server = setUp();
  assert.equal((await turnOn(server, 'a', 'r', 'nope')).status, 403);
  assert.equal((await turnOn(server, 'a', 'r', '')).status, 403);
  assert.deepEqual([(await turnOn(server)).status, (await turnOn(server)).body], [201, { until: '' }]);
  assert.equal((await ask(server, 'GET', '/devices', token('a'))).body.devices.length, 1);
  // Without a code of its own, an empty one doesn't open the server to everyone.
  assert.equal((await turnOn(setUp({ ownCode: undefined }), 'a', 'r', '')).status, 403);
});

test('a Cloud code works for one account, for its days, and then the log can still be read', async () => {
  const codes = await newCodes(1, 30);
  let now = '2026-12-24T10:00:00Z';
  const server = setUp({ store: sqliteSync(':memory:', codes.sql), now: () => new Date(now) });
  assert.match(codes.codes[0], /^BREW-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.ok(!codes.sql.includes(plainCode(codes.codes[0])), 'the database only gets its hash');
  const typed = codes.codes[0].toLowerCase().replaceAll('-', ' ');
  assert.deepEqual((await turnOn(server, 'a', 'r', typed)).body, { until: '2027-01-23' });
  assert.equal((await turnOn(server, 'a', 'r', typed)).status, 201);
  assert.equal((await turnOn(server, 'b', 's', typed)).status, 403);
  assert.equal((await write(server, 'a', ['x', 0, 'one'])).status, 200);
  now = '2027-01-23T23:00:00Z';
  assert.equal((await write(server, 'a', ['y', 0, 'two'])).status, 200);
  now = '2027-01-24T00:00:00Z';
  assert.deepEqual([(await write(server, 'a', ['z', 0, 'three'])).status, (await read(server, 'a')).records.length], [402, 2]);
});

test('records come back in the order they changed, each once', async () => {
  const server = setUp();
  await turnOn(server);
  const first = (await write(server, 'a', ['x', 0, 'x1'], ['y', 0, 'y1'])).body.saved;
  const seq = Object.fromEntries(first.map((s: { id: string; seq: number }) => [s.id, s.seq]));
  await write(server, 'a', ['x', seq[name('x')], 'x2']);
  assert.deepEqual((await read(server, 'a')).records.map((r: { data: string }) => r.data), ['y1', 'x2']);
  assert.deepEqual((await read(server, 'a', seq[name('y')])).records.map((r: { data: string }) => r.data), ['x2']);
  assert.deepEqual(await read(server, 'a', 99), { records: [], more: false });
});

test('a change to something another device changed first is refused, and the rest are saved', async () => {
  const server = setUp();
  await turnOn(server);
  const [{ seq }] = (await write(server, 'a', ['x', 0, 'x1'])).body.saved;
  await write(server, 'a', ['x', seq, 'x2']);
  const { body } = await write(server, 'a', ['x', seq, 'stale'], ['y', 0, 'y1']);
  assert.deepEqual(body.saved.map((s: { id: string }) => s.id), [name('y')]);
  assert.deepEqual(body.refused, [{ id: name('x'), seq: 2 }]);
  assert.equal((await write(server, 'a', ['x', 0, 'new'])).body.saved.length, 0);
  assert.deepEqual((await read(server, 'a')).records.map((r: { data: string }) => r.data), ['x2', 'y1']);
});

test('a long log comes in pages', async () => {
  const server = setUp();
  await turnOn(server);
  const id = (n: number) => String(n).padStart(22, '0');
  for (let at = 0; at < 1100; at += 100) await ask(server, 'POST', '/records', token('a'), { changes: Array.from({ length: 100 }, (_, i) => ({ id: id(at + i), base: 0, data: 'd' })) });
  // Then a few big ones, which fill a page before there are many.
  for (let i = 0; i < 5; i++) await ask(server, 'POST', '/records', token('a'), { changes: [{ id: `big${i}`.padEnd(22, '0'), base: 0, data: 'd'.repeat(MAX_RECORD) }] });
  const seen = new Set<string>();
  const pages: number[] = [];
  for (let since = 0, more = true; more; ) {
    const page = await read(server, 'a', since);
    pages.push(page.records.length);
    for (const r of page.records) seen.add(r.id);
    since = page.records.at(-1).seq;
    more = page.more;
  }
  assert.equal(seen.size, 1105);
  assert.deepEqual(pages, [500, 500, 103, 2]);
});

test('each account only has its own', async () => {
  const server = setUp();
  await turnOn(server, 'a', 'r');
  await turnOn(server, 'b', 's');
  await write(server, 'a', ['x', 0, 'mine']);
  assert.equal((await write(server, 'b', ['x', 0, 'theirs'])).body.saved.length, 1);
  assert.deepEqual((await read(server, 'a')).records.map((r: { data: string }) => r.data), ['mine']);
  const [mine] = (await ask(server, 'GET', '/devices', token('a'))).body.devices;
  await ask(server, 'DELETE', `/devices/${mine.id}`, token('b'));
  assert.equal((await ask(server, 'GET', '/devices', token('a'))).status, 200);
});

test('a link code works once, for ten minutes', async () => {
  let now = Date.parse('2026-12-24T10:00:00Z');
  const server = setUp({ now: () => new Date(now) });
  await turnOn(server);
  const make = async (c: string) => ask(server, 'POST', '/links', token('a'), { code: await sha256(token(c)), wrapped: WRAPPED });
  const join = async (c: string, device: string) => ask(server, 'POST', '/join', token(c), { device: await sha256(token(device)) });
  await make('l');
  assert.equal((await join('m', 'b')).status, 404);
  assert.deepEqual([(await join('l', 'b')).body, (await join('l', 'c')).body], [{ wrapped: WRAPPED }, { error: 'link' }]);
  await make('n');
  now += LINK_MINUTES * 60_000;
  assert.equal((await join('n', 'c')).status, 404);
  // A new one replaces the last.
  await make('o');
  await make('p');
  assert.deepEqual([(await join('o', 'c')).status, (await join('p', 'c')).status], [404, 200]);
});

test('a removed device is out at once, with any code it made', async () => {
  const server = setUp();
  await turnOn(server);
  await ask(server, 'POST', '/recover', token('r'), { device: await sha256(token('b')) });
  await ask(server, 'POST', '/links', token('b'), { code: await sha256(token('l')), wrapped: WRAPPED });
  const { devices } = (await ask(server, 'GET', '/devices', token('a'))).body;
  assert.deepEqual(devices.map((d: { me: boolean }) => d.me), [true, false]);
  assert.equal((await ask(server, 'DELETE', `/devices/${devices[1].id}`, token('a'))).status, 204);
  assert.deepEqual((await ask(server, 'GET', '/records', token('b'))).body, { error: 'removed' });
  assert.equal((await ask(server, 'POST', '/join', token('l'), { device: await sha256(token('c')) })).status, 404);
});

test('a new recovery key stops the old one', async () => {
  const server = setUp();
  await turnOn(server);
  const recover = async (r: string) => (await ask(server, 'POST', '/recover', token(r), { device: await sha256(token('b')) })).status;
  assert.equal((await ask(server, 'PUT', '/recovery', token('a'), { recovery: await sha256(token('s')), wrapped: WRAPPED })).status, 204);
  assert.deepEqual([await recover('r'), await recover('s')], [404, 200]);
});

test('deleting the account deletes everything in it', async () => {
  const server = setUp();
  await turnOn(server);
  await write(server, 'a', ['x', 0, 'mine']);
  assert.equal((await ask(server, 'DELETE', '/account', token('a'))).status, 204);
  assert.equal((await ask(server, 'GET', '/records', token('a'))).status, 401);
  assert.equal((await ask(server, 'POST', '/recover', token('r'), { device: await sha256(token('b')) })).status, 404);
  await turnOn(server);
  assert.deepEqual((await read(server, 'a')).records, []);
});

test('turns away what it can’t take', async () => {
  const server = setUp({ maxBytes: MAX_RECORD + 10 });
  await turnOn(server);
  for (const changes of [undefined, [], [null], [{ id: 'short', base: 0, data: 'd' }], [{ id: name('x'), base: -1, data: 'd' }], [{ id: name('x'), base: 0, data: 'a b' }], Array(MAX_CHANGES + 1).fill({ id: name('x'), base: 0, data: 'd' }), Array(2).fill({ id: name('x'), base: 0, data: 'd' })]) {
    assert.equal((await ask(server, 'POST', '/records', token('a'), { changes })).status, 400);
  }
  assert.equal((await ask(server, 'POST', '/records', token('a'), 'not json')).status, 400);
  assert.equal((await write(server, 'a', ['x', 0, 'd'.repeat(MAX_RECORD + 1)])).status, 413);
  assert.equal((await write(server, 'a', ['x', 0, 'd'.repeat(MAX_RECORD)])).status, 200);
  assert.deepEqual((await write(server, 'a', ['y', 0, 'd'.repeat(20)])).body, { error: 'space' });
  for (const bearer of ['', 'short', token('z')]) assert.equal((await ask(server, 'GET', '/records', bearer)).status, 401);
  assert.equal((await ask(server, 'GET', '/records?since=x', token('a'))).status, 400);
});

test('only so many devices, and only so many tries at once', async () => {
  const server = setUp({ allow: async (visitor) => visitor !== 'sync hasty' });
  await turnOn(server);
  const recover = async (n: number, visitor = '') => (await ask(server, 'POST', '/recover', token('r'), { device: await sha256(`device ${n}`) }, visitor)).status;
  assert.equal(await recover(0, 'hasty'), 429);
  for (let n = 1; n < MAX_DEVICES; n++) assert.equal(await recover(n), 200);
  assert.equal(await recover(MAX_DEVICES), 409);
});

const memoryFiles = () => {
  const kept = new Map<string, Uint8Array>();
  const files: PhotoFiles = {
    async put(path, body, size) {
      const bytes = new Uint8Array(await new Response(body).arrayBuffer());
      if (bytes.length !== size) return false;
      kept.set(path, bytes);
      return true;
    },
    async get(path) {
      const bytes = kept.get(path);
      return bytes ? { body: new Response(bytes as Uint8Array<ArrayBuffer>).body!, size: bytes.length } : null;
    },
    remove: async (paths) => paths.forEach((p) => kept.delete(p)),
  };
  return { kept, files };
};
const withPhotos = (files: PhotoFiles, more: Partial<SyncServer> = {}, bytes = 1000, allBytes = 1500) => setUp({ photos: { files, bytes, allBytes }, ...more });
const photo = (server: SyncServer, method: string, device: string, id: string, size = 0) =>
  handleSync(new Request(`${BASE}/photos/${id.length === 1 ? name(id) : id}`, { method, headers: { Authorization: `Bearer ${token(device)}`, ...(size ? { 'Content-Length': String(size) } : {}) }, ...(size ? { body: new Uint8Array(size).fill(7) } : {}) }), server);
const space = async (server: SyncServer, device: string) => {
  const { photos, photoBytes } = (await ask(server, 'GET', '/space', token(device))).body;
  return [photos, photoBytes];
};

test('photos are kept for the account that sent them, and deleted when it says', async () => {
  const { kept, files } = memoryFiles();
  const server = withPhotos(files);
  await turnOn(server);
  await turnOn(server, 'b', 's');
  assert.equal((await photo(server, 'PUT', 'a', 'x', 300)).status, 204);
  assert.equal((await photo(server, 'PUT', 'a', 'x', 300)).status, 204, 'twice is fine');
  const got = await photo(server, 'GET', 'a', 'x');
  assert.deepEqual([got.status, got.headers.get('cache-control'), (await got.arrayBuffer()).byteLength], [200, 'no-store', 300]);
  assert.deepEqual([(await photo(server, 'GET', 'b', 'x')).status, (await photo(server, 'GET', 'c', 'x')).status], [404, 401]);
  await photo(server, 'DELETE', 'b', 'x');
  assert.deepEqual(await space(server, 'a'), [1, 300]);
  assert.equal((await photo(server, 'DELETE', 'a', 'x')).status, 204);
  assert.deepEqual([kept.size, (await photo(server, 'GET', 'a', 'x')).status, await space(server, 'a')], [1, 404, [0, 0]], 'its file stays a while, to go back to');
  assert.deepEqual([(await photo(server, 'PUT', 'a', '..%2Fx', 5)).status, (await photo(server, 'PUT', 'a', 'y')).status], [400, 400]);
});

test('photos have a limit for each account, and one for everyone', async () => {
  const { files } = memoryFiles();
  const server = withPhotos(files);
  await turnOn(server);
  await turnOn(server, 'b', 's');
  const send = async (device: string, id: string, size: number) => (await photo(server, 'PUT', device, id, size)).status;
  assert.deepEqual([await send('a', 'x', 600), await send('a', 'y', 401), await send('a', 'y', 400)], [204, 507, 204]);
  assert.deepEqual([await send('b', 'x', 501), await send('b', 'x', 500)], [507, 204]);
  await photo(server, 'DELETE', 'a', 'x');
  assert.equal(await send('b', 'y', 500), 204);
  assert.deepEqual([await space(server, 'a'), await space(server, 'b')], [[1, 400], [2, 1000]]);
  assert.equal(await send('a', 'z', MAX_PHOTO + 1), 413);
});

test('a photo that never came whole is not there, and goes a day or two later', async () => {
  const { kept, files } = memoryFiles();
  let now = '2026-12-24T10:00:00Z';
  const server = withPhotos({ ...files, put: async () => { throw new Error('The connection dropped'); } }, { now: () => new Date(now) });
  await turnOn(server);
  assert.equal((await photo(server, 'PUT', 'a', 'x', 300)).status, 503);
  assert.deepEqual([(await photo(server, 'GET', 'a', 'x')).status, await space(server, 'a')], [404, [1, 300]]);
  await forgetSync(server);
  assert.deepEqual(await space(server, 'a'), [1, 300]);
  // Trying again takes no more space.
  server.photos!.files.put = files.put;
  assert.equal((await photo(server, 'PUT', 'a', 'x', 300)).status, 204);
  assert.deepEqual(await space(server, 'a'), [1, 300]);
  server.photos!.files.put = async () => false;
  assert.equal((await photo(server, 'PUT', 'a', 'y', 100)).status, 400);
  now = '2026-12-26T10:00:00Z';
  await forgetSync(server);
  assert.deepEqual([await space(server, 'a'), kept.size], [[1, 300], 1]);
});

test('deleting the account deletes its photos, and only those', async () => {
  const { kept, files } = memoryFiles();
  const server = withPhotos(files);
  await turnOn(server);
  await turnOn(server, 'b', 's');
  for (const [device, id] of ['ax', 'ay', 'bx']) await photo(server, 'PUT', device, id, 100);
  const remove = files.remove;
  files.remove = async () => { throw new Error('Not now'); };
  assert.equal((await ask(server, 'DELETE', '/account', token('a'))).status, 204);
  assert.equal(kept.size, 3);
  files.remove = remove;
  await forgetSync(server);
  assert.deepEqual([kept.size, await space(server, 'b')], [1, [1, 100]]);
});

test('without a place for photos the rest still syncs, and one that ran out can still get them', async () => {
  const { files } = memoryFiles();
  const bare = setUp();
  await turnOn(bare);
  assert.deepEqual([await (await photo(bare, 'PUT', 'a', 'x', 5)).json(), (await write(bare, 'a', ['x', 0, 'one'])).status], [{ error: 'off' }, 200]);
  assert.equal((await ask(bare, 'GET', '/space', token('a'))).body.photoMost, 0);
  const codes = await newCodes(1, 30);
  let now = '2026-12-24T10:00:00Z';
  const server = withPhotos(files, { store: sqliteSync(':memory:', codes.sql), now: () => new Date(now) });
  await turnOn(server, 'a', 'r', codes.codes[0]);
  await photo(server, 'PUT', 'a', 'x', 100);
  now = '2027-03-01T00:00:00Z';
  assert.deepEqual([(await photo(server, 'PUT', 'a', 'y', 100)).status, (await photo(server, 'GET', 'a', 'x')).status], [402, 200]);
});

test('a deleted photo can come back for a while, unless its space is needed', async () => {
  const { kept, files } = memoryFiles();
  let now = '2026-12-01T10:00:00Z';
  const server = withPhotos(files, { now: () => new Date(now) });
  await turnOn(server);
  await turnOn(server, 'b', 's');
  const status = async (method: string, id: string, size = 0) => (await photo(server, method, 'a', id, size)).status;
  const deleted = async (device = 'a') => (await ask(server, 'GET', '/earlier', token(device))).body.photos;
  for (const id of 'xyz') await status('PUT', id, 300);
  await status('DELETE', 'x');
  assert.deepEqual([await deleted(), await deleted('b'), await space(server, 'a')], [[name('x')], [], [2, 600]]);
  assert.equal((await photo(server, 'POST', 'b', 'x')).status, 404);
  assert.deepEqual([await status('POST', 'x'), await status('GET', 'x'), await deleted()], [204, 200, []]);
  assert.equal(await status('POST', 'x'), 204, 'twice is fine');
  assert.equal(await status('POST', 'w'), 404);
  // Room is made from the oldest, and only as much as it takes
  await status('DELETE', 'y');
  now = '2026-12-02T10:00:00Z';
  await status('DELETE', 'x');
  assert.equal(await status('PUT', 'v', 300), 204);
  assert.deepEqual([await deleted(), kept.size, await status('POST', 'y'), await space(server, 'a')], [[name('x')], 3, 404, [2, 600]]);
  assert.deepEqual([await status('PUT', 'u', 700), await deleted()], [507, [name('x')]], 'none go when it wouldn’t help');
  // Then they go by themselves
  await status('DELETE', 'v');
  now = new Date(Date.parse('2026-12-02T10:00:00Z') + KEEP_DAYS * 86_400_000).toISOString();
  await forgetSync(server);
  assert.equal((await deleted()).length, 2);
  now = new Date(Date.parse(now) + 86_400_000).toISOString();
  await forgetSync(server);
  assert.deepEqual([await deleted(), kept.size], [[], 1]);
});

const earlier = async (server: SyncServer, device: string, after = '') => {
  const { changes, more, cut } = (await ask(server, 'GET', `/earlier${after}`, token(device))).body as { changes: { id: string; at: number; data: string }[]; more: boolean; cut: number };
  return { copies: changes.map((c) => `${new Date(c.at).toISOString().slice(5, 16)} ${c.id[0]} ${c.data}`), changes, more, cut };
};

test('what a record was is kept once for each quarter hour, and for its account', async () => {
  let now = '2026-12-01T10:05:00Z';
  const server = setUp({ now: () => new Date(now) });
  await turnOn(server);
  await turnOn(server, 'b', 's');
  await write(server, 'a', ['x', 0, 'x1'], ['y', 0, 'y1']);
  assert.deepEqual((await earlier(server, 'a')).copies, [], 'a new record was nothing before');
  await write(server, 'a', ['x', 1, 'x2']);
  await write(server, 'a', ['x', 3, 'x3']);
  now = '2026-12-01T10:15:00Z';
  await write(server, 'a', ['x', 4, 'x4']);
  // Refused, as another device changed it first
  await write(server, 'a', ['y', 1, 'nope']);
  assert.deepEqual((await earlier(server, 'a')).copies, ['12-01T10:00 x x1', '12-01T10:15 x x3']);
  assert.deepEqual([(await earlier(server, 'b')).copies, (await ask(server, 'GET', '/earlier')).status, (await ask(server, 'GET', '/earlier?at=x', token('a'))).status], [[], 401, 400]);
  now = new Date(Date.parse('2026-12-01T10:15:00Z') + KEEP_DAYS * 86_400_000).toISOString();
  await forgetSync(server);
  assert.deepEqual((await earlier(server, 'a')).copies, ['12-01T10:15 x x3']);
  await ask(server, 'DELETE', '/account', token('a'));
  await turnOn(server);
  assert.deepEqual((await earlier(server, 'a')).copies, []);
});

test('earlier copies come in pages, and the oldest go when there are too many', async () => {
  let now = Date.parse('2026-12-01T10:00:00Z');
  const server = setUp({ now: () => new Date(now), maxEarlier: 2_600_000 });
  await turnOn(server);
  const big = (c: string) => c.repeat(510_000);
  await write(server, 'a', ['x', 0, big('a')], ['y', 0, big('b')]);
  let base = 0;
  for (let i = 0; i < 2; i++) {
    now += 15 * 60_000;
    const saved = (await write(server, 'a', ['x', base + 1, big('c')], ['y', base + 2, big('d')])).body.saved as unknown[];
    assert.equal(saved.length, 2);
    base += 2;
  }
  const all = await earlier(server, 'a');
  assert.deepEqual([all.changes.length, all.more, all.cut], [3, true, 0]);
  const last = all.changes.at(-1)!;
  const rest = await earlier(server, 'a', `?at=${last.at}&id=${last.id}`);
  assert.deepEqual([rest.changes.length, rest.more], [1, false]);
  now += 15 * 60_000;
  await write(server, 'a', ['x', base + 1, big('e')], ['y', base + 2, big('f')]);
  const cut = await earlier(server, 'a');
  assert.deepEqual([cut.changes[0].at - cut.cut, cut.cut], [15 * 60_000, Date.parse('2026-12-01T10:15:00Z')], 'a whole quarter hour goes, and it says so');
});

test('your own server keeps them in a folder', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'brewhive-photos-'));
  try {
    const files = folderFiles(folder);
    const body = (n: number) => new Response(new Uint8Array(n).fill(9)).body!;
    assert.equal(await files.put('account/one', body(70_000), 70_000), true);
    assert.equal(await files.put('account/two', body(5), 6), false);
    const got = (await files.get('account/one'))!;
    assert.deepEqual([got.size, (await new Response(got.body).arrayBuffer()).byteLength], [70_000, 70_000]);
    assert.deepEqual([await files.get('account/two'), await readdir(join(folder, 'account'))], [null, ['one']]);
    await files.remove(['account/one', 'account/two']);
    assert.equal(await files.get('account/one'), null);
  } finally {
    await rm(folder, { recursive: true });
  }
});
