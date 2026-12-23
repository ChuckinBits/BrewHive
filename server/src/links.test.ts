import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_BYTES, handle, sha256, type LinkServer } from './links.ts';
import { sqliteStore } from './node.ts';
import { visitorOf } from './worker.ts';

const ID = 'k7Qm2xV9tRz4LwB8sNcE1g';
const BASE = 'https://links.example.com';
const setUp = (more: Partial<LinkServer> = {}): LinkServer => ({ store: sqliteStore(), ...more });
const post = async (server: LinkServer, body: unknown, visitor = '') => handle(new Request(`${BASE}/links`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), server, visitor);
const get = (server: LinkServer, id = ID) => handle(new Request(`${BASE}/links/${id}`), server);
const del = (server: LinkServer, code: string, id = ID) => handle(new Request(`${BASE}/links/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${code}` } }), server);
const link = async (id = ID, data = 'bG9ja2Vk') => ({ id, data, deleteHash: await sha256('my-code') });

test('keeps a link and gives it back, to any site, with no copies kept on the way', async () => {
  const server = setUp();
  assert.equal((await post(server, await link())).status, 201);
  const got = await get(server);
  assert.deepEqual([got.status, await got.json()], [200, { data: 'bG9ja2Vk' }]);
  assert.equal(got.headers.get('access-control-allow-origin'), '*');
  assert.equal(got.headers.get('cache-control'), 'no-store');
});

test('only the delete code deletes it, and then nobody can put something else there', async () => {
  const server = setUp();
  await post(server, await link());
  assert.equal((await del(server, 'a-guess')).status, 403);
  assert.equal((await del(server, '')).status, 403);
  assert.equal((await get(server)).status, 200);
  assert.equal((await del(server, 'my-code')).status, 204);
  assert.equal((await get(server)).status, 404);
  assert.equal((await del(server, 'my-code')).status, 404);
  assert.equal((await post(server, await link(ID, 'b3RoZXI'))).status, 409);
  assert.equal((await get(server)).status, 404);
});

test('the same link sent twice is fine; a different one can’t take its place', async () => {
  const server = setUp();
  await post(server, await link());
  assert.equal((await post(server, await link())).status, 200);
  assert.equal((await post(server, await link(ID, 'b3RoZXI'))).status, 409);
  assert.deepEqual(await (await get(server)).json(), { data: 'bG9ja2Vk' });
});

test('turns away what isn’t a link, or is too big', async () => {
  const server = setUp();
  for (const body of ['not json', 'null', '[]', {}, { ...(await link()), id: 'short' }, { ...(await link()), data: 'has spaces' }, { ...(await link()), data: '' }, { ...(await link()), deleteHash: 'x' }]) {
    assert.equal((await post(server, body)).status, 400, JSON.stringify(body));
  }
  const at = Math.ceil((MAX_BYTES * 4) / 3);
  assert.equal((await post(server, await link(ID, 'a'.repeat(at)))).status, 201);
  assert.equal((await post(server, await link('A'.repeat(22), 'a'.repeat(at + 1)))).status, 413);
  assert.equal((await post(server, 'x'.repeat(at * 3))).status, 413);
});

test('makes only so many a day, and starts again the next', async () => {
  let day = '2026-12-23T10:00:00Z';
  const server = setUp({ linksADay: 2, now: () => new Date(day) });
  const id = (c: string) => c.repeat(22);
  assert.equal((await post(server, await link(id('a')))).status, 201);
  assert.equal((await post(server, await link(id('b')))).status, 201);
  const full = await post(server, await link(id('c')));
  assert.deepEqual([full.status, await full.json()], [503, { error: 'full' }]);
  assert.equal((await get(server, id('a'))).status, 200);
  day = '2026-12-24T00:00:00Z';
  assert.equal((await post(server, await link(id('c')))).status, 201);
});

test('slows down a visitor who makes too many', async () => {
  const server = setUp({ allow: async (visitor) => visitor !== 'busy' });
  assert.equal((await post(server, await link(), 'busy')).status, 429);
  assert.equal((await post(server, await link(), 'other')).status, 201);
});

test('answers a browser asking first, other addresses, and a database that’s down', async (t) => {
  const server = setUp();
  const first = await handle(new Request(`${BASE}/links/${ID}`, { method: 'OPTIONS' }), server);
  assert.equal(first.status, 204);
  assert.match(first.headers.get('access-control-allow-methods') ?? '', /DELETE/);
  assert.match(first.headers.get('access-control-allow-headers') ?? '', /Authorization/);
  assert.equal((await handle(new Request(`${BASE}/`), server)).status, 200);
  assert.equal((await handle(new Request(`${BASE}/links`), server)).status, 405);
  assert.equal((await handle(new Request(`${BASE}/links/${ID}`, { method: 'PUT' }), server)).status, 405);
  assert.equal((await handle(new Request(`${BASE}/elsewhere`), server)).status, 404);
  t.mock.method(console, 'error', () => {});
  const broken = setUp({ store: { ...sqliteStore(), get: async () => Promise.reject(new Error('D1 is over its limit')) } });
  const answer = await get(broken);
  assert.deepEqual([answer.status, await answer.json()], [503, { error: 'busy' }]);
});

test('counts one home on IPv6 as one visitor', () => {
  assert.equal(visitorOf('203.0.113.7'), '203.0.113.7');
  assert.equal(visitorOf('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2');
  assert.equal(visitorOf('2001:db8:1:2::1'), '2001:db8:1:2');
  assert.equal(visitorOf('2001:db8::1'), '2001:db8:0:0');
});
