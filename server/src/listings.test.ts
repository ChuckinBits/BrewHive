import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeShared, type SharedRecipe } from '../../src/lib/recipeShare.ts';
import { forget, handle, sha256, type LinkServer } from './links.ts';
import { sqliteStore } from './node.ts';
import type { LinkStore } from './store.ts';

const BASE = 'https://links.example.com';
const A = 'k7Qm2xV9';
const B = 'p4Hn8sWt';
const setUp = (more: Partial<LinkServer> = {}) => {
  const told: { message: string; look?: string }[] = [];
  const server: LinkServer = { store: sqliteStore(), secret: 'only-the-server-knows', tell: async (message, look) => void told.push({ message, look }), ...more };
  return { server, told };
};
const recipe = (more: Partial<SharedRecipe> = {}): SharedRecipe => ({
  ...{ brewhive: 'recipe', format: 1, id: 'share-1', version: 1, name: 'Lemon Pyment', type: 'mead', style: 'Pyment', by: 'Ash', targetOG: 1.092, targetFG: 1.001, icon: 'lemon', color: '#ecd35a' },
  ingredients: [{ name: 'Clover honey', quantity: '3', unit: 'lb' }, { name: 'White grapes', quantity: '4', unit: 'lb' }],
  steps: ['Mix the must.'],
  ...more,
});
const ask = (server: LinkServer, path: string, init: RequestInit = {}, visitor = '') => handle(new Request(BASE + path, init), server, visitor);
const publish = async (server: LinkServer, id = A, more: Partial<SharedRecipe> = {}) =>
  assert.equal((await ask(server, '/public', { method: 'POST', body: JSON.stringify({ id, recipe: await encodeShared(recipe(more)), deleteHash: await sha256('my-code') }) })).status, 201);
const listing = async (server: LinkServer, method: string, id = A, code = 'my-code') => {
  const got = await ask(server, `/list/${id}`, { method, headers: { Authorization: `Bearer ${code}` } });
  return [got.status, await got.json()];
};
const names = async (server: LinkServer, query = '') => ((await (await ask(server, `/recipes.json${query}`)).json()) as { recipes: { name: string }[] }).recipes.map((r) => r.name);
const report = async (server: LinkServer, visitor: string, body: Record<string, string> = { reason: 'spam' }, id = A) => (await ask(server, `/r/${id}/report`, { method: 'POST', body: new URLSearchParams(body) }, visitor)).text();
const post = (server: LinkServer, address: string, body: Record<string, string>) => handle(new Request(address, { method: 'POST', body: new URLSearchParams(body) }), server);

test('a public link is listed only when its owner asks, and comes off again', async () => {
  const { server } = setUp();
  await publish(server);
  assert.deepEqual(await names(server), []);
  assert.deepEqual(await listing(server, 'GET'), [200, { listed: false, state: 'ok', views: 0, added: 0, likes: 0 }]);
  assert.deepEqual(await listing(server, 'POST', A, 'a-guess'), [403, { error: 'code' }]);
  assert.deepEqual(await listing(server, 'POST'), [200, { listed: true, state: 'ok', views: 0, added: 0, likes: 0 }]);
  const got = await ask(server, '/recipes.json');
  assert.equal(got.headers.get('access-control-allow-origin'), '*');
  const { recipes, more } = (await got.json()) as { recipes: { abv: number }[]; more: boolean };
  assert.equal(recipes[0].abv.toFixed(1), '11.9');
  assert.deepEqual([{ ...recipes[0], abv: 0 }, more], [{ id: A, name: 'Lemon Pyment', by: 'Ash', type: 'mead', style: 'Pyment', abv: 0, icons: ['lemon'], color: '#ecd35a', likes: 0 }, false]);
  assert.deepEqual(await listing(server, 'DELETE'), [200, { listed: false, state: 'ok', views: 0, added: 0, likes: 0 }]);
  assert.deepEqual(await names(server), []);
  assert.equal((await ask(server, `/r/${A}`)).status, 200);
  await listing(server, 'POST');
  await ask(server, `/links/${A}`, { method: 'DELETE', headers: { Authorization: 'Bearer my-code' } });
  assert.deepEqual(await names(server), []);
  assert.deepEqual(await listing(server, 'POST'), [404, { error: 'missing' }]);
});

