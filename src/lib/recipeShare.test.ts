import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Base, IngredientLine, LibraryIngredient, Recipe } from '../db/types.ts';
import {
  batchToShared,
  codeIn,
  decodeShared,
  encodeShared,
  leftOutWords,
  libraryFor,
  linkFor,
  makeMine,
  newIngredients,
  readRecipeFile,
  readShared,
  recipeFileText,
  recipeFromShared,
  sharedAmount,
  standingOf,
  toShared,
  updateFromShared,
  withRecipeInside,
  type ShareChoices,
  type SharedRecipe,
} from './recipeShare.ts';
import { hasUnsavedChanges, markShared, saveAsNewVersion, versionsOf, withVersions } from './versions.ts';

let n = 0;
const newId = () => `new${++n}`;
const stamp = (): Base => ({ id: newId(), createdAt: '2026-12-21T12:00:00.000Z', updatedAt: '2026-12-21T12:00:00.000Z', deletedAt: null });
const look = { icon: 'traditional', color: '#e8a33a' };

const recipe = (patch: Partial<Recipe> = {}): Recipe => ({
  id: 'secret-id',
  createdAt: '2026-10-30T12:00:00.000Z',
  updatedAt: '',
  deletedAt: null,
  name: 'Bramble Melomel',
  beverageType: 'mead',
  style: 'Melomel',
  batchSizeL: 3.785411784,
  volumeUnit: 'gal',
  targetOG: 1.115,
  targetFG: 1.01,
  ingredients: [
    { id: 'l1', name: 'Clover honey', amount: '3 lb', quantity: '3', unit: 'lb', ingredientId: 'i1', cost: { amount: 24, currency: 'USD' } } as unknown as IngredientLine,
    { id: 'l2', name: 'Blackberries', amount: '2 lb, frozen', quantity: '2', unit: 'lb', stage: 'secondary' },
    { id: 'l3', name: 'Oak', amount: 'a handful' },
  ],
  steps: ['Mix.', 'Pitch.'],
  icon: 'blackberry',
  color: '#4A2A5E',
  rating: 9,
  notes: 'Private thoughts.',
  isPublished: false,
  ageFor: { amount: 6, unit: 'months' },
  coverPhotoId: 'photo1',
  ...patch,
});
const honey = { ...stamp(), id: 'i1', name: 'Clover honey', category: 'honey', defaultUnit: 'lb', notes: 'my supplier', cost: null } as LibraryIngredient;
const choices = (patch: Partial<ShareChoices> = {}): ShareChoices => ({ id: 'share1', by: 'Chuck', notes: false, steps: true, library: [honey], ...patch });
const share = (r = recipe(), version = { number: 2, name: 'More honey' }, patch: Partial<ShareChoices> = {}) => toShared(r, version, choices(patch));
const add = (s: SharedRecipe, library = [honey]) => recipeFromShared(s, library, stamp(), look, newId);

test('a shared recipe carries what it takes to brew it, and nothing private', () => {
  const s = share();
  const json = JSON.stringify(s);
  for (const hidden of ['secret-id', 'cost', 'USD', 'photo1', 'rating', 'Private', 'supplier', 'i1', 'l1']) assert.ok(!json.includes(hidden), hidden);
  assert.deepEqual(s.ingredients, [
    { name: 'Clover honey', quantity: '3', unit: 'lb', category: 'honey' },
    { name: 'Blackberries', quantity: '2', unit: 'lb', note: 'frozen', stage: 'secondary' },
    { name: 'Oak', amount: 'a handful' },
  ]);
  assert.deepEqual(s.ingredients.map(sharedAmount), ['3 lb', '2 lb, frozen', 'a handful']);
  assert.equal(s.versionName, 'More honey');
  assert.equal(s.by, 'Chuck');
});

test('notes, steps and the name only go when chosen', () => {
  assert.equal(share().notes, undefined);
  assert.equal(share(recipe(), undefined, { notes: true }).notes, 'Private thoughts.');
  assert.deepEqual(share(recipe(), undefined, { steps: false }).steps, []);
  assert.ok(!('by' in share(recipe(), undefined, { by: '' })));
});

