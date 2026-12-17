import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HONEY, SUGARS, fermentableOf, gravityAfterAdding, gravityAfterAddingAll, gravityFromSugar, poundsOf, sugarForGravity, sugarToRaise, waterFor, waterToLower } from './sugar.ts';

test('honey for a gravity: 1 gal at 1.105 takes 3 lb', () => {
  assert.equal(sugarForGravity(1, 1.105, HONEY).toFixed(2), '3.00');
  assert.equal(gravityFromSugar(1, 3, HONEY).toFixed(3), '1.105');
  // about 0.75 gal of water with it
  assert.equal(waterFor(1, 3, HONEY).toFixed(2), '0.75');
  assert.equal(sugarForGravity(5, 1.046, SUGARS.sugar).toFixed(1), '5.0');
});

test('raising a must: the honey adds volume too', () => {
  const r = sugarToRaise(1, 1.08, 1.1, HONEY);
  // 20 points over 1 gal, less the dilution of the honey's own volume
  assert.equal(r.pounds.toFixed(2), '0.75');
  assert.equal(gravityFromSugar(r.gallons, 80 / 35 + r.pounds, HONEY).toFixed(3), '1.100');
  assert.deepEqual(sugarToRaise(1, 1.1, 1.08, HONEY), { pounds: 0, gallons: 1 });
});

test('lowering a must with water', () => {
  const r = waterToLower(1, 1.12, 1.1);
  assert.equal(r.water.toFixed(2), '0.20');
  assert.equal(r.gallons.toFixed(2), '1.20');
});

test('which sugar an ingredient is', () => {
  assert.equal(fermentableOf({ name: 'Orange blossom honey', category: 'honey' }), HONEY);
  assert.equal(fermentableOf({ name: 'Cane sugar', category: 'sweetener' }), SUGARS.sugar);
  assert.equal(fermentableOf({ name: 'Maple syrup', category: 'sweetener' }), SUGARS.maple);
  assert.equal(fermentableOf({ name: 'Lactose', category: 'sweetener' }), null);
});

test('several sugars at once: 1 lb honey and 4 oz sugar in 1 gal at 1.000 comes to about 1.042', () => {
  assert.equal(gravityAfterAddingAll(1, 1.0, [{ pounds: 1, sugar: HONEY }, { pounds: 0.25, sugar: SUGARS.sugar }]).toFixed(3), '1.042');
  // One sugar is the same as adding it alone; none, or none with an amount, leaves the gravity as it was.
  assert.equal(gravityAfterAddingAll(1, 1.01, [{ pounds: 1, sugar: HONEY }]), gravityAfterAdding(1, 1.01, 1, HONEY));
  assert.equal(gravityAfterAddingAll(1, 1.01, []), 1.01);
  assert.equal(gravityAfterAddingAll(1, 1.01, [{ pounds: 0, sugar: HONEY }]), 1.01);
});

test('pounds of a sugar: by weight, or by volume for honey and maple syrup; granulated sugar by volume is unknown', () => {
  assert.equal(poundsOf(16, 'oz', SUGARS.sugar), 1);
  assert.equal(poundsOf(1, 'gal', SUGARS.maple), 11);
  assert.equal(poundsOf(16, 'fl oz', SUGARS.maple)?.toFixed(3), '1.375');
  assert.equal(poundsOf(1, 'cup', HONEY), 0.75);
  assert.equal(poundsOf(1, 'cup', SUGARS.sugar), null);
  assert.equal(poundsOf(1, 'packet', HONEY), null);
  assert.equal(poundsOf(0, 'lb', HONEY), null);
});