test('says why a recipe can’t be listed, and its link still works', async () => {
  const { server } = setUp({ listingsADay: 1 });
  await publish(server, A, { notes: 'Buy at example.com' });
  assert.deepEqual(await listing(server, 'POST'), [422, { error: 'contact', what: 'web', where: 'notes' }]);
  assert.equal((await ask(server, `/r/${A}`)).status, 200);
  await publish(server, B);
  await publish(server, 'abcdefgh', { by: 'Someone else' });
  await publish(server, 'hgfedcba', { name: 'Another' });
  assert.equal((await listing(server, 'POST', B))[0], 200);
  assert.deepEqual(await listing(server, 'POST', 'abcdefgh'), [409, { error: 'copy' }]);
  assert.deepEqual(await listing(server, 'POST', 'hgfedcba'), [503, { error: 'listfull' }]);
  // Off the list, it's no longer in the way; and one that was listed goes back without using up the day.
  await listing(server, 'DELETE', B);
  assert.equal((await listing(server, 'POST', B))[0], 200);
  server.allow = async (key) => key !== 'list ';
  assert.deepEqual(await listing(server, 'POST', B), [429, { error: 'fast' }]);
});

test('searches names and ingredients, by kind, in order, a page at a time', async () => {
  const { server } = setUp();
  const add = async (n: number, more: Partial<SharedRecipe>) => {
    const id = `abcdefg${'ABCDEFGHJKLMNPQRSTUVWXYZabcdefgh'[n]}`;
    await publish(server, id, more);
    assert.equal((await listing(server, 'POST', id))[0], 200);
  };
  await add(0, { name: 'Zesty Cider', type: 'cider' });
  await add(1, { name: 'Açaí Mead', ingredients: [{ name: 'Honey', quantity: '3', unit: 'lb' }, { name: '100% Açaí', quantity: '1', unit: 'lb' }] });
  assert.deepEqual(await names(server), ['Açaí Mead', 'Zesty Cider']);
  assert.deepEqual(await names(server, '?sort=name'), ['Açaí Mead', 'Zesty Cider']);
  assert.deepEqual(await names(server, '?q=ACAI'), ['Açaí Mead']);
  assert.deepEqual(await names(server, '?q=grapes+zesty'), ['Zesty Cider']);
  assert.deepEqual(await names(server, '?q=%25'), ['Açaí Mead']);
  assert.deepEqual(await names(server, '?type=cider'), ['Zesty Cider']);
  assert.deepEqual(await names(server, "?q='--"), []);
  for (let n = 2; n < 26; n++) await add(n, { name: `Batch ${n}` });
  assert.equal((await names(server)).length, 24);
  assert.deepEqual(await names(server, '?page=2'), ['Açaí Mead', 'Zesty Cider']);
  const html = async (query = '') => (await ask(server, `/recipes${query}`)).text();
  assert.match(await html('?type=mead'), /href="\/recipes\?type=mead&amp;page=2">Next/);
  assert.match(await html('?page=2&view=list'), /class="books list"[^]*href="\/recipes">Previous/);
  assert.match(await html('?page=2&view=grid'), /class="books grid"[^]*href="\/recipes\?view=grid">Previous/);
  assert.match(await html('?q=nothing'), /No recipes match/);
});

test('the page is a list unless its address says otherwise, and sets no cookies', async () => {
  const { server } = setUp();
  await publish(server);
  await listing(server, 'POST');
  assert.match(await (await ask(server, '/recipes')).text(), /class="books list"/);
  const got = await ask(server, '/recipes?view=grid');
  const html = await got.text();
  assert.match(html, /class="books grid"/);
  assert.match(html, /href="\/recipes\?type=mead&amp;view=grid"/);
  assert.match(html, /href="\/recipes"[^>]*>List</);
  assert.equal(got.headers.get('set-cookie'), null);
});

