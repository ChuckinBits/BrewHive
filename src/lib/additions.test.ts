import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent, IngredientLine } from '../db/types.ts';
import { editPart, singlePart } from './additions.ts';

const base = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '', deletedAt: null };
const sweet: BatchEvent = { ...base, id: 'sweet', batchId: 'b', type: 'backsweeten', date: '2026-11-10T09:00', value: 1.015, note: '' };
const honey: BatchEvent = { ...base, id: 'honey', batchId: 'b', type: 'ingredient', date: '2026-11-10T09:00', value: null, note: 'Backsweetening', ingredient: 'Clover honey', amount: '', quantity: '1', unit: 'lb', ingredientId: 'clover', ingredientLineId: 'line', partOf: 'sweet' };
const line: IngredientLine = { id: 'line', name: 'Clover honey', amount: '', quantity: '1', unit: 'lb', ingredientId: 'clover', stage: 'secondary', cost: { price: 10, quantity: 1, unit: 'lb' } };
const opts = { date: '2026-11-11T08:00', note: 'Backsweetening' };

test("an entry's one addition is found; none, or more than one, gives null", () => {
  assert.equal(singlePart(sweet, [sweet, honey])?.id, 'honey');
  assert.equal(singlePart(sweet, [sweet]), null);
  assert.equal(singlePart(sweet, [sweet, honey, { ...honey, id: 'sugar' }]), null);
  assert.equal(singlePart(sweet, [sweet, { ...honey, deletedAt: '2026-11-12' }]), null);
  assert.equal(singlePart(null, [honey]), null);
});

test('nothing logged and nothing picked: nothing changes', () => {
  assert.deepEqual(editPart(null, null, [line], opts), { kind: 'none' });
});

test('picked on an entry that had none: added', () => {
  const value = { name: 'Clover honey', amount: '', quantity: '2', unit: 'lb', ingredientId: 'clover' };
  assert.deepEqual(editPart(null, value, [line], opts), { kind: 'add', value });
});

test('changed: the part and its line take the new amount, the part the entry date; same ingredient keeps its price', () => {
  const change = editPart(honey, { name: 'Clover honey', amount: '', quantity: '2', unit: 'lb', ingredientId: 'clover' }, [line], opts);
  assert.equal(change.kind, 'update');
  if (change.kind !== 'update') return;
  assert.equal(change.entry.id, 'honey');
  assert.equal(change.entry.quantity, '2');
  assert.equal(change.entry.date, opts.date);
  assert.equal(change.entry.partOf, 'sweet');
  assert.equal(change.line?.id, 'line');
  assert.equal(change.line?.quantity, '2');
  assert.equal(change.line?.stage, 'secondary');
  assert.deepEqual(change.line?.cost, line.cost);
});

test('changed to another ingredient: the line drops its old price', () => {
  const change = editPart(honey, { name: 'Table sugar', amount: '', quantity: '1', unit: 'lb', ingredientId: 'sugar' }, [line], opts);
  assert.ok(change.kind === 'update' && change.line?.name === 'Table sugar' && change.line.cost === undefined);
});

test('changed, with its line already off the batch: only the part is updated', () => {
  const change = editPart(honey, { name: 'Clover honey', amount: '', quantity: '2', unit: 'lb' }, [], opts);
  assert.ok(change.kind === 'update' && change.line === null);
});

test('cleared: the part and its line come off', () => {
  assert.deepEqual(editPart(honey, null, [line], opts), { kind: 'remove', entry: honey, lineId: 'line' });
  assert.deepEqual(editPart(honey, null, [], opts), { kind: 'remove', entry: honey, lineId: null });
});
