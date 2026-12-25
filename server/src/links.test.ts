import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_BYTES, handle, sha256, type LinkServer } from './links.ts';
import { decodeShared, encodeShared, type SharedRecipe } from '../../src/lib/recipeShare.ts';
import { sqliteStore } from './node.ts';
import { sqlStore } from './store.ts';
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

const PUBLIC = 'k7Qm2xV9';
const recipe = (more: Partial<SharedRecipe> = {}): SharedRecipe => ({
  brewhive: 'recipe',
  format: 1,
  id: 'share-1',
  version: 2,
  name: 'Bramble Melomel',
  type: 'mead',
  style: 'Melomel',
  batchSizeL: 3.7854,
  volumeUnit: 'gal',
  targetOG: 1.115,
  targetFG: 1.01,
  ingredients: [{ name: 'Clover honey', quantity: '3', unit: 'lb' }, { name: 'Blackberries', quantity: '2', unit: 'lb', stage: 'secondary' }],
  steps: ['Mix the must.', 'Pitch the yeast.'],
  ...more,
});
const publish = async (server: LinkServer, shared: object = recipe(), id = PUBLIC) =>
  handle(new Request(`${BASE}/public`, { method: 'POST', body: JSON.stringify({ id, recipe: await encodeShared(shared as SharedRecipe), deleteHash: await sha256('my-code') }) }), server);
const view = (server: LinkServer, path = PUBLIC, init: RequestInit = {}) => handle(new Request(`${BASE}/r/${path}`, init), server);
const report = (server: LinkServer, body: Record<string, string>, visitor = '') => handle(new Request(`${BASE}/r/${PUBLIC}/report`, { method: 'POST', body: new URLSearchParams(body) }), server, visitor);

test('a public link opens as a page with the recipe, what chats need for a preview, and a button to add it', async () => {
  const server = setUp();
  assert.equal((await publish(server)).status, 201);
  const got = await view(server);
  const html = await got.text();
  assert.equal(got.status, 200);
  assert.match(html, /<meta property="og:title" content="Bramble Melomel">/);
  assert.match(html, /<meta property="og:description" content="13\.8% ABV · Mead · Melomel · 1 gal">/);
  assert.match(html, /<h3>Primary<\/h3><ul><li>3 lb Clover honey<\/li><\/ul><h3>Secondary<\/h3><ul><li>2 lb Blackberries<\/li>/);
  assert.match(html, /<ol><li>Mix the must\.<\/li>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/links\.example\.com\/book\/traditional\/f0a83a\.png">/);
  const code = /href="https:\/\/brewhive\.app\/app\/#\/r\/([\w-]+)\?public=\w{8}"/.exec(html)![1];
  assert.deepEqual(await decodeShared(code), await decodeShared(await encodeShared(recipe())));
  assert.deepEqual([got.headers.get('x-robots-tag'), got.headers.get('cache-control')], ['noindex', 'no-store']);
  assert.match(got.headers.get('content-security-policy')!, /default-src 'none'/);
  const head = await view(server, PUBLIC, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await view(server, `${PUBLIC}/`)).status, 200);
  // The app reads the same link when it's pasted into Import.
  assert.equal((await (await get(server, PUBLIC)).json()).data, code);
  // A copy of the app hosted elsewhere opens its own.
  assert.match(await (await view({ ...server, addStart: 'https://brew.example.com/#/r/' })).text(), /href="https:\/\/brew\.example\.com\/#\/r\/1/);
});

test('the page and its preview show the recipe’s icons and color', async () => {
  const server = setUp();
  await publish(server, recipe({ icon: 'blackberry', extraIcons: ['apple~red'], color: '#4A2A5E' }));
  const html = await (await view(server)).text();
  assert.match(html, /<rect x="14" y="18" width="60" height="106" rx="4" fill="#4A2A5E"/);
  assert.equal(html.match(/viewBox="0 0 48 48"/g)?.length, 2);
  const address = /property="og:image" content="([^"]+)"/.exec(html)![1];
  assert.equal(address, `${BASE}/book/blackberry/4a2a5e.png`);
  const ask = (url: string, method = 'GET') => handle(new Request(url, { method }), server);
  const got = await ask(address);
  assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('cache-control')], [200, 'image/png', 'public, max-age=604800']);
  assert.equal(Buffer.from(await got.arrayBuffer()).toString('latin1', 1, 4), 'PNG');
  assert.equal((await ask(address, 'HEAD')).status, 200);
  assert.equal((await ask(address, 'POST')).status, 405);
  for (const path of ['/book/nope/4a2a5e.png', '/book/apple/red.png', '/book/apple', '/book/']) assert.equal((await ask(BASE + path)).status, 404, path);
});