test('a link brings back the same recipe, on its own or in a message', async () => {
  const s = share();
  const link = linkFor(await encodeShared(s));
  assert.match(link, /^https:\/\/brewhive\.app\/app\/#\/r\/1[\w-]+$/);
  assert.deepEqual(await decodeShared(codeIn(link)!), readShared(s));
  assert.equal(codeIn(`Try this (${link}). It's great`), link.split('/r/')[1]);
  assert.equal(codeIn('https://brewhive.app/app/#/recipes/abc'), null);
});

test('a link without squeezing works too, and accents survive', async () => {
  const s = share(recipe({ name: 'Mjød 🍯' }));
  const plain = `0${Buffer.from(JSON.stringify(s)).toString('base64url')}`;
  assert.equal((await decodeShared(plain)).name, 'Mjød 🍯');
  assert.equal((await decodeShared(await encodeShared(s))).name, 'Mjød 🍯');
});

test('damaged, cut off and foreign links say so', async () => {
  const code = await encodeShared(share());
  for (const bad of ['', '1', code.slice(0, 60), '1!!!', '2abc', `0${Buffer.from('not json').toString('base64url')}`]) await assert.rejects(decodeShared(bad), /damaged or was cut short/, bad);
  await assert.rejects(decodeShared(`0${Buffer.from('{"a":1}').toString('base64url')}`), /no BrewHive recipe/);
});

test('a small link can’t unfold into something enormous', async () => {
  const packed = await new Response(new Blob(['"' + 'a'.repeat(5_000_000) + '"']).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  await assert.rejects(decodeShared(`1${Buffer.from(packed).toString('base64url')}`), /damaged/);
});

test('files: a recipe reads back, a backup and anything else say what they are', async () => {
  const s = share();
  assert.deepEqual(await readRecipeFile(new Blob([recipeFileText(s)])), readShared(s));
  await assert.rejects(readRecipeFile(new Blob(['{"app":"brewhive","batches":[]}'])), /backup, not a recipe/);
  await assert.rejects(readRecipeFile(new Blob(['name,date'])), /no BrewHive recipe/);
});

test('a card image carries the recipe; a picture without one says why', async () => {
  const png = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')]);
  assert.deepEqual(await readRecipeFile(await withRecipeInside(png, await encodeShared(share()))), readShared(share()));
  await assert.rejects(readRecipeFile(png), /no recipe inside this picture/);
  await assert.rejects(readRecipeFile(new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0])])), /no recipe inside this picture/);
});

test('a recipe from outside is checked: wrong values go, a newer format asks to update', () => {
  const s = readShared({ brewhive: 'recipe', format: 1, id: 'x', version: 1, name: ' Odd ', type: 'soda', targetOG: 9, color: 'red;background:url(x)', icon: 5, ageFor: { amount: -1, unit: 'days' }, ingredients: [{ name: 'Honey', stage: 'boil', category: 'mine', cost: 5 }, 'x', { amount: '1' }], steps: ['Mix', 3, ''] });
  assert.deepEqual(s, { brewhive: 'recipe', format: 1, id: 'x', version: 1, name: 'Odd', type: 'mead', extraIcons: [], ingredients: [{ name: 'Honey' }], steps: ['Mix'] });
  assert.throws(() => readShared({ ...share(), format: 2 }), /newer BrewHive/);
  assert.throws(() => readShared({ ...share(), version: 1.5 }), /damaged/);
  assert.throws(() => readShared({ ...share(), name: '' }), /damaged/);
});

test('a shared recipe keeps all of its icons, up to five', () => {
  const read = (extraIcons: string[]) => readShared({ brewhive: 'recipe', format: 1, id: 'x', version: 1, name: 'Many', type: 'mead', extraIcons, ingredients: [], steps: [] }).extraIcons;
  assert.deepEqual(read(['apple~red', 'pear', 'plum', 'hops']), ['apple~red', 'pear', 'plum', 'hops']);
  assert.equal(read(['apple', 'pear', 'plum', 'hops', 'kiwi'])?.length, 4);
});