test('the page has no scripts, whatever people search for or list', async () => {
  const { server } = setUp();
  const bad = '"><script>alert(1)</script>';
  await publish(server, A, { name: `N${bad}`, by: bad, style: bad, color: bad, icon: bad });
  assert.equal((await listing(server, 'POST'))[0], 200);
  const got = await ask(server, `/recipes?view=list&q=${encodeURIComponent('n">')}`);
  const html = await got.text();
  assert.match(html, /N&quot;&gt;&lt;script/);
  assert.ok(!/<script/i.test(html));
  assert.match(html, /value="n&quot;&gt;"/);
  assert.match(got.headers.get('content-security-policy')!, /default-src 'none'/);
});

test('one connection counts once for each recipe, and three hide it until someone has looked', async () => {
  const codes: string[] = [];
  const store = sqliteStore();
  const { server, told } = setUp({ store: { ...store, countReport: (link, code, ...rest) => (codes.push(code), store.countReport(link, code, ...rest)) } as LinkStore });
  await publish(server);
  await publish(server, B, { name: 'Other' });
  await listing(server, 'POST');
  assert.match(await report(server, '203.0.113.7', { reason: 'spam', note: 'It’s an ad.' }), /Thanks for telling us/);
  for (let i = 0; i < 3; i++) assert.match(await report(server, '203.0.113.7'), /already have a report/);
  assert.equal(told.length, 1);
  await report(server, '203.0.113.7', { reason: 'spam' }, B);
  await report(server, '203.0.113.8');
  // With no way to tell who it's from, it's passed on but doesn't count.
  await report(server, '');
  assert.deepEqual(await names(server), ['Lemon Pyment']);
  await report(server, '203.0.113.9', { reason: 'harmful' });
  assert.deepEqual(await names(server), []);
  assert.equal(told.at(-1)!.message, `Hidden from Public Recipes after 3 reports\nLemon Pyment\nspam 3, harmful 1\n${BASE}/r/${A}`);
  assert.ok(!JSON.stringify(told).includes('ad.'), 'what people wrote isn’t in a message');
  // The codes say nothing about the address, and differ between recipes.
  assert.equal(new Set(codes).size, 4);
  assert.ok(codes.every((c) => /^[\w-]{43}$/.test(c)));
  // Taking it off and listing it again, or as another link, doesn't get around it.
  assert.deepEqual(await listing(server, 'DELETE'), [200, { listed: false, state: 'hidden', views: 0, added: 0, likes: 0 }]);
  assert.deepEqual(await listing(server, 'POST'), [200, { listed: true, state: 'hidden', views: 0, added: 0, likes: 0 }]);
  await publish(server, 'abcdefgh');
  assert.deepEqual(await listing(server, 'POST', 'abcdefgh'), [409, { error: 'copy' }]);
  assert.deepEqual(await names(server), []);
});

test('the private page shows what people said, and puts it back, keeps it off or deletes it', async () => {
  const { server, told } = setUp();
  await publish(server);
  await listing(server, 'POST');
  for (const n of [1, 2, 3]) await report(server, `203.0.113.${n}`, { reason: 'spam', note: n === 1 ? '<b>An ad</b>' : '' });
  const look = told.at(-1)!.look!;
  assert.ok(look.startsWith(`${BASE}/look/${A}/`));
  const open = async (address = look) => {
    const got = await handle(new Request(address), server);
    return [got.status, await got.text()] as const;
  };
  assert.match((await open())[1], /Hidden from Public Recipes by reports[^]*no comment[^]*“&lt;b&gt;An ad&lt;\/b&gt;”[^]*Put it back[^]*Keep it off the list[^]*Delete the link/);
  for (const wrong of [look.slice(0, -1), look.replace(A, B), `${BASE}/look/${A}/`, `${BASE}/look/${A}/x`]) assert.equal((await open(wrong))[0], 404, wrong);
  assert.equal((await post(server, look.slice(0, -2) + 'zz', { do: 'delete', sure: '1' })).status, 404);

  assert.equal((await post(server, look, { do: 'back' })).status, 303);
  assert.deepEqual(await names(server), ['Lemon Pyment']);
  for (const n of [4, 5, 6, 7]) await report(server, `203.0.113.${n}`);
  assert.deepEqual(await names(server), ['Lemon Pyment'], 'reports can’t hide it again');

  await post(server, look, { do: 'off' });
  assert.deepEqual(await names(server), []);
  assert.deepEqual(await listing(server, 'POST'), [403, { error: 'off' }]);

  assert.match(await (await post(server, look, { do: 'delete' })).text(), /Delete this link\?/);
  assert.equal((await ask(server, `/r/${A}`)).status, 200, 'not before it’s confirmed');
  await post(server, look, { do: 'delete', sure: '1' });
  assert.equal((await ask(server, `/r/${A}`)).status, 404);
  assert.equal((await open())[0], 404);
  await publish(server, B);
  assert.deepEqual(await listing(server, 'POST', B), [409, { error: 'copy' }], 'nor can it come back under another link');
});

