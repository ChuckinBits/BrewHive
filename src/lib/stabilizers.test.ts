import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stabilizerOf, usualDose, usualHint, usualQuantity } from './stabilizers.ts';
import { HONEY, gravityAfterAdding } from './sugar.ts';

test('stabilizers are known by name', () => {
  assert.equal(stabilizerOf('Campden tablets'), 'campden');
  assert.equal(stabilizerOf('Potassium metabisulfite'), 'kmeta');
  assert.equal(stabilizerOf('K-meta'), 'kmeta');
  assert.equal(stabilizerOf('Potassium sorbate'), 'sorbate');
  assert.equal(stabilizerOf('Orange blossom honey'), null);
});

test('usual doses follow the batch size', () => {
  assert.deepEqual(usualDose('campden', 1), { quantity: 1, unit: '' });
  assert.deepEqual(usualDose('campden', 2.6), { quantity: 2, unit: '' });
  assert.deepEqual(usualDose('campden', 0.5), { quantity: 1, unit: '' }, 'never less than a tablet');
  assert.deepEqual(usualDose('campden', 5), { quantity: 4, unit: '' }, 'the same sulfite as the K-meta');
  assert.deepEqual(usualDose('kmeta', 1), { quantity: 0.3, unit: 'g' }, 'K-meta by weight');
  assert.deepEqual(usualDose('kmeta', 5), { quantity: 1.7, unit: 'g' });
  assert.deepEqual(usualDose('kmeta', 5, 'tsp'), { quantity: 0.25, unit: 'tsp' }, 'or in teaspoons, when that is how it is kept');
  assert.deepEqual(usualDose('sorbate', 1), { quantity: 0.5, unit: 'tsp' });
  assert.deepEqual(usualDose('sorbate', 3), { quantity: 1.5, unit: 'tsp' });
});

test('the starting amount is the usual dose only in its own unit', () => {
  assert.equal(usualQuantity('sorbate', 1, 'tsp'), '0.5');
  assert.equal(usualQuantity('sorbate', 1, 'g'), '', 'grams: left for you to fill in');
  assert.equal(usualQuantity('campden', 3, ''), '2');
  assert.equal(usualQuantity('kmeta', 1, 'g'), '0.3');
  assert.equal(usualQuantity('kmeta', 5, 'tsp'), '0.25');
  assert.equal(usualQuantity('campden', null, ''), '', 'no volume, no guess');
});

test('the hint says the usual dose', () => {
  assert.equal(usualHint('campden', 3, '3 gal'), 'Usual for 3 gal: 2 tablets.');
  assert.equal(usualHint('campden', 1, '1 gal'), 'Usual for 1 gal: 1 tablet.');
  assert.match(usualHint('sorbate', 1, '1 gal'), /^Usual for 1 gal: 0\.5 tsp\.$/);
  assert.equal(usualHint('kmeta', null, ''), 'Usually about 0.3 g a gallon (¼ tsp for 5 gallons).');
  assert.equal(usualHint('kmeta', 1, '1 gal'), 'Usual for 1 gal: 0.3 g.');
  assert.equal(usualHint('kmeta', 5, '5 gal', 'tsp'), 'Usual for 5 gal: 0.25 tsp.');
});

test('adding honey raises the gravity, spread over the larger volume', () => {
  // Half a pound of honey in a gallon at 1.000: about 17 points, a little less for the volume it adds.
  const sg = gravityAfterAdding(1, 1.0, 0.5, HONEY);
  assert.ok(sg > 1.016 && sg < 1.018, String(sg));
  assert.equal(gravityAfterAdding(1, 1.005, 0, HONEY), 1.005);
});
