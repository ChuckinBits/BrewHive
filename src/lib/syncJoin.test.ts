import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countOf } from './restorePlan.ts';
import { planJoin } from './syncJoin.ts';
import type { SyncRecord } from './syncMerge.ts';
import { cleanShared, sharedSettings, withShared, type SyncKey } from './syncScope.ts';
import type { Settings } from '../db/types.ts';

const batch = (id: string, at: number, more: object = {}): [SyncKey, SyncRecord] => [
  `batches/${id}`,
  { id, name: id, recipeId: null, beverageType: 'mead', style: '', startDate: '2026-12-01', status: 'primary', ingredients: [], notes: '', rating: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: `2026-12-24T10:0${at}:00.000Z`, deletedAt: null, ...more },
];
const names = (rows: { name: string }[]) => rows.map((r) => r.name);

test('what each device gets, and what’s on both', () => {
  const plan = planJoin(
    new Map([batch('Only here', 1), batch('Newer here', 3, { notes: 'x' }), batch('Newer there', 1), batch('Same', 1), batch('Gone', 1), batch('Sample', 1)]),
    new Map([batch('Only there', 1), batch('Newer here', 2), batch('Newer there', 2, { notes: 'y' }), batch('Same', 1), batch('Gone', 2, { deletedAt: '2026-12-24T10:02:00.000Z' })]),
    (key) => key === 'batches/Sample',
  );
  assert.deepEqual([names(plan.here), names(plan.there), names(plan.both).sort(), names(plan.deleted)], [['Only there'], ['Only here'], ['Newer here', 'Newer there'], ['Gone']]);
  assert.deepEqual([plan.counts.batches, plan.empty], [4, false]);
});

test('a device with nothing of its own, or nothing new, isn’t asked', () => {
  const there = new Map([batch('A', 1)]);
  assert.equal(planJoin(new Map([batch('Sample', 1)]), there, () => true).empty, true);
  assert.equal(planJoin(new Map([batch('A', 1)]), there, () => false).empty, true);
  assert.equal(countOf(planJoin(new Map(), there, () => false).here), 1);
});

test('shared settings: every one gets through as it was, and what makes no sense is left out', () => {
  const all: Settings = {
    ...{ id: 'app', units: 'metric', tempUnit: 'C', currency: 'EUR', mode: 'advanced', hideIngredientAdd: true, suggestReminders: false, photoQuality: 'sharp', shoppingLinks: false, vesselSort: 'size', shareName: 'Sam', shareBy: true },
    ...{ features: { costs: false }, ingredientCategories: [{ id: 'honey', label: 'Honey', icon: 'honey' }] },
    ...{ theme: 'dark', views: { batches: 'list' }, sorts: {}, welcomed: true },
  };
  const shared = sharedSettings(all);
  assert.deepEqual(cleanShared(shared), shared);
  assert.equal(Object.keys(shared).length, 14);
  assert.deepEqual(cleanShared({ units: 'cups', mode: 'simple', theme: 'dark', shoppingLinks: 'yes' }), { id: 'app', mode: 'simple' });
  const mine: Settings = { id: 'app', units: 'us', tempUnit: 'F', theme: 'light', views: {}, sorts: {}, shareName: 'Alex' };
  assert.deepEqual(withShared(mine, { id: 'app', units: 'metric', tempUnit: 'C' }), { id: 'app', theme: 'light', views: {}, sorts: {}, units: 'metric', tempUnit: 'C' });
});
