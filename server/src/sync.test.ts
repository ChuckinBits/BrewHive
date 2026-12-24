import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from './links.ts';
import { sqliteSync } from './node.ts';
import { LINK_MINUTES, MAX_CHANGES, MAX_DEVICES, MAX_RECORD, handleSync, plainCode, type SyncServer } from './sync.ts';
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
