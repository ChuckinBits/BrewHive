import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SharedRecipe } from '../../src/lib/recipeShare.ts';
import { gist, refusalOf } from './filter.ts';

const recipe = (more: Partial<SharedRecipe> = {}): SharedRecipe => ({
  ...{ brewhive: 'recipe', format: 1, id: 'share-1', version: 1, name: 'Bramble Melomel', type: 'mead', targetOG: 1.11, targetFG: 1.01 },
  ingredients: [{ name: 'Clover honey', quantity: '3', unit: 'lb' }, { name: 'Blackberries', amount: 'a few handfuls' }],
  steps: ['Mix the must.'],
  ...more,
});
const notes = (text: string) => refusalOf(recipe({ notes: text }));

test('lets ordinary brewing words through', () => {
  for (const text of [
    'OG 1.110, then 1.055 by day 7. FG 1.010-1.012 at 68.5F.',
    'Rack it.Top up with water.In a week, bottle.',
    'Pitch 2 packs @ 70F. Add 0.5 g/gal K-meta and/or 1/2 tsp sorbate.',
    'Started 2026-12-23, 10:30. Fed 100 200 300 g of honey over 3 days.',
    'Cocktail bitters, spices, Kaffir lime, Negra Modelo, niger seed and Scunthorpe apples.',
    'A cold crash will retard fermentation. Damn good, shit happens.',
    'e.g. D47, i.e. a low-foaming yeast. Approx.3 lb. Makes 5 x 750 ml.',
    'Lalvin 71B-1122 or Wyeast 4184. Lot 20261223.',
  ]) assert.equal(notes(text), null, text);
  assert.equal(refusalOf(recipe()), null);
});

test('catches web addresses, emails and phone numbers, and says where', () => {
  const web = ['see https://example.test/x', 'WWW.example', 'cheapmeds.shop now', 'BitCoin.com', 'bit.ly/abc', 't.me/abc', 'example dot com', 'example[.]com', 'exam\u200bple.com', 'ｅｘａｍｐｌｅ．ｃｏｍ'];
  for (const text of web) assert.deepEqual(notes(text), { error: 'contact', what: 'web', where: 'notes' }, text);
  for (const text of ['me@example.com', 'me (at) example (dot) com', 'first.last+x@mail.example.co']) assert.deepEqual(notes(text), { error: 'contact', what: 'email', where: 'notes' }, text);
  for (const text of ['call 415-555-2671', '(415) 555-2671', '+1 415 555 2671', '+44 20 7946 0958', '415.555.2671']) assert.deepEqual(notes(text), { error: 'contact', what: 'phone', where: 'notes' }, text);
  const place = (more: Partial<SharedRecipe>) => (refusalOf(recipe(more)) as { where: string }).where;
  assert.equal(place({ name: 'example.com' }), 'name');
  assert.equal(place({ by: 'me@example.com' }), 'by');
  assert.equal(place({ steps: ['Fine.', 'Go to example.com'] }), 'steps');
  assert.equal(place({ ingredients: [{ name: 'Honey', note: 'from example.com' }] }), 'ingredients');
  assert.equal(place({ basedOn: { name: 'example.com', version: 1 } }), 'based');
});

test('catches blocked words, disguised or not', () => {
  for (const name of ['Casino mead', 'C4s1n0 Cyser', 'CASIIINO', 'Cásino', 'Viagra melomel']) assert.deepEqual(refusalOf(recipe({ name })), { error: 'word', where: 'name' }, name);
});

test('needs two measured ingredients, a step, and an ABV yeast could reach', () => {
  assert.deepEqual(refusalOf(recipe({ steps: [] })), { error: 'thin' });
  assert.deepEqual(refusalOf(recipe({ steps: ['.'] })), { error: 'thin' });
  assert.deepEqual(refusalOf(recipe({ ingredients: [{ name: 'Honey', quantity: '3', unit: 'lb' }, { name: 'Water' }] })), { error: 'thin' });
  assert.deepEqual(refusalOf(recipe({ ingredients: [{ name: 'Honey', quantity: '3' }, { name: 'honey', quantity: '3' }] })), { error: 'thin' });
  assert.deepEqual(refusalOf(recipe({ targetAbv: 60 })), { error: 'abv' });
  assert.equal(refusalOf(recipe({ targetOG: undefined, targetFG: undefined })), null);
});

test('a copy is the same recipe whoever shares it, and in any order', () => {
  const copy = recipe({ id: 'other', by: 'Sam', version: 4, name: ' bramble  MELOMEL', notes: 'mine!', ingredients: recipe().ingredients.slice().reverse() });
  assert.equal(gist(copy), gist(recipe()));
  assert.notEqual(gist(recipe({ steps: ['Mix it.'] })), gist(recipe()));
});
