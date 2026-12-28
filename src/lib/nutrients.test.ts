import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, IngredientLine } from '../db/types.ts';
import { addHours, dosesDue, doseText, doseWhen, doseWith, dosesOf, fermaidOGrams, goFerm, nextDose, sugarBreak, yanTarget } from './nutrients.ts';

test('TOSNA 3.0: Fermaid-O from the Brix, volume and nitrogen need', () => {
  // 1.100 is about 23.8 °Brix: 1 gal at medium is 23.8 × 10 × 1 × 0.9 ÷ 50 ≈ 4.3 g
  assert.equal(fermaidOGrams(1.1, 1, 'medium').toFixed(1), '4.3');
  assert.equal(fermaidOGrams(1.1, 5, 'low').toFixed(1), '17.8');
  assert.equal(Math.round(yanTarget(1.1, 'high')), 297);
  assert.equal(sugarBreak(1.12).toFixed(3), '1.080');
  assert.deepEqual(goFerm(5), { grams: 6.25, waterMl: 125 });
});

test('adding hours to a local time', () => {
  assert.equal(addHours('2026-11-30T18:00', 24), '2026-12-01T18:00');
  assert.equal(addHours('2026-11-30T18:00', 24 * 7), '2026-12-07T18:00');
});

const line = (id: string): IngredientLine => ({ id, name: 'Fermaid O', amount: '1 g', quantity: '1', unit: 'g' });
const batch = (status: Batch['status'] = 'primary'): Batch =>
  ({ id: 'b', name: 'B', status, ingredients: ['d1', 'd2', 'd3', 'd4'].map(line), nutrientPlan: { pitchedAt: '2026-11-30T18:00', og: 1.12, need: 'medium', lineIds: ['d1', 'd2', 'd3', 'd4'] } }) as Batch;
const ev = (e: Partial<BatchEvent>) => ({ id: Math.random().toString(), batchId: 'b', note: '', value: null, ...e }) as BatchEvent;

test('doses: logged, due and upcoming', () => {
  const logged = [ev({ type: 'ingredient', ingredientLineId: 'd1', date: '2026-12-01T19:00' })];
  const d = dosesOf(batch(), logged, '2026-12-02T20:00');
  assert.deepEqual(d.map((x) => x.state), ['logged', 'due', 'upcoming', 'upcoming']);
  assert.equal(d[1].dueAt, '2026-12-02T18:00');
  assert.equal(d[3].dueAt, '2026-12-07T18:00');
  assert.equal(dosesDue(batch(), logged, '2026-12-02T20:00'), 1);
  assert.equal(dosesDue(batch('bottled'), logged, '2026-12-02T20:00'), 0);
});

test('the last dose comes at the 1/3 sugar break, if before day 7', () => {
  const t = [ev({ type: 'gravity', value: 1.085, date: '2026-12-03T09:00' }), ev({ type: 'gravity', value: 1.079, date: '2026-12-04T09:00' })];
  const d = dosesOf(batch(), t, '2026-12-04T10:00');
  assert.equal(d[3].dueAt, '2026-12-04T09:00');
  assert.equal(d[3].state, 'due');
});

test('Go-Ferm in the schedule: due at pitching', () => {
  const b = batch();
  const withGoFerm = { ...b, ingredients: [...b.ingredients, { ...line('gf'), name: 'Go-Ferm' }], nutrientPlan: { ...b.nutrientPlan!, goFermLineId: 'gf' } } as Batch;
  const d = dosesOf(withGoFerm, [], '2026-11-30T19:00');
  assert.equal(d[0].index, -1);
  assert.equal(d[0].dueAt, '2026-11-30T18:00');
  assert.deepEqual(d.map((x) => x.state), ['due', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
});

test('the next dose: one at a time, the earliest not logged', () => {
  const at = (now: string, logged: string[], b = batch()) => nextDose(b, dosesOf(b, logged.map((id) => ev({ type: 'ingredient', ingredientLineId: id, date: '2026-12-01T19:00' })), now))?.line.id ?? null;
  assert.equal(at('2026-12-01T10:00', []), 'd1', 'before it is due too');
  assert.equal(at('2026-12-05T10:00', []), 'd1', 'three due: the first');
  assert.equal(at('2026-12-05T10:00', ['d1']), 'd2');
  assert.equal(at('2026-12-05T10:00', ['d2']), 'd1', 'one skipped comes first');
  assert.equal(at('2026-12-05T10:00', ['d1', 'd2', 'd3', 'd4']), null);
  assert.equal(at('2026-12-05T10:00', [], batch('bottled')), null);
});

test('when a dose is due, or went in', () => {
  const t = [ev({ type: 'ingredient', ingredientLineId: 'd1', date: '2026-12-01T19:00' })];
  const said = dosesOf(batch(), t, '2026-12-02T20:00').map(doseWhen);
  assert.match(said[0], /^Added Dec 1/);
  assert.match(said[1], /^Due Dec 2/);
  assert.match(said[2], /^Dec 3/);
  assert.match(said[3], /^At 1\.080 or below, or Dec 7/);
  const reached = dosesOf(batch(), [ev({ type: 'gravity', value: 1.079, date: '2026-12-04T09:00' })], '2026-12-04T10:00');
  assert.equal(doseWhen(reached[3]), 'Due: 1.079 reached the 1/3 sugar break');
});

test('Fermaid K and DAP: two doses of two parts, each logged on its own', () => {
  const b = { ...batch(), ingredients: [{ ...line('k1'), name: 'Fermaid K' }, { ...line('k2'), name: 'Fermaid K' }, { ...line('p1'), name: 'DAP' }, { ...line('p2'), name: 'DAP' }], nutrientPlan: { ...batch().nutrientPlan!, lineIds: ['k1', 'k2'], mix: 'kdap', dapLineIds: ['p1', 'p2'] } } as Batch;
  const log = (id: string) => ev({ type: 'ingredient', ingredientLineId: id, date: '2026-12-01T19:00' });
  const d = dosesOf(b, [], '2026-12-01T20:00');
  assert.deepEqual(d.map((x) => [x.state, x.dueAt]), [['due', '2026-12-01T18:00'], ['upcoming', '2026-12-07T18:00']]);
  assert.equal(doseText(d[0]), '1 g Fermaid K and 1 g DAP');
  assert.equal(doseWith(d, 'p2'), d[1]);
  const half = dosesOf(b, [log('k1')], '2026-12-01T20:00')[0];
  assert.deepEqual([half.state, half.line.id, doseText(half)], ['due', 'p1', '1 g DAP'], 'the DAP is still to go in');
  assert.equal(dosesOf(b, [log('k1'), log('p1')], '2026-12-01T20:00')[0].state, 'logged');
  assert.equal(dosesOf(b, [ev({ type: 'gravity', value: 1.079, date: '2026-12-03T09:00' })], '2026-12-03T10:00')[1].state, 'due', 'at the 1/3 sugar break');
  assert.equal(dosesOf({ ...b, ingredients: b.ingredients.slice(1) }, [], '2026-12-01T20:00')[0].line.id, 'p1', 'with its Fermaid K taken off the list');
});