test('past 200 ingredients or steps, the rest is left out and it says how many', async () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `Fruit ${i}`, amount: '1 lb' }));
  const big = share(recipe({ ingredients: many(230), steps: Array.from({ length: 201 }, (_, i) => `Step ${i}`) }));
  assert.deepEqual([big.ingredients.length, big.steps.length, big.leftOut], [200, 200, { ingredients: 30, steps: 1 }]);
  assert.deepEqual(leftOutWords(big.leftOut), { has: '230 ingredients and 201 steps', limit: '200 of each', gone: 'The rest' });
  // Still known after a link, and when someone else's file or link is the one that's too big
  assert.deepEqual((await decodeShared(await encodeShared(big))).leftOut, { ingredients: 30, steps: 1 });
  const theirs = readShared({ ...share(), ingredients: many(201) });
  assert.deepEqual(leftOutWords(theirs.leftOut), { has: '201 ingredients', limit: '200', gone: 'The last one' });
  assert.deepEqual(readShared(JSON.parse(JSON.stringify(theirs))), theirs);
  assert.equal(share(recipe({ ingredients: many(200) })).leftOut, undefined);
  assert.equal(readShared({ ...share(), leftOut: { ingredients: 'x', steps: -4 } }).leftOut, undefined);
});

test('very long steps and notes are cut short, and it says so', () => {
  const s = share(recipe({ steps: ['x'.repeat(2001)] }));
  assert.deepEqual([s.steps[0].length, s.leftOut], [2000, { text: true }]);
  assert.equal(leftOutWords(s.leftOut), null);
  assert.deepEqual(share(recipe({ notes: 'x'.repeat(10_001) }), undefined, { notes: true }).leftOut, { text: true });
  assert.equal(share(recipe({ notes: 'x'.repeat(10_001) })).leftOut, undefined);
});

test('added, it keeps the author, the version number and links to your ingredients', () => {
  const r = add(share());
  assert.deepEqual(r.sharedFrom, { by: 'Chuck', addedAt: '2026-12-21T12:00:00.000Z' });
  assert.equal(r.shareId, 'share1');
  assert.equal(r.currentVersion, 2);
  assert.deepEqual(versionsOf(r).map((v) => [v.number, v.name, v.note]), [[2, 'More honey', 'Shared by Chuck']]);
  assert.equal(hasUnsavedChanges(r), false);
  assert.equal(r.ingredients[0].ingredientId, 'i1');
  assert.equal(r.ingredients[1].ingredientId, undefined);
  assert.equal(r.ingredients[1].amount, '2 lb, frozen');
  assert.equal(r.rating, null);
});

test('new ingredients: each once, in a category you have, with no price', () => {
  const s = { ...share(), ingredients: [{ name: 'Clover honey' }, { name: 'Pectic enzyme', unit: 'tsp', category: 'additive' }, { name: 'pectic enzyme' }, { name: 'Oak', unit: 'handful' }] };
  const missing = newIngredients(s, [honey]);
  assert.deepEqual(missing.map((l) => l.name), ['Pectic enzyme', 'Oak']);
  const made = libraryFor(missing, [{ id: 'honey' }], stamp);
  assert.deepEqual(made.map((i) => [i.name, i.category, i.defaultUnit, i.cost]), [
    ['Pectic enzyme', 'other', 'tsp', null],
    ['Oak', 'other', '', null],
  ]);
});

test('what you have of it: new, yours, the same, older or newer', () => {
  const v2 = share();
  const v3 = share(recipe({ steps: ['Mix.', 'Pitch.', 'Rack.'] }), { number: 3, name: '' });
  const mine = add(v2);
  assert.equal(standingOf(v2, []).is, 'new');
  assert.equal(standingOf(v2, [recipe({ shareId: 'share1' })]).is, 'yours');
  const have = standingOf(v2, [mine]);
  assert.ok(have.is === 'have' && have.same);
  const without = standingOf(share(recipe(), { number: 2, name: '' }, { steps: false }), [mine]);
  assert.ok(without.is === 'have' && !without.same);
  assert.equal(standingOf(v3, [mine]).is, 'older');
  assert.equal(standingOf(v2, [add(v3)]).is, 'newer');
  assert.equal(standingOf(v2, [{ ...mine, deletedAt: 'x' }]).is, 'new');
});