test('without a secret there are no private pages, and reports hide nothing', async () => {
  const { server, told } = setUp({ secret: undefined });
  await publish(server);
  await listing(server, 'POST');
  for (const n of [1, 2, 3, 4]) await report(server, `203.0.113.${n}`);
  assert.deepEqual(await names(server), ['Lemon Pyment']);
  assert.equal(told[0].look, undefined);
  assert.equal((await ask(server, `/look/${A}/undefined`)).status, 404);
  assert.ok(!/IP address/.test(await (await ask(server, `/r/${A}/report`)).text()));
});

test('the codes are deleted after 30 days', async () => {
  let day = '2026-12-01T10:00:00Z';
  const { server } = setUp({ now: () => new Date(day) });
  await publish(server);
  await report(server, '203.0.113.7');
  day = '2026-12-30T10:00:00Z';
  await forget(server);
  assert.match(await report(server, '203.0.113.7'), /already have a report/);
  day = '2026-12-31T04:17:00Z';
  await forget(server);
  assert.match(await report(server, '203.0.113.7'), /Thanks for telling us/);
});

const counts = async (server: LinkServer, id = A) => {
  const [, { views, added }] = (await listing(server, 'GET', id)) as [number, { views: number; added: number }];
  return [views, added];
};
const BROWSER = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' };

