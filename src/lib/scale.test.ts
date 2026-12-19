import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtFactor, isYeast, scaleForVolume } from './scale.ts';

const line = (name: string, quantity: string, unit: string, extra = {}) => ({ id: name, name, amount: `${quantity} ${unit}`.trim(), quantity, unit, ...extra });

test('weights and volumes scale in proportion', () => {
  assert.equal(scaleForVolume(line('Honey', '3', 'lb'), 3, 11.36).line.amount, '9 lb');
  assert.equal(scaleForVolume(line('Fermaid-O', '2.5', 'g'), 3, 11.36).line.amount, '7.5 g');
  assert.equal(scaleForVolume(line('Water', '1', 'gal'), 0.5, 1.89).line.amount, '0.5 gal');
  assert.equal(scaleForVolume({ id: 'w', name: 'Spring water', quantity: '1', unit: 'gal', amount: '1 gal, topped up' }, 3, 11.36).line.amount, '3 gal, topped up', 'its note stays');
});

test('counted ones round up to whole ones', () => {
  assert.equal(scaleForVolume(line('Campden tablets', '1', ''), 2.5, 9.46).line.amount, '3');
  assert.equal(scaleForVolume(line('Campden tablets', '3', ''), 1 / 3, 3.79).line.amount, '1');
  assert.equal(scaleForVolume(line('Campden tablets', '1', ''), 0.5, 1.89).line.amount, '1', 'never less than one');
});

test('scaling again starts from the exact amount, so it does not drift', () => {
  const first = scaleForVolume(line('Honey', '1', 'lb'), 1 / 3, 1.26);
  assert.equal(first.line.amount, '0.33 lb');
  const back = scaleForVolume(first.line, 3, 3.79, first.exact!);
  assert.equal(back.line.amount, '1 lb');
});

test('a dose stays, and its total follows the volume', () => {
  const dosed = { ...line('Nagardo', '0.076', 'g'), dose: { quantity: '20', unit: 'mg/L' as const } };
  const r = scaleForVolume(dosed, 3, 11.36);
  assert.equal(r.line.amount, '20 mg/L (0.23 g)');
  assert.equal(r.exact, null);
});

test('an amount that is not a number stays', () => {
  const l = { id: 'a', name: 'Orange zest', amount: 'a handful' };
  assert.equal(scaleForVolume(l, 3, 11.36).line, l);
});

test('yeast is known by its category, or its name', () => {
  assert.equal(isYeast({ name: 'Lalvin 71B', ingredientId: 'y' }, [{ id: 'y', name: 'Lalvin 71B', category: 'yeast' }]), true);
  assert.equal(isYeast({ name: 'Honey', ingredientId: 'h' }, [{ id: 'h', name: 'Honey', category: 'honey' }]), false);
  assert.equal(isYeast({ name: 'Lalvin EC-1118' }, []), true);
  assert.equal(isYeast({ name: 'Yeast nutrient' }, [{ id: 'n', name: 'Yeast nutrient', category: 'nutrient' }]), false, 'a nutrient named for yeast is not yeast');
});

test('the factor reads short', () => {
  assert.equal(fmtFactor(3), '×3');
  assert.equal(fmtFactor(4 / 3), '×1.33');
});
