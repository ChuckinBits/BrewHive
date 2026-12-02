import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abvAfterSpirit, primingGrams, residualCO2, spiritToAdd, sweetnessOf } from './finishing.ts';

test('fortifying: the Pearson square', () => {
  // 4 L at 12%, brandy at 40%, to 18%: 4 × 6 ÷ 22 ≈ 1.09 L
  const r = spiritToAdd(4, 12, 40, 18)!;
  assert.equal(r.spirit.toFixed(2), '1.09');
  assert.equal(abvAfterSpirit(4, 12, r.spirit, 40).toFixed(1), '18.0');
  assert.equal(spiritToAdd(4, 12, 15, 18), null);
  assert.equal(spiritToAdd(4, 18, 40, 12), null);
});

test('priming: what fermentation left behind counts', () => {
  assert.equal(residualCO2(68).toFixed(2), '0.86');
  // 3.79 L to 2.75 volumes at 68 °F with table sugar: about 28.6 g
  assert.equal(Math.round(primingGrams(3.79, 2.75, 68, 'Table sugar')!), 29);
  assert.ok(primingGrams(3.79, 2.75, 68, 'Honey')! > primingGrams(3.79, 2.75, 68, 'Table sugar')!);
  assert.equal(primingGrams(3.79, 2.75, 68, 'Other'), null);
});

test('sweetness by gravity', () => {
  assert.equal(sweetnessOf(1.0), 'Dry');
  assert.equal(sweetnessOf(1.012), 'Semi-sweet');
  assert.equal(sweetnessOf(1.02), 'Sweet');
  assert.equal(sweetnessOf(1.04), 'Dessert');
});
