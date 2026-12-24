import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Recipe } from '../db/types.ts';
import { clashName, clashText, withOther } from './syncClash.ts';
import type { Clash } from './syncMerge.ts';
import { hasUnsavedChanges, withVersions } from './versions.ts';

const clash = (used: object, other: object, more: Partial<Clash> = {}): Clash => ({ store: 'batches', id: 'b', field: Object.keys(used)[0], used: { ...used }, other: { ...other }, mine: true, ...more });
const text = (c: Clash) => Object.values(clashText(c));

test('a clash in words', () => {
  assert.deepEqual(text(clash({ targetFG: 1.01 }, { targetFG: 1.005 })), ['Target FG', '1.010', '1.005']);
  assert.deepEqual(text(clash({ volumeL: 3.7854, volumeUnit: 'gal' }, { volumeL: 5, volumeUnit: 'L' })), ['Volume', '1 gal', '5 L']);
  assert.deepEqual(text(clash({ notes: '' }, { notes: 'Hazy' })), ['Notes', 'Nothing', 'Hazy']);
  assert.deepEqual(text(clash({ startDate: '2026-12-24' }, { startDate: '2026-12-20' }))[0], 'Start date');
  assert.deepEqual(text(clash({ id: '1', name: 'Honey', quantity: '3', unit: 'lb' }, { id: '1', name: 'Honey', quantity: '4', unit: 'lb' }, { field: 'ingredients', item: '1' })), ['Ingredient', 'Honey, 3 lb', 'Honey, 4 lb']);
  assert.equal(clashName(clash({ notes: 'a' }, { notes: 'b' }), { name: 'Bramble' }), 'Bramble');
  assert.equal(clashName(clash({ note: 'a' }, { note: 'b' }, { store: 'events' }), {}), 'A timeline entry');
});

test('using the other one, unless it changed again since', () => {
  const c = clash({ targetFG: 1.01 }, { targetFG: 1.005 });
  assert.deepEqual(withOther(c, { id: 'b', targetFG: 1.01, notes: 'x' }), { id: 'b', targetFG: 1.005, notes: 'x' });
  assert.equal(withOther(c, { id: 'b', targetFG: 1.02 }), null);
  const item = clash({ id: '1', name: 'Honey', quantity: '3' }, { id: '1', name: 'Honey', quantity: '4' }, { field: 'ingredients', item: '1' });
  assert.deepEqual(withOther(item, { ingredients: [{ id: '0' }, { id: '1', name: 'Honey', quantity: '3' }] }), { ingredients: [{ id: '0' }, { id: '1', name: 'Honey', quantity: '4' }] });
});

test('in a recipe, its version goes along', () => {
  const recipe = withVersions({ id: 'r', name: 'Trad', ingredients: [], steps: [], targetOG: 1.1, targetFG: 1.01, batchSizeL: 4 } as unknown as Recipe);
  const next = withOther(clash({ targetFG: 1.01 }, { targetFG: 1.005 }, { store: 'recipes' }), recipe)!;
  assert.deepEqual([next.targetFG, hasUnsavedChanges(next)], [1.005, false]);
});
