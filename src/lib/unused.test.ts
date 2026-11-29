import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unusedIngredients } from './library.ts';
import type { Batch, BatchEvent, LibraryIngredient, Recipe, StockEntry } from '../db/types.ts';

const at = '2026-01-01T00:00:00Z';
const later = '2026-02-01T00:00:00Z';
const item = (id: string, name: string, extra: Partial<LibraryIngredient> = {}): LibraryIngredient =>
  ({ id, name, category: 'other', defaultUnit: 'g', notes: '', createdAt: at, updatedAt: at, deletedAt: null, ...extra }) as LibraryIngredient;
const none = { recipes: [] as Recipe[], batches: [] as Batch[], events: [] as BatchEvent[], stock: [] as StockEntry[] };
const ids = (list: LibraryIngredient[]) => list.map((i) => i.id).sort();

test('an untouched starter nobody uses is unused; one you added is always kept', () => {
  const library = [item('starter-a', 'Go-Ferm'), item('mine', 'My spice blend')];
  assert.deepEqual(ids(unusedIngredients(library, none)), ['starter-a']);
});

test('a price, a low-stock level, stock or any edit keeps a starter', () => {
  const library = [
    item('starter-price', 'A', { cost: { price: 1, quantity: 1, unit: 'g' } }),
    item('starter-low', 'B', { lowStock: { quantity: 1, unit: 'g' } }),
    item('starter-edited', 'C', { updatedAt: later }),
    item('starter-stock', 'D'),
    item('starter-gone', 'E', { deletedAt: later }),
    item('starter-plain', 'F'),
  ];
  const stock = [{ id: 's', ingredientId: 'starter-stock', kind: 'count', date: at, quantity: 0, unit: 'g', note: '', createdAt: at, updatedAt: at, deletedAt: null } as StockEntry];
  assert.deepEqual(ids(unusedIngredients(library, { ...none, stock })), ['starter-plain']);
});

test('a recipe, a batch (archived too) or a timeline entry keeps it, by link or by name; deleted ones do not', () => {
  const library = [item('starter-r', 'Honey'), item('starter-b', 'Oak cubes'), item('starter-e', 'Clove'), item('starter-x', 'Tannin')];
  const recipe = { id: 'r', ingredients: [{ id: 'l1', name: 'honey ', amount: '' }], deletedAt: null } as unknown as Recipe;
  const batch = { id: 'b', status: 'archived', ingredients: [{ id: 'l2', name: 'Cubes', amount: '', ingredientId: 'starter-b' }], deletedAt: null } as unknown as Batch;
  const gone = { id: 'g', ingredients: [{ id: 'l3', name: 'Tannin', amount: '' }], deletedAt: later } as unknown as Batch;
  const events = [{ id: 'e', batchId: 'b', type: 'ingredient', ingredient: 'Clove', date: at, deletedAt: null } as unknown as BatchEvent];
  assert.deepEqual(ids(unusedIngredients(library, { ...none, recipes: [recipe], batches: [batch, gone], events })), ['starter-x']);
});
