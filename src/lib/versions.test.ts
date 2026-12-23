import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, Recipe } from '../db/types.ts';
import {
  averageRating,
  batchesOfVersion,
  changeSummary,
  compareRows,
  copyOfVersion,
  currentNumber,
  currentOf,
  deleteVersion,
  diffSnapshots,
  discardChanges,
  hasUnsavedChanges,
  lockedBecause,
  markShared,
  pinVersion,
  recipeAt,
  renameVersion,
  restoreVersion,
  saveAsNewVersion,
  saveIntoCurrent,
  snapshotOf,
  versionLabel,
  versionLabelLong,
  versionsOf,
  withVersions,
} from './versions.ts';

const base = { createdAt: '2026-10-30T12:00:00.000Z', updatedAt: '', deletedAt: null };
const recipe = (patch: Partial<Recipe> = {}): Recipe => ({
  ...base,
  id: 'r1',
  name: 'Bramble Melomel',
  beverageType: 'mead',
  style: 'Melomel',
  batchSizeL: 3.785,
  targetOG: 1.115,
  targetFG: 1.01,
  ingredients: [
    { id: 'l1', name: 'Clover honey', amount: '3 lb', quantity: '3', unit: 'lb' },
    { id: 'l2', name: 'Blackberries', amount: '2 lb, frozen' },
  ],
  steps: ['Thaw the berries.', 'Pitch the yeast.'],
  icon: 'blackberry',
  color: '#4A2A5E',
  rating: 9,
  notes: '',
  ageFor: { amount: 6, unit: 'months' },
  isPublished: false,
  ...patch,
});
const batch = (id: string, version: number | undefined, patch: Partial<Batch> = {}): Batch => ({
  ...base,
  id,
  name: `Bramble Melomel ${id}`,
  recipeId: 'r1',
  ...(version != null ? { recipeVersion: version } : {}),
  beverageType: 'mead',
  style: 'Melomel',
  status: 'primary',
  startDate: '2026-11-01',
  volumeL: 3.785,
  og: 1.114,
  ingredients: [],
  icon: 'blackberry',
  color: '#4A2A5E',
  rating: null,
  notes: '',
  ...patch,
});
const gal = (l: number | null) => (l == null ? '–' : `${(l / 3.785).toFixed(0)} gal`);
const moreHoney = (r: Recipe): Recipe => ({ ...r, ingredients: r.ingredients.map((l) => (l.id === 'l1' ? { ...l, amount: '3.5 lb', quantity: '3.5' } : l)) });

test('a recipe from before versions is version 1, as it is, with nothing unsaved', () => {
  const r = recipe();
  assert.equal(versionsOf(r).length, 1);
  assert.equal(currentNumber(r), 1);
  assert.equal(versionLabel(currentOf(r)), 'v1');
  assert.equal(versionLabelLong(currentOf(r)), 'Version 1');
  assert.equal(hasUnsavedChanges(r), false);
  assert.deepEqual(withVersions(r).currentVersion, 1);
});

test('only what changes how it brews is a change: not the name, notes, rating or icon', () => {
  const r = withVersions(recipe());
  assert.equal(hasUnsavedChanges({ ...r, name: 'Bramble', notes: 'Lovely', rating: 7, icon: 'apple', coverPhotoId: 'p1' }), false);
  assert.equal(hasUnsavedChanges(moreHoney(r)), true);
  assert.equal(hasUnsavedChanges({ ...r, steps: [...r.steps, 'Age it.'] }), true);
  assert.equal(hasUnsavedChanges({ ...r, ageFor: { amount: 9, unit: 'months' } }), true);
  assert.equal(hasUnsavedChanges({ ...r, targetOG: 1.12 }), true);
  // New ids and spacing alone aren't changes.
  assert.equal(hasUnsavedChanges({ ...r, ingredients: r.ingredients.map((l) => ({ ...l, id: l.id + 'x' })), steps: r.steps.map((s) => ` ${s} `) }), false);
});

