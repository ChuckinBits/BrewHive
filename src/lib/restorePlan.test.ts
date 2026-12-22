import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRecord } from '../db/validate.ts';
import { countOf, planRestore, restoreAction, summarize, whatHappensToYours, type BackupRecord } from './restorePlan.ts';

const OLD = '2026-01-01T00:00:00.000Z';
const NEW = '2026-02-01T00:00:00.000Z';
const recipe = (id: string, more: object = {}) => ({ id, name: `Recipe ${id}`, beverageType: 'mead', style: '', ingredients: [], steps: [], createdAt: OLD, updatedAt: OLD, deletedAt: null, ...more }) as BackupRecord;
const batch = (id: string, name: string, more: object = {}) => ({ id, name, status: 'primary', startDate: '2026-01-01', createdAt: OLD, updatedAt: OLD, ...more }) as BackupRecord;
const entry = (id: string, batchId: string) => ({ id, batchId, type: 'note', date: '2026-01-05T09:00', value: null, note: '', createdAt: OLD, updatedAt: OLD }) as BackupRecord;

test('added, replaced, deleted and left as they are', () => {
  const plan = planRestore({
    recipes: {
      mine: [recipe('same'), recipe('older'), recipe('newer', { updatedAt: NEW }), recipe('gone')],
      incoming: [recipe('same'), recipe('older', { name: 'Renamed', updatedAt: NEW }), recipe('newer', { name: 'Stale' }), recipe('gone', { updatedAt: NEW, deletedAt: NEW }), recipe('extra')],
    },
  });
  assert.deepEqual(plan.added.map((r) => r.name), ['Recipe extra']);
  // By the name it has here, so a renamed copy can't hide what it replaces.
  assert.deepEqual(plan.replaced, [{ name: 'Recipe older', kind: 'recipe', count: 1, here: OLD, backup: NEW }]);
  assert.deepEqual(plan.deleted.map((r) => r.name), ['Recipe gone']);
  assert.equal(plan.kept, 2);
  assert.equal(plan.counts.recipes, 4);
  assert.equal(plan.freshDevice, false);
});

test('a newer copy with the same contents is not a change', () => {
  assert.equal(restoreAction('recipes', recipe('a', { updatedAt: NEW }), recipe('a')), 'keep');
  // Nor are details filled in while it was checked, or keys in another order.
  const stored = { updatedAt: OLD, name: 'Honey', id: 'i', createdAt: OLD, category: 'honey' } as BackupRecord;
  assert.equal(restoreAction('ingredients', cleanRecord('ingredients', { ...stored }) as BackupRecord, stored), 'keep');
});

test('deletions of things this device never had, or already deleted, are not listed', () => {
  const gone = { updatedAt: NEW, deletedAt: NEW };
  assert.equal(restoreAction('recipes', recipe('a', gone), undefined), 'none');
  assert.equal(restoreAction('recipes', recipe('a', gone), recipe('a', { deletedAt: OLD })), 'none');
  assert.equal(restoreAction('recipes', recipe('a', { updatedAt: NEW }), recipe('a', { deletedAt: OLD })), 'add');
});

test('timeline entries are counted together under their batch', () => {
  const plan = planRestore({ batches: { mine: [], incoming: [batch('b', 'Cherry Bochet')] }, events: { mine: [], incoming: [entry('1', 'b'), entry('2', 'b'), entry('3', 'b')] } });
  assert.deepEqual(plan.added.map((r) => [r.name, r.kind, r.count]), [['Cherry Bochet', 'batch', 1], ['3 timeline entries', 'Cherry Bochet', 3]]);
  assert.equal(countOf(plan.added), 4);
  assert.equal(summarize(plan.added), 'Cherry Bochet and 3 timeline entries');
});

test('untouched starter ingredients still make a fresh device; edited ones do not', () => {
  const honey = { id: 'starter-honey', name: 'Honey', category: 'honey', defaultUnit: 'lb', notes: '', createdAt: OLD, updatedAt: OLD } as BackupRecord;
  assert.equal(planRestore({ ingredients: { mine: [honey], incoming: [] } }).freshDevice, true);
  assert.equal(planRestore({ ingredients: { mine: [{ ...honey, updatedAt: NEW }], incoming: [] } }).freshDevice, false);
});

test('a long name is cut, and long lists are summed up', () => {
  const plan = planRestore({ recipes: { mine: [], incoming: [recipe('a', { name: 'x'.repeat(5000) }), recipe('b'), recipe('c'), recipe('d'), recipe('e')] } });
  assert.equal(plan.added[0].name.length, 80);
  assert.match(summarize(plan.added), /Recipe b, Recipe c and 2 more$/);
});

test('what happens to your batches and recipes, in words', () => {
  const newer = { updatedAt: NEW };
  const mine = { batches: [batch('b1', 'One'), batch('b2', 'Two')], recipes: [recipe('r1'), recipe('r2')] };
  const plan = (batches: BackupRecord[], recipes: BackupRecord[]) => planRestore({ batches: { mine: mine.batches, incoming: batches }, recipes: { mine: mine.recipes, incoming: recipes } });
  assert.equal(whatHappensToYours(plan([batch('b3', 'Three')], [])), 'This adds to what you have. None of your batches or recipes are replaced or deleted.');
  assert.equal(whatHappensToYours(plan([], [recipe('r1')])), 'None of your batches or recipes are replaced or deleted.');
  assert.equal(whatHappensToYours(plan([batch('b1', 'New', newer), batch('b3', 'Three')], [recipe('r1', { ...newer, deletedAt: NEW })])), 'This adds to what you have. 1 batch is replaced and 1 recipe is deleted. The other 1 batch and 1 recipe stay.');
  assert.equal(whatHappensToYours(plan([batch('b1', 'New', newer), batch('b2', 'New', newer)], [recipe('r1', { ...newer, name: 'New' }), recipe('r2', { ...newer, name: 'New' })])), '2 batches and 2 recipes are replaced.');
});
