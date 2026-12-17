import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent, IngredientLine } from '../db/types.ts';
import { editParts, partsOf } from './additions.ts';

const base = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '', deletedAt: null };
const sweet: BatchEvent = { ...base, id: 'sweet', batchId: 'b', type: 'backsweeten', date: '2026-11-10T09:00', value: 1.015, note: '' };
const honey: BatchEvent = { ...base, id: 'honey', batchId: 'b', type: 'ingredient', date: '2026-11-10T09:00', value: null, note: 'Backsweetening', ingredient: 'Clover honey', amount: '', quantity: '1', unit: 'lb', ingredientId: 'clover', ingredientLineId: 'line', partOf: 'sweet' };
const line: IngredientLine = { id: 'line', name: 'Clover honey', amount: '', quantity: '1', unit: 'lb', ingredientId: 'clover', stage: 'secondary', cost: { price: 10, quantity: 1, unit: 'lb' } };
const opts = { date: '2026-11-11T08:00', note: 'Backsweetening' };

const sugar: BatchEvent = { ...honey, id: 'sugar', createdAt: '2026-11-02T00:00:00Z', ingredient: 'Table sugar', quantity: '4', unit: 'oz', ingredientId: 'table', ingredientLineId: 'line2' };
const line2: IngredientLine = { ...line, id: 'line2', name: 'Table sugar', quantity: '4', unit: 'oz', ingredientId: 'table' };
const v = (name: string, quantity: string, unit: string, ingredientId?: string) => ({ name, amount: '', quantity, unit, ingredientId });

test("an entry's additions: oldest first, removed ones left out", () => {
  assert.deepEqual(partsOf(sweet, [sugar, sweet, honey]).map((e) => e.id), ['honey', 'sugar']);
  assert.deepEqual(partsOf(sweet, [sweet, { ...honey, deletedAt: '2026-11-12' }]), []);
  assert.deepEqual(partsOf(null, [honey]), []);
});

test('nothing logged and nothing picked: nothing changes', () => {
  assert.deepEqual(editParts([], [{ value: null }], [line], opts), { add: [], update: [], remove: [] });
});

test('picked on an entry that had none, or on a line added next to one it had: added', () => {
  const two = v('Table sugar', '4', 'oz', 'table');
  assert.deepEqual(editParts([], [{ value: v('Clover honey', '1', 'lb', 'clover') }, { value: two }], [], opts).add.map((a) => a.name), ['Clover honey', 'Table sugar']);
  const change = editParts([honey], [{ partId: 'honey', value: v('Clover honey', '1', 'lb', 'clover') }, { value: two }], [line], opts);
  assert.deepEqual(change.add, [two]);
  assert.deepEqual(change.update.map((u) => u.entry.id), ['honey']);
  assert.deepEqual(change.remove, []);
});

test('changed: the part and its line take the new amount, the part the entry date; same ingredient keeps its price', () => {
  const change = editParts([honey], [{ partId: 'honey', value: v('Clover honey', '2', 'lb', 'clover') }], [line], opts);
  const [u] = change.update;
  assert.equal(u.entry.id, 'honey');
  assert.equal(u.entry.quantity, '2');
  assert.equal(u.entry.date, opts.date);
  assert.equal(u.entry.partOf, 'sweet');
  assert.equal(u.line?.id, 'line');
  assert.equal(u.line?.quantity, '2');
  assert.equal(u.line?.stage, 'secondary');
  assert.deepEqual(u.line?.cost, line.cost);
});

test('changed to another ingredient: the line drops its old price', () => {
  const [u] = editParts([honey], [{ partId: 'honey', value: v('Table sugar', '1', 'lb', 'table') }], [line], opts).update;
  assert.ok(u.line?.name === 'Table sugar' && u.line.cost === undefined);
});

test('changed, with its line already off the batch: only the part is updated', () => {
  const [u] = editParts([honey], [{ partId: 'honey', value: v('Clover honey', '2', 'lb') }], [], opts).update;
  assert.equal(u.line, null);
});

test('cleared, or its line removed: the part and its line come off; the others stay', () => {
  assert.deepEqual(editParts([honey], [{ partId: 'honey', value: null }], [line], opts).remove, [{ entry: honey, lineId: 'line' }]);
  const change = editParts([honey, sugar], [{ partId: 'sugar', value: v('Table sugar', '4', 'oz', 'table') }], [line, line2], opts);
  assert.deepEqual(change.remove, [{ entry: honey, lineId: 'line' }]);
  assert.deepEqual(change.update.map((u) => u.entry.id), ['sugar']);
  assert.deepEqual(editParts([honey], [], [], opts).remove, [{ entry: honey, lineId: null }]);
});