test('the change list: changed, added and removed, fields then ingredients then steps', () => {
  const a = snapshotOf(recipe());
  const b = snapshotOf({
    ...moreHoney(recipe()),
    ingredients: [...moreHoney(recipe()).ingredients.filter((l) => l.id !== 'l2'), { id: 'l3', name: 'Fermaid O', amount: '3 g, split in 2' }],
    ageFor: { amount: 9, unit: 'months' },
    steps: ['Thaw the berries.', 'Punch the cap down daily.', 'Pitch the yeast.'],
  });
  const changes = diffSnapshots(a, b, gal);
  assert.deepEqual(
    changes.map((c) => [c.kind, c.label]),
    [
      ['change', 'Age 6 → 9 months'],
      ['change', 'Clover honey 3 lb → 3.5 lb'],
      ['add', 'Fermaid O, 3 g, split in 2'],
      ['remove', 'Blackberries, 2 lb, frozen'],
      ['add', 'Step 2: Punch the cap down daily.'],
    ],
  );
  assert.equal(changeSummary(changes), 'Age 6 → 9 months · Clover honey 3 lb → 3.5 lb · Fermaid O added · 2 more');
  assert.deepEqual(diffSnapshots(a, a, gal), []);
});

test('a reworded step, and steps put in another order', () => {
  const a = snapshotOf(recipe());
  assert.deepEqual(diffSnapshots(a, { ...a, steps: ['Thaw the blackberries.', 'Pitch the yeast.'] }, gal), [{ kind: 'change', label: 'Step 1 reworded: Thaw the blackberries.' }]);
  assert.deepEqual(diffSnapshots(a, { ...a, steps: ['Pitch the yeast.', 'Thaw the berries.'] }, gal), [{ kind: 'change', label: 'Steps reordered' }]);
});

test('save to the current version, or as a new one; the first gets the name Original', () => {
  const r = moreHoney(withVersions(recipe()));
  const into = saveIntoCurrent(r);
  assert.equal(currentNumber(into), 1);
  assert.equal(versionsOf(into).length, 1);
  assert.equal(hasUnsavedChanges(into), false);
  assert.equal(versionsOf(into)[0].name, '', 'a lone version 1 has no name');

  const next = saveAsNewVersion(r, '  Sweeter  ');
  assert.equal(currentNumber(next), 2);
  assert.deepEqual(versionsOf(next).map(versionLabel), ['v1 · Original', 'v2 · Sweeter']);
  assert.equal(hasUnsavedChanges(next), false);
  assert.equal(versionsOf(next)[0].snapshot.ingredients[0].amount, '3 lb', 'version 1 keeps what it had');
  assert.equal(saveAsNewVersion(r, 'x'.repeat(50)).versions!.at(-1)!.name.length, 30);
});

test('a version given a name of its own keeps it when the next is saved', () => {
  const named = renameVersion(withVersions(recipe()), 1, 'Light');
  assert.equal(versionsOf(saveAsNewVersion(moreHoney(named)))[0].name, 'Light');
});

test('discard goes back to the current version', () => {
  const r = moreHoney(withVersions(recipe()));
  const back = discardChanges({ ...r, name: 'Renamed' });
  assert.equal(hasUnsavedChanges(back), false);
  assert.equal(back.ingredients[0].amount, '3 lb');
  assert.equal(back.name, 'Renamed', 'the name stays');
});

test('restore moves forward: a new version, a copy of the old one, and nothing is lost', () => {
  const two = saveAsNewVersion(moreHoney(withVersions(recipe())), 'Sweeter');
  const three = restoreVersion(two, 1);
  assert.equal(currentNumber(three), 3);
  assert.equal(versionsOf(three).length, 3);
  assert.equal(currentOf(three).note, 'Restored from v1');
  assert.equal(three.ingredients[0].amount, '3 lb');
  assert.equal(hasUnsavedChanges(three), false);
});

