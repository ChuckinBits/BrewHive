import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doseAmount, doseFromTotal, doseTotal, withDoseTotal } from './dose.ts';

test('a dose in mg/L comes to grams for the volume', () => {
  assert.equal(doseTotal('20', 3.785), '0.076', '20 mg/L in a gallon');
  assert.equal(doseTotal('20', 18.93), '0.38', 'in 5 gallons');
  assert.equal(doseTotal('200', 100), '20');
  assert.equal(doseTotal('20', null), '', 'no volume: no total yet');
  assert.equal(doseTotal('', 10), '');
});

test('and back, from a total', () => {
  assert.equal(doseFromTotal('0.076', 3.785), '20.1');
  assert.equal(doseFromTotal('2', 100), '20');
  assert.equal(doseFromTotal('1', null), '');
});

test('it reads as the dose and what it came to', () => {
  assert.equal(doseAmount({ quantity: '20', unit: 'mg/L' }, '0.076'), '20 mg/L (0.076 g)');
  assert.equal(doseAmount({ quantity: '20', unit: 'mg/L' }, ''), '20 mg/L');
});

test('a dosed line with no total gets one once there is a volume', () => {
  const line = { id: 'a', name: 'Nagardo', amount: '20 mg/L', quantity: '', unit: 'g', dose: { quantity: '20', unit: 'mg/L' as const } };
  assert.deepEqual(withDoseTotal(line, 18.93), { ...line, quantity: '0.38', amount: '20 mg/L (0.38 g)' });
  assert.equal(withDoseTotal(line, null), line);
  const done = { ...line, quantity: '0.5' };
  assert.equal(withDoseTotal(done, 18.93), done, 'a total already there stays');
});
