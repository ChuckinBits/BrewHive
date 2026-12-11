import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, IngredientLine, Recipe } from '../db/types.ts';
import { batchFacts, cardFileName, fmtAgeFor, ingredientText, recipeFacts, shareText } from './share.ts';

const line = (name: string, quantity: string, unit: string, note = ''): IngredientLine => ({
  id: name,
  name,
  quantity,
  unit,
  amount: [quantity && `${quantity} ${unit}`.trim(), note].filter(Boolean).join(', '),
});

const bramble = {
  id: 'r1',
  createdAt: '',
  updatedAt: '',
  name: 'Bramble Melomel',
  beverageType: 'mead',
  style: 'Melomel',
  batchSizeL: 3.785,
  targetOG: 1.115,
  targetFG: 1.01,
  ingredients: [line('Clover honey', '3', 'lb'), line('Blackberries', '2', 'lb', 'frozen'), line('Spring water', '1', 'gal', 'topped up'), line('Lalvin EC-1118', '1', 'packet')],
  steps: ['Thaw the blackberries.', '  ', 'Pitch the yeast.'],
  icon: 'blackberry',
  color: '#4A2A5E',
  rating: 9,
  notes: 'Deep purple and jammy.',
  isPublished: false,
  ageFor: { amount: 6, unit: 'months' },
} as unknown as Recipe;

test('ages read naturally, long and short', () => {
  assert.equal(fmtAgeFor({ amount: 6, unit: 'months' }), '6 months');
  assert.equal(fmtAgeFor({ amount: 1, unit: 'months' }), '1 month');
  assert.equal(fmtAgeFor({ amount: 3, unit: 'weeks' }, true), '3 wk');
  assert.equal(fmtAgeFor({ amount: 1.5, unit: 'months' }, true), '1.5 mo');
  assert.equal(fmtAgeFor(null), '');
  assert.equal(fmtAgeFor({ amount: 0, unit: 'weeks' }), '');
});

test('ingredients read as written in a recipe, with their note after a comma', () => {
  assert.equal(ingredientText(line('Clover honey', '3', 'lb')), '3 lb Clover honey');
  assert.equal(ingredientText(line('Blackberries', '2', 'lb', 'frozen')), '2 lb Blackberries, frozen');
  assert.equal(ingredientText({ id: 'x', name: 'Oak', amount: 'a handful' }), 'a handful Oak');
  assert.equal(ingredientText({ id: 'x', name: 'Raisins', amount: '' }), 'Raisins');
});

test('a recipe shares its targets, age, ingredients and steps, never its costs', () => {
  const facts = recipeFacts(bramble, '1 gal');
  assert.equal(facts.subtitle, 'Mead · Melomel · 1 gal');
  assert.deepEqual(
    facts.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.115', 'FG 1.010', 'ABV 13.8%', 'Age 6 mo'],
  );
  assert.deepEqual(facts.steps, ['Thaw the blackberries.', 'Pitch the yeast.']);
  assert.ok(!JSON.stringify(facts).includes('cost'));
});

test('a recipe aiming at an ABV shows the FG it should finish near', () => {
  const facts = recipeFacts({ ...bramble, targetMode: 'abv', targetAbv: 12, ageFor: null }, '1 gal');
  assert.deepEqual(
    facts.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.115', 'ABV 12.0%', 'FG ≈ 1.024'],
  );
});

test('copied text has the stats on one line, and notes and rating only when turned on', () => {
  const facts = recipeFacts(bramble, '1 gal');
  const off = shareText(facts, { notes: false, rating: false });
  assert.equal(
    off,
    [
      'Bramble Melomel',
      'Mead · Melomel · 1 gal',
      'OG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo',
      '',
      'Ingredients',
      '- 3 lb Clover honey',
      '- 2 lb Blackberries, frozen',
      '- 1 gal Spring water, topped up',
      '- 1 packet Lalvin EC-1118',
      '',
      'Steps',
      '1. Thaw the blackberries.',
      '2. Pitch the yeast.',
      '',
      'Made with BrewHive · brewhive.app',
    ].join('\n'),
  );
  const on = shareText(facts, { notes: true, rating: true });
  assert.ok(on.includes('Rated 9/10'));
  assert.ok(on.includes('\nNotes\nDeep purple and jammy.\n'));
});

test('a batch shares what it was measured at, its dates and the recipe it came from', () => {
  const batch = { ...bramble, name: 'Bramble Melomel #2', status: 'bottled', startDate: '2026-03-02', recipeId: 'r1', volumeL: 3.785, rating: null, notes: '' } as unknown as Batch;
  const facts = batchFacts({ batch, volume: '1 gal', og: 1.114, sg: 1.008, abv: 13.9, final: true, estimated: false, bottled: '2026-09-20', recipeName: 'Bramble Melomel', steps: [] });
  assert.deepEqual(
    facts.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.114', 'FG 1.008', 'ABV 13.9%'],
  );
  assert.deepEqual(facts.details, ['Started Mar 2, 2026 · Bottled Sep 20, 2026', 'From the recipe Bramble Melomel']);
  const text = shareText(facts, { notes: true, rating: true });
  assert.ok(text.includes('OG 1.114 → FG 1.008 · 13.9% ABV'));
  assert.ok(!text.includes('Rated'), 'no rating when the batch has none');

  const fermenting = batchFacts({ batch: { ...batch, status: 'primary' }, volume: '1 gal', og: 1.114, sg: 1.05, abv: 8.4, final: false, estimated: true, bottled: null, recipeName: null, steps: [] });
  assert.deepEqual(
    fermenting.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.114', 'Gravity 1.050', 'ABV so far ≈ 8.4%'],
  );
});

test('the image file is named after the recipe', () => {
  assert.equal(cardFileName('Bramble Melomel #2'), 'bramble-melomel-2-brewhive.png');
  assert.equal(cardFileName('Crème Brûlée Bochet'), 'creme-brulee-bochet-brewhive.png');
  assert.equal(cardFileName('###'), 'recipe-brewhive.png');
});