test('delete any version but the current one; numbers never change or come back', () => {
  let r = saveAsNewVersion(moreHoney(withVersions(recipe())));
  r = saveAsNewVersion({ ...r, targetOG: 1.12 });
  assert.equal(deleteVersion(r, 3), r, 'the current one stays');
  r = deleteVersion(r, 2);
  assert.deepEqual(versionsOf(r).map((v) => v.number), [1, 3]);
  r = saveAsNewVersion({ ...r, targetOG: 1.13 });
  assert.deepEqual(versionsOf(r).map((v) => v.number), [1, 3, 4]);
});

test('a version brewed from or shared can no longer take changes', () => {
  const r = withVersions(recipe());
  assert.equal(lockedBecause(r, []), null);
  assert.deepEqual(lockedBecause(r, [batch('b1', 1)])?.batches.map((b) => b.id), ['b1']);
  assert.equal(lockedBecause(r, [batch('b1', 1, { deletedAt: 'x' })]), null, 'a deleted batch does not count');
  assert.equal(lockedBecause(r, [batch('b1', undefined)])?.batches.length, 1, 'batches from before versions count as version 1');
  assert.equal(lockedBecause(r, [{ ...batch('b1', 1), recipeId: 'other' }]), null);
  assert.equal(lockedBecause(markShared(r, 1), [])?.shared, true);
});

test('pinning for a batch: nothing to save, save into the current version, or save a new one', () => {
  const r = withVersions(recipe());
  assert.deepEqual(pinVersion(r, []), { recipe: r, number: 1, changed: false });
  const free = pinVersion(moreHoney(r), []);
  assert.equal(free.number, 1);
  assert.equal(versionsOf(free.recipe).length, 1);
  const brewed = pinVersion(moreHoney(r), [batch('b1', 1)], 'Saved when Bramble Melomel #2 started');
  assert.equal(brewed.number, 2);
  assert.equal(currentOf(brewed.recipe).note, 'Saved when Bramble Melomel #2 started');
  assert.equal(hasUnsavedChanges(brewed.recipe), false);
});

test('a version as a recipe: for brewing, sharing or copying it', () => {
  const two = saveAsNewVersion(moreHoney(withVersions(recipe())), 'Sweeter');
  const one = recipeAt(two, 1);
  assert.equal(one.ingredients[0].amount, '3 lb');
  assert.equal(one.name, 'Bramble Melomel');
  two.shortLinks = [{ secret: 's', deleteCode: 'd', madeAt: '', contents: '' }];
  const copy = copyOfVersion(two, 2);
  assert.equal('shortLinks' in copy, false);
  assert.equal(copy.name, 'Bramble Melomel (Sweeter)');
  assert.deepEqual(copy.basedOn, { recipeId: 'r1', name: 'Bramble Melomel', version: 2, versionName: 'Sweeter' });
  assert.equal(copy.versions, undefined, 'the copy starts its own versions');
  assert.equal(copy.rating, null);
  assert.equal(copyOfVersion(two, 1).name, 'Bramble Melomel (Original)');
});

test('the batches of each version, and their average rating', () => {
  const r = saveAsNewVersion(moreHoney(withVersions(recipe())));
  const all = [batch('a', 1, { rating: 9 }), batch('b', 2, { rating: 7 }), batch('c', 2, { rating: 8 }), batch('d', 2)];
  assert.deepEqual(batchesOfVersion(r, 2, all).map((b) => b.id), ['b', 'c', 'd']);
  assert.equal(averageRating(batchesOfVersion(r, 2, all)), 7.5);
  assert.equal(averageRating([batch('d', 2)]), null);
});