test('nothing in a recipe becomes part of the page', async () => {
  const server = setUp();
  const bad = '"><script>alert(1)</script>';
  await publish(server, recipe({ name: `N${bad}`, style: bad, by: bad, notes: `Notes ${bad} https://example.com`, steps: [bad], ingredients: [{ name: bad }], basedOn: { name: bad, version: 1, by: bad }, color: bad }));
  for (const path of [PUBLIC, `${PUBLIC}/report`]) {
    const html = await (await view(server, path)).text();
    assert.ok(!/<script/i.test(html), path);
    assert.ok(!/href="https:\/\/example\.com/.test(html));
  }
});

test('only a recipe can be made public, and only recipe fields are kept', async () => {
  const server = setUp();
  assert.equal((await publish(server, { hello: 'there' })).status, 400);
  assert.equal((await publish(server, recipe(), 'has0zero')).status, 400);
  assert.equal((await publish(server, recipe(), ID)).status, 400);
  assert.equal((await post(server, await link(PUBLIC))).status, 400);
  assert.equal((await publish(server, { ...recipe(), extra: 'a file, say' })).status, 201);
  assert.ok(!('extra' in (await decodeShared((await (await get(server, PUBLIC)).json()).data))));
  // Sent again because the answer was lost, it's still the same link; another recipe can't have it.
  assert.equal((await publish(server)).status, 200);
  assert.equal((await publish(server, recipe({ name: 'Other' }))).status, 409);
});

test('a deleted public link, an encrypted one and a wrong one have no page', async () => {
  const server = setUp();
  await publish(server);
  await post(server, await link());
  assert.equal((await del(server, 'a-guess', PUBLIC)).status, 403);
  assert.equal((await del(server, 'my-code', PUBLIC)).status, 204);
  for (const path of [PUBLIC, `${PUBLIC}/report`, ID, 'zzzzzzzz', '']) {
    const got = await view(server, path);
    assert.equal(got.status, 404, path);
    assert.match(await got.text(), /This link doesn’t open a recipe/);
  }
  assert.equal((await publish(server)).status, 409);
});

test('a report is kept and told about, without what was written in it', async (t) => {
  const store = sqliteStore();
  const kept: unknown[] = [];
  const told: string[] = [];
  const server = setUp({
    store: { ...store, report: async (r, day, most) => (await store.report(r, day, most)) && !!kept.push(r) },
    tell: async (m) => void told.push(m),
    reportsADay: 2,
    allow: async (visitor) => visitor !== 'report busy',
  });
  await publish(server);
  assert.match(await (await view(server, `${PUBLIC}/report`)).text(), /Bramble Melomel/);
  assert.equal((await report(server, { reason: 'nonsense' })).status, 400);
  assert.equal((await report(server, { reason: 'spam' }, 'busy')).status, 429);
  assert.equal((await report(server, { reason: 'rights', note: 'It’s mine: me@example.com' })).status, 200);
  assert.deepEqual(kept, [{ link: PUBLIC, reason: 'rights', note: 'It’s mine: me@example.com' }]);
  assert.deepEqual(told, [`A public recipe link was reported (rights): ${BASE}/r/${PUBLIC}`]);
  t.mock.method(console, 'error', () => {});
  server.tell = async () => Promise.reject(new Error('down'));
  assert.equal((await report(server, { reason: 'spam' })).status, 200);
  assert.equal((await report(server, { reason: 'spam' })).status, 503);
  // Reports don't use up the day's links.
  assert.equal((await publish(server, recipe(), 'abcdefgh')).status, 201);
});

test('a database from before reports gets its table when it’s first needed', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE links (id TEXT PRIMARY KEY, data TEXT NOT NULL, delete_hash TEXT NOT NULL, day TEXT NOT NULL)');
  db.exec('CREATE TABLE days (day TEXT PRIMARY KEY, made INTEGER NOT NULL) WITHOUT ROWID');
  const server = setUp({ store: sqlStore(async (s, ...v) => db.prepare(s).all(...v) as Record<string, unknown>[]) });
  await publish(server);
  assert.equal((await report(server, { reason: 'other' })).status, 200);
  assert.equal(db.prepare('SELECT * FROM reports').all().length, 1);
});