test('an update keeps your rating, notes and cover, and the version you had', () => {
  const mine = { ...add(share()), rating: 8, notes: 'Mine', coverPhotoId: 'p' };
  const next = updateFromShared(mine, share(recipe({ name: 'Bramble', targetOG: 1.12 }), { number: 4, name: 'Sweeter' }), [honey], '2027-01-01T00:00:00.000Z', newId);
  assert.deepEqual([next.id, next.name, next.targetOG, next.rating, next.notes, next.coverPhotoId, next.currentVersion], [mine.id, 'Bramble', 1.12, 8, 'Mine', 'p', 4]);
  assert.deepEqual(versionsOf(next).map((v) => v.number), [2, 4]);
  assert.equal(versionsOf(next)[0].snapshot.targetOG, 1.115);
  assert.equal(next.sharedFrom?.addedAt, mine.sharedFrom?.addedAt);
  assert.equal(hasUnsavedChanges(next), false);
});

test('someone else’s recipe, shared on, keeps their name and its id', () => {
  const s = toShared(add(share()), { number: 2, name: 'More honey' }, choices({ by: 'Sam' }));
  assert.equal(s.by, 'Chuck');
  assert.deepEqual(readShared({ ...s, ingredients: [] }), readShared({ ...share(), ingredients: [] }));
});

test('Make it mine: your own copy, credited, also when shared on', () => {
  const theirs = markShared(add(share()), 2);
  const copy = makeMine(theirs);
  assert.equal(copy.name, 'Bramble Melomel (mine)');
  assert.ok(!('shareId' in copy) && !('sharedFrom' in copy) && !('versions' in copy));
  assert.deepEqual(copy.basedOn, { recipeId: theirs.id, name: 'Bramble Melomel', version: 2, versionName: 'More honey', by: 'Chuck' });
  const shared = toShared(copy as Recipe, { number: 1, name: '' }, choices({ by: 'Sam', id: 'share2' }));
  assert.deepEqual(shared.basedOn, { name: 'Bramble Melomel', version: 2, by: 'Chuck' });
  assert.deepEqual(add(readShared(shared)).basedOn, { recipeId: '', name: 'Bramble Melomel', version: 2, versionName: '', by: 'Chuck' });
});

test('your own later versions share under the same id with their own number', () => {
  const later = saveAsNewVersion({ ...withVersions(recipe()), targetOG: 1.12 }, 'Bigger');
  assert.equal(share(later, { number: later.currentVersion!, name: 'Bigger' }).version, 2);
});

test('a batch shares as a recipe with what it really measured', () => {
  const batch = { ...recipe(), name: 'Bramble #2', volumeL: 3.785, targetFG: 1, targetMode: 'fg' } as never;
  const facts = { name: 'Bramble #2', stats: [{ label: 'OG', value: '1.112' }, { label: 'FG', value: '1.008' }], steps: ['Mix.'] } as never;
  const s = batchToShared(batch, facts, { og: 1.112, fg: 1.008 }, choices());
  assert.deepEqual([s.version, s.targetOG, s.targetFG, s.notes], [1, 1.112, 1.008, 'From the batch Bramble #2. OG 1.112, FG 1.008']);
  assert.equal(batchToShared(batch, facts, { og: 1.112, fg: null }, choices({ notes: true })).targetFG, 1);
  assert.match(batchToShared(batch, facts, { og: null, fg: null }, choices({ notes: true })).notes!, /\n\nPrivate thoughts\.$/);
});

test('points from step feeding go with a recipe, and a wrong value is left out', () => {
  const shared = share(recipe({ fedPoints: 25 }));
  assert.equal(shared.fedPoints, 25);
  assert.equal(add(readShared(JSON.parse(JSON.stringify(shared)))).fedPoints, 25);
  assert.equal(readShared({ ...shared, fedPoints: -4 }).fedPoints, undefined);
  assert.equal('fedPoints' in share(), false, 'nothing said when there is none');
});