test('compare: every row, with the differences marked', () => {
  const a = snapshotOf(recipe());
  const b = snapshotOf({ ...moreHoney(recipe()), ingredients: [...moreHoney(recipe()).ingredients, { id: 'l3', name: 'Fermaid O', amount: '3 g' }] });
  const rows = compareRows(a, b, gal);
  const diff = rows.filter((r) => !r.same).map((r) => [r.label, r.a, r.b]);
  assert.deepEqual(diff, [
    ['Clover honey', '3 lb', '3.5 lb'],
    ['Fermaid O', '–', '3 g'],
  ]);
  assert.ok(rows.some((r) => r.label === 'Step 2' && r.same));
  assert.ok(rows.some((r) => r.label === 'Age for' && r.a === '6 months'));
});

test('the batch a recipe was saved from does not lock version 1; a batch started from it does', () => {
  const r = withVersions(recipe({ createdAt: '2026-12-10T12:00:00.000Z' }));
  const source = batch('src', 1, { createdAt: '2026-11-01T12:00:00.000Z' });
  const legacySource = batch('old', undefined, { createdAt: '2026-11-02T12:00:00.000Z' });
  assert.equal(lockedBecause(r, [source, legacySource]), null);
  assert.equal(pinVersion(moreHoney(r), [source]).number, 1, 'changes go into version 1');
  assert.deepEqual(lockedBecause(r, [source, batch('new', 1, { createdAt: '2026-12-11T12:00:00.000Z' })])?.batches.map((b) => b.id), ['new']);
  assert.deepEqual(batchesOfVersion(r, 1, [source]).map((b) => b.id), ['src'], 'it is still listed under version 1');
});

test('step feeding counts as a change; recipes from before it do not show one', () => {
  const r = withVersions(recipe());
  delete r.versions![0].snapshot.fedPoints;
  assert.equal(hasUnsavedChanges(r), false);
  const fed = { ...r, fedPoints: 25 };
  assert.equal(hasUnsavedChanges(fed), true);
  assert.deepEqual(diffSnapshots(snapshotOf(r), snapshotOf(fed), String).map((c) => c.label), ['Step feeding none → +25 pts']);
  assert.equal(compareRows(snapshotOf(r), snapshotOf(fed), String).find((x) => x.label === 'Step feeding')?.b, '+25 pts');
});

test('an ingredient added more than once is compared whole', () => {
  const dose = (id: string, amount: string, stage?: 'secondary') => ({ id, name: 'Fermaid O', amount: `${amount} g`, quantity: amount, unit: 'g', ...(stage ? { stage } : {}) });
  const of = (...lines: ReturnType<typeof dose>[]) => snapshotOf(recipe({ ingredients: lines }));
  const a = of(dose('1', '0.9'), dose('2', '0.9'), dose('3', '0.9'));
  const b = of(dose('1', '0.9'), dose('2', '1.5'), dose('3', '0.9'));
  const changes = (x: typeof a, y: typeof a) => diffSnapshots(x, y, gal).map((c) => `${c.kind}: ${c.label}`);
  assert.deepEqual(changes(a, b), ['change: Fermaid O 2.7 g, in 3 additions of 0.9 g → 3.3 g, in 3 additions: 0.9 g, then 1.5 g, then 0.9 g']);
  assert.deepEqual(changes(a, of(dose('1', '0.9'))), ['change: Fermaid O 2.7 g, in 3 additions of 0.9 g → 0.9 g']);
  assert.deepEqual(changes(of(dose('1', '0.9')), of(dose('1', '0.9'), dose('2', '2', 'secondary'))), ['change: Fermaid O 0.9 g → 0.9 g; 2 g, in secondary']);
  assert.deepEqual(changes(of(), a), ['add: Fermaid O, 2.7 g, in 3 additions of 0.9 g']);
  assert.deepEqual(changes(a, a), []);
  const rows = compareRows(a, b, gal).filter((r) => r.label === 'Fermaid O');
  assert.deepEqual(rows, [{ label: 'Fermaid O', a: '2.7 g, in 3 additions of 0.9 g', b: '3.3 g, in 3 additions: 0.9 g, then 1.5 g, then 0.9 g', same: false }]);
});
