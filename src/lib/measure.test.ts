import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measuresFor, smallVolumeMeasures, smallWeightMeasures, volumeMeasures, weightMeasures } from './measure.ts';

test('weights cycle from pounds through ounces, grams and cups', () => {
  const g = 3 * 453.59237 + 5.5 * 28.349523125;
  assert.deepEqual(measuresFor(weightMeasures(true, 'Honey'), g).map((m) => m.show(g)), ['3.34 lb', '3 lb 5.5 oz', '53.5 oz', '1517 g', '1.52 kg', '4.46 cups']);
  // a little honey: tablespoons, not cups
  assert.deepEqual(measuresFor(weightMeasures(true, 'Honey'), 60).map((m) => m.id), ['lb', 'lboz', 'oz', 'g', 'kg', 'tbsp']);
  assert.equal(weightMeasures(false)[0].show(1500), '1.5 kg');
  assert.equal(weightMeasures(true)[1].show(5 * 28.349523125), '5 oz');
  assert.equal(weightMeasures(true)[1].show(2 * 453.59237), '2 lb');
});

test('small weights: grams, ounces, spoons', () => {
  assert.deepEqual(measuresFor(smallWeightMeasures('Table sugar'), 25).map((m) => m.show(25)), ['25 g', '0.9 oz', '6 tsp', '2 tbsp']);
  assert.deepEqual(measuresFor(smallWeightMeasures('Table sugar'), 100).map((m) => m.show(100)), ['100 g', '3.5 oz', '8 tbsp', '0.5 cups']);
  assert.deepEqual(smallWeightMeasures('Other').map((m) => m.id), ['g', 'oz']);
});

test('volumes', () => {
  assert.deepEqual(volumeMeasures(true).map((m) => m.show(3.785411784)), ['1 gal', '4 qt', '3.79 L']);
  assert.deepEqual(smallVolumeMeasures(true).map((m) => m.show(1.0352)), ['35 fl oz', '4.38 cups', '1035 mL', '1.04 L']);
});
