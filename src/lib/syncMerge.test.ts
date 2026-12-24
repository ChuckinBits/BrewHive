import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Recipe } from '../db/types.ts';
import { mergeRecords, type SyncRecord } from './syncMerge.ts';
import { hasUnsavedChanges, saveAsNewVersion, snapshotOf, withVersions } from './versions.ts';

const T = (n: number) => `2026-12-24T10:0${n}:00.000Z`;
const base: SyncRecord = { id: 'b', name: 'Bramble', notes: '', targetFG: 1, volumeL: 4, volumeUnit: 'gal', ingredients: [{ id: '1', name: 'Honey', quantity: '3' }, { id: '2', name: 'Water', quantity: '1' }], createdAt: T(0), updatedAt: T(0), deletedAt: null };
const merge = (mine: object, theirs: object, from: SyncRecord | undefined = base) => mergeRecords('batches', from, { ...base, updatedAt: T(1), ...mine }, { ...base, updatedAt: T(2), ...theirs });

test('changes to different things are both kept', () => {
  const { record, clashes } = merge({ notes: 'Smells great' }, { targetFG: 1.01 });
  assert.deepEqual([record.notes, record.targetFG, record.updatedAt, clashes], ['Smells great', 1.01, T(2), []]);
});

test('the same thing on both: the newer one, and the other is reported', () => {
  assert.deepEqual(merge({ targetFG: 1.005 }, { targetFG: 1.01 }).clashes, [{ store: 'batches', id: 'b', field: 'targetFG', used: { targetFG: 1.01 }, other: { targetFG: 1.005 }, mine: false, usedAt: T(2), otherAt: T(1) }]);
  const mineNewer = merge({ targetFG: 1.005, updatedAt: T(3) }, { targetFG: 1.01 });
  assert.deepEqual([mineNewer.record.targetFG, mineNewer.clashes[0].other, mineNewer.clashes[0].mine], [1.005, { targetFG: 1.01 }, true]);
  assert.deepEqual(merge({ targetFG: 1.01 }, { targetFG: 1.01 }).clashes, []);
});

test('an amount and its unit come from the same device', () => {
  const { record } = merge({ volumeL: 5 }, { volumeUnit: 'L' });
  assert.deepEqual([record.volumeL, record.volumeUnit], [4, 'L']);
  const { clashes } = merge({ volumeL: 5 }, { volumeUnit: 'L' });
  assert.deepEqual(clashes.map((c) => [c.used, c.other]), [[{ volumeL: 4, volumeUnit: 'L' }, { volumeL: 5, volumeUnit: 'gal' }]]);
});

test('ingredients are merged one by one', () => {
  const [honey, water] = base.ingredients as object[];
  const more = { ...honey, quantity: '4' };
  const names = (r: SyncRecord) => (r.ingredients as { name: string; quantity: string }[]).map((i) => `${i.quantity} ${i.name}`).sort();
  assert.deepEqual(names(merge({ ingredients: [more, water] }, { ingredients: [honey, water, { id: '3', name: 'Yeast', quantity: '1' }] }).record), ['1 Water', '1 Yeast', '4 Honey']);
  assert.deepEqual(names(merge({ ingredients: [honey] }, { ingredients: [more, water] }).record), ['4 Honey']);
  // Taken off on one and changed on the other: it stays.
  assert.deepEqual(names(merge({ ingredients: [water] }, { ingredients: [more, water] }).record), ['1 Water', '4 Honey']);
});

test('deleted on one device: gone, unless the other changed it', () => {
  const gone = { deletedAt: T(1) };
  assert.equal(merge(gone, {}).record.deletedAt, T(1));
  assert.equal(merge({}, gone).record.deletedAt, T(1));
  for (const { record } of [merge(gone, { notes: 'Racked' }), merge({ notes: 'Racked' }, gone)]) assert.deepEqual([record.deletedAt, record.notes], [null, 'Racked']);
  assert.ok(merge(gone, { deletedAt: T(2) }).record.deletedAt);
});

test('brought back on one device: it’s back', () => {
  const deleted = { ...base, deletedAt: T(0) };
  assert.equal(merge({}, { deletedAt: T(0), notes: 'x' }, deleted).record.deletedAt, null);
  assert.equal(merge({ deletedAt: T(0) }, {}, deleted).record.deletedAt, null);
});

test('never synced before: the newer copy, whole', () => {
  assert.equal(mergeRecords('batches', undefined, { ...base, notes: 'old', updatedAt: T(1) }, { ...base, updatedAt: T(2) }).record.notes, '');
  assert.equal(mergeRecords('settings', undefined, { id: 'app', units: 'us' }, { id: 'app', units: 'metric' }).record.units, 'metric');
});

const recipe = { id: 'r', name: 'Traditional', ingredients: [], steps: ['Mix'], targetOG: 1.1, targetFG: 1, batchSizeL: 4, createdAt: T(0), updatedAt: T(0), deletedAt: null } as unknown as Recipe;
const rec = (r: Recipe, at: number) => ({ ...r, updatedAt: T(at) }) as unknown as SyncRecord;

for (const [what, start] of [['with versions', withVersions(recipe)], ['from before versions', recipe]] as const) {
  test(`a new version on both devices: both are kept, on a recipe ${what}`, () => {
    const mine = { ...saveAsNewVersion({ ...start, targetOG: 1.12 }, 'Stronger'), shortLinks: [{ secret: 's', version: 2 }] } as unknown as Recipe;
    const theirs = saveAsNewVersion({ ...start, steps: ['Mix', 'Wait'] }, 'Longer');
    // Whichever is newer, the one that synced second gets the next number.
    for (const at of [1, 3]) {
      const { record, renumbered } = mergeRecords('recipes', rec(start, 0), rec(mine, at), rec(theirs, 2));
      const r = record as unknown as Recipe;
      assert.deepEqual(r.versions!.map((v) => [v.number, v.name]), [[1, 'Original'], [2, 'Longer'], [3, 'Stronger']]);
      assert.deepEqual([r.currentVersion, r.targetOG, r.steps, [...renumbered], r.shortLinks![0].version], [3, 1.12, ['Mix'], [[2, 3]], 3]);
    }
  });
}

test('one version saved over on both: its fields are merged like the recipe’s', () => {
  const start = withVersions(recipe);
  const over = (change: Partial<Recipe>) => {
    const next = { ...start, ...change };
    return { ...next, versions: [{ ...start.versions![0], snapshot: snapshotOf(next) }] };
  };
  const { record, clashes } = mergeRecords('recipes', rec(start, 0), rec(over({ targetOG: 1.12 }), 1), rec(over({ steps: ['Mix', 'Wait'] }), 2));
  const r = record as unknown as Recipe;
  assert.deepEqual([r.targetOG, r.steps, hasUnsavedChanges(r), clashes], [1.12, ['Mix', 'Wait'], false, []]);
});

test('a new version on one, a new name on the other', () => {
  const start = withVersions(recipe);
  const { record, clashes } = mergeRecords('recipes', rec(start, 0), rec({ ...start, name: 'Trad' }, 1), rec(saveAsNewVersion({ ...start, targetOG: 1.12 }), 2));
  const r = record as unknown as Recipe;
  assert.deepEqual([r.name, r.currentVersion, r.targetOG, clashes], ['Trad', 2, 1.12, []]);
});