test('a public recipe counts its views and adds, and only its owner can read them', async () => {
  const { server } = setUp();
  await publish(server);
  const view = (path: string, init: RequestInit = {}) => ask(server, path, { headers: BROWSER, ...init });
  await view(`/r/${A}`);
  assert.equal((await ask(server, `/links/${A}/added`, { method: 'POST' })).status, 204);
  assert.deepEqual(await counts(server), [0, 0], 'a link that only has a preview isn’t counted');
  await listing(server, 'POST');
  await view(`/r/${A}`);
  await view(`/links/${A}`);
  assert.equal((await ask(server, `/links/${A}/added`, { method: 'POST' })).status, 204);
  assert.deepEqual(await counts(server), [2, 1], 'on the web and in the app');
  await view(`/r/${A}`, { method: 'HEAD' });
  await view(`/r/${A}/report`);
  for (const agent of ['TelegramBot (like TwitterBot)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'facebookexternalhit/1.1', 'WhatsApp/2.23.20.0', 'Slackbot-LinkExpanding 1.0']) {
    assert.equal((await view(`/r/${A}`, { headers: { 'User-Agent': agent } })).status, 200);
  }
  assert.deepEqual(await counts(server), [2, 1], 'previews and reports aren’t views');
  assert.deepEqual(await listing(server, 'GET', A, 'a-guess'), [403, { error: 'code' }]);
  assert.ok(!JSON.stringify(await (await ask(server, '/recipes.json')).json()).includes('views'), 'nobody else sees them');
  await listing(server, 'DELETE');
  await view(`/r/${A}`);
  assert.deepEqual(await counts(server), [2, 1], 'off the list, they stay as they were');
  await listing(server, 'POST');
  for (const visitor of ['1', '2', '3']) await report(server, visitor);
  await view(`/r/${A}`);
  assert.deepEqual(await counts(server), [2, 1], 'and hidden by reports too');
});

test('deleting a link deletes its counts, and a count that fails stops nothing', async () => {
  const { server } = setUp();
  await publish(server);
  await listing(server, 'POST');
  await ask(server, `/r/${A}`);
  assert.deepEqual(await server.store.counts(A), { views: 1, added: 0, likes: 0 });
  server.store.countOne = async () => Promise.reject(new Error('full'));
  assert.equal((await ask(server, `/r/${A}`)).status, 200);
  assert.equal((await ask(server, `/links/${A}`)).status, 200);
  await server.store.remove(A);
  assert.deepEqual(await server.store.counts(A), { views: 0, added: 0, likes: 0 });
});

test('adds need a public link’s id, and are limited for each visitor', async () => {
  const { server } = setUp({ allow: async (visitor) => visitor !== 'added busy' });
  assert.equal((await ask(server, `/links/${A}/added`)).status, 405);
  assert.equal((await ask(server, `/links/${'x'.repeat(22)}/added`, { method: 'POST' })).status, 404);
  assert.equal((await ask(server, `/links/${A}/added`, { method: 'POST' }, 'busy')).status, 429);
});

const code = (n: number) => String(n).padStart(22, 'c');
const like = async (server: LinkServer, n: number, { visitor = '', method = 'POST', id = A } = {}) => {
  const got = await ask(server, `/links/${id}/like`, { method, headers: { Authorization: `Bearer ${code(n)}` } }, visitor);
  return [got.status, await got.json()];
};

test('a like counts once for each code, can be taken back, and sorts Public Recipes', async () => {
  const { server } = setUp();
  await publish(server);
  assert.deepEqual(await like(server, 1), [404, { error: 'missing' }], 'not while it isn’t listed');
  assert.ok(!('likes' in ((await (await ask(server, `/links/${A}`)).json()) as object)));
  await listing(server, 'POST');
  await publish(server, B, { name: 'Newer' });
  await listing(server, 'POST', B);
  assert.deepEqual(await like(server, 1), [200, { likes: 1 }]);
  assert.deepEqual(await like(server, 1), [200, { likes: 1 }], 'sent twice, it counts once');
  assert.deepEqual(await like(server, 2), [200, { likes: 2 }]);
  assert.deepEqual(await like(server, 3, { id: B }), [200, { likes: 1 }]);
  assert.deepEqual(await names(server), ['Newer', 'Lemon Pyment']);
  assert.deepEqual(await names(server, '?sort=liked'), ['Lemon Pyment', 'Newer']);
  assert.equal(((await (await ask(server, `/links/${A}`)).json()) as { likes: number }).likes, 2);
  const page = async (path: string) => (await ask(server, path)).text();
  assert.match(await page('/recipes?sort=liked'), /aria-current="true">Most liked<[^]*aria-label="2 likes"[^]*aria-label="1 like"/);
  assert.match(await page(`/r/${A}`), /2 likes<\/span> · <a href="[^"]*\?public=k7Qm2xV9">Like it in BrewHive/);
  assert.deepEqual(await like(server, 1, { method: 'DELETE' }), [200, { likes: 1 }]);
  assert.deepEqual(await like(server, 1, { method: 'DELETE' }), [200, { likes: 1 }]);
  assert.deepEqual(await like(server, 3, { method: 'DELETE', id: B }), [200, { likes: 0 }]);
  assert.doesNotMatch(await page(`/r/${B}`), /class="likes"/);
  assert.equal((await ask(server, `/links/${A}/like`, { method: 'POST', headers: { Authorization: 'Bearer short' } })).status, 400);
  assert.equal((await ask(server, `/links/${A}/like`, { method: 'PUT' })).status, 405);
  assert.equal(((await listing(server, 'GET'))[1] as { likes: number }).likes, 1);
  await listing(server, 'DELETE');
  assert.equal((await ask(server, `/links/${A}/like`)).status, 404);
  assert.doesNotMatch(await page(`/r/${A}`), /Like it/);
  await server.store.remove(A);
  assert.equal((await server.store.counts(A)).likes, 0);
});

test('one connection can give a recipe ten likes in 30 days, and only a code of it is kept', async () => {
  let day = '2026-12-01T10:00:00Z';
  const kept: string[] = [];
  const store = sqliteStore();
  const { server } = setUp({ now: () => new Date(day), store: { ...store, like: (l, ...rest) => (kept.push(l.connection), store.like(l, ...rest)) } as LinkStore });
  for (const [id, name] of [[A, 'One'], [B, 'Two']]) {
    await publish(server, id, { name });
    await listing(server, 'POST', id);
  }
  const visitor = '203.0.113.7';
  for (let n = 0; n < 10; n++) assert.equal((await like(server, n, { visitor }))[0], 200);
  assert.deepEqual(await like(server, 10, { visitor }), [429, { error: 'manylikes' }]);
  assert.deepEqual(await like(server, 3, { visitor }), [200, { likes: 10 }], 'one it already gave is fine');
  assert.equal((await like(server, 10, { visitor: '203.0.113.8' }))[0], 200);
  assert.equal((await like(server, 11, { visitor, id: B }))[0], 200);
  assert.equal(new Set(kept).size, 3, 'the code differs for each recipe');
  assert.ok(kept.every((c) => /^[\w-]{43}$/.test(c)));
  day = '2026-12-30T10:00:00Z';
  await forget(server);
  assert.equal((await like(server, 12, { visitor }))[0], 429);
  day = '2026-12-31T04:17:00Z';
  await forget(server);
  assert.deepEqual(await like(server, 12, { visitor }), [200, { likes: 12 }], 'after 30 days it can again, and the old ones stay');
  assert.deepEqual(await like(server, 3, { visitor }), [200, { likes: 12 }], 'but never the same one twice');
  server.allow = async (key) => key !== `like ${A} ${visitor}`;
  assert.deepEqual(await like(server, 13, { visitor }), [429, { error: 'fastlikes' }]);
});

test('thirty likes in a day tell whoever runs the server, once', async () => {
  let day = '2026-12-01T10:00:00Z';
  const { server, told } = setUp({ now: () => new Date(day) });
  await publish(server);
  await listing(server, 'POST');
  for (let n = 0; n < 29; n++) await like(server, n, { visitor: `203.0.113.${n % 4}` });
  assert.equal(told.length, 0);
  await like(server, 29, { visitor: '203.0.113.9' });
  assert.equal(told.length, 1);
  assert.equal(told[0].message, `30 likes today, from 5 connections\nLemon Pyment\n${BASE}/r/${A}`);
  assert.ok(told[0].look!.startsWith(`${BASE}/look/${A}/`));
  await like(server, 29, { method: 'DELETE' });
  for (const n of [30, 31]) await like(server, n);
  assert.equal(told.length, 1);
  day = '2026-12-02T10:00:00Z';
  for (let n = 40; n < 71; n++) await like(server, n);
  assert.deepEqual([told.length, told[1].message.split('\n')[0]], [2, '30 likes today']);
});

test('the private page shows where likes came from, leaves some out, puts them back and stops new ones', async () => {
  let day = '2026-12-01T10:00:00Z';
  const { server, told } = setUp({ now: () => new Date(day) });
  await publish(server);
  await listing(server, 'POST');
  await like(server, 1, { visitor: 'a' });
  day = '2026-12-02T10:00:00Z';
  for (let n = 2; n < 8; n++) await like(server, n, { visitor: 'b' });
  await like(server, 8, { visitor: 'c' });
  await report(server, 'a');
  const look = told[0].look!;
  const page = async () => (await handle(new Request(look), server)).text();
  const likes = async () => ((await (await ask(server, `/links/${A}/like`)).json()) as { likes: number }).likes;
  assert.match(await page(), /2026-12-02<\/strong><br>7 likes, from 2 connections[^]*2026-12-01<\/strong><br>1 like, from 1 connection[^]*Remove 6 likes from 1 connection that gave 5 or more[^]*Stop new likes/);
  assert.equal((await post(server, look, { do: 'dropbusy' })).status, 303);
  assert.equal(await likes(), 2);
  assert.deepEqual(await names(server), ['Lemon Pyment']);
  // Left out, one can't be given again: not as it was, nor taken back first.
  await like(server, 2, { visitor: 'b', method: 'DELETE' });
  assert.deepEqual(await like(server, 2, { visitor: 'd' }), [200, { likes: 2 }]);
  assert.match(await page(), /Put 6 removed likes back/);
  await post(server, look, { do: 'likesback' });
  assert.equal(await likes(), 8);
  await post(server, look, { do: 'dropday', day: '2026-12-02' });
  assert.equal(await likes(), 1);
  await post(server, look, { do: 'nolikes' });
  assert.deepEqual(await like(server, 20), [403, { error: 'nolikes' }]);
  assert.match(await page(), /takes no new likes/);
  await post(server, look, { do: 'likes' });
  assert.deepEqual(await like(server, 20), [200, { likes: 2 }]);
});
