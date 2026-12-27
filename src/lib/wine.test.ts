import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent } from '../db/types.ts';
import { acidChange, campdenTablets, fermaidKAndDap, freeSo2Needed, kmetaGrams, malolacticOf } from './wine.ts';

const GAL5 = 18.927;

test('sulfite: the free SO2 a pH needs, in K-meta and Campden', () => {
  // The usual tables: about 40 ppm for 0.8 molecular at pH 3.5, and 25 for 0.5.
  assert.equal(Math.round(freeSo2Needed(3.5, 0.8)), 40);
  assert.equal(Math.round(freeSo2Needed(3.5, 0.5)), 25);
  assert.ok(freeSo2Needed(3.8, 0.8) > 2 * freeSo2Needed(3.4, 0.8), 'a higher pH needs far more');
  // 50 ppm in 5 gallons: 1.6 g of K-meta, or 4 tablets of 0.44 g.
  assert.equal(kmetaGrams(50, GAL5).toFixed(1), '1.6');
  assert.equal(campdenTablets(kmetaGrams(50, GAL5)), 4);
  assert.equal(campdenTablets(0.05), 1, 'never less than a tablet');
  assert.equal(campdenTablets(0), 0, 'unless none is needed');
  assert.equal(kmetaGrams(-10, GAL5), 0, 'more than enough already');
});

test('acid: tartaric a gram for a gram, less malic, and bicarbonate to lower it', () => {
  assert.deepEqual(acidChange(5.5, 6.5, 10, 'tartaric'), { add: 'tartaric', grams: 10 });
  const malic = acidChange(5.5, 6.5, 10, 'malic');
  assert.equal(malic.add, 'malic');
  assert.equal(malic.grams.toFixed(2), '8.94');
  const down = acidChange(8.5, 7, 10, 'malic');
  assert.equal(down.add, 'bicarbonate');
  assert.equal(down.grams.toFixed(2), '10.05');
});

test('Fermaid K and DAP: Fermaid K to its limit, DAP for the rest, less what the juice has', () => {
  const full = fermaidKAndDap(1.095, GAL5, 'medium');
  assert.equal(Math.round(full.yan), 204);
  assert.equal(full.fermaidK.toFixed(1), '9.5', '0.5 g/L');
  assert.equal(full.dap.toFixed(1), '13.9');
  const tested = fermaidKAndDap(1.095, GAL5, 'medium', 120);
  assert.equal(tested.fermaidK.toFixed(1), '9.5');
  assert.equal(tested.dap.toFixed(1), '3.1');
  const little = fermaidKAndDap(1.095, GAL5, 'medium', 170);
  assert.ok(little.fermaidK > 0 && little.fermaidK < 9.4 && little.dap === 0, 'a small gap is all Fermaid K');
  assert.deepEqual(fermaidKAndDap(1.05, GAL5, 'low', 300), { yan: 0, fermaidK: 0, dap: 0 }, 'the juice has enough');
});

test('malolactic: its newest entry says where it stands', () => {
  const e = (date: string, mlf?: 'started' | 'finished', deletedAt: string | null = null) => ({ id: date, batchId: 'b', type: 'malolactic', date, value: null, note: '', mlf, deletedAt, createdAt: date, updatedAt: date }) as BatchEvent;
  assert.equal(malolacticOf([]), null);
  assert.equal(malolacticOf([e('2026-10-01T12:00')]), 'started');
  assert.equal(malolacticOf([e('2026-11-01T12:00', 'finished'), e('2026-10-01T12:00', 'started')]), 'finished');
  assert.equal(malolacticOf([e('2026-11-01T12:00', 'finished', '2026-11-02'), e('2026-10-01T12:00', 'started')]), 'started', 'a deleted entry says nothing');
});
