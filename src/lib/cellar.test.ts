import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, CellarEntry, Pour } from '../db/types.ts';
import { inCellarFilter, pourTitle, shouldAskToArchive, shouldResetArchivePrompt, suggestNames, usedNames } from './cellar.ts';

const batch = (patch: Partial<Batch> = {}) => ({ id: 'b1', status: 'bottled', ...patch }) as Batch;
const entry = (count: number, batchId: string | null = 'b1') => ({ id: Math.random().toString(), batchId, count }) as CellarEntry;

test('asks once every entry from a bottled batch is empty', () => {
  assert.equal(shouldAskToArchive(batch(), [entry(0)]), true);
  assert.equal(shouldAskToArchive(batch(), [entry(0), entry(2)]), false, 'a second size still has bottles');
  assert.equal(shouldAskToArchive(batch(), [entry(0), entry(0), entry(3, 'other')]), true, 'other batches do not count');
});

test('does not ask for other statuses, after Not now, or without a batch', () => {
  assert.equal(shouldAskToArchive(batch({ status: 'archived' }), [entry(0)]), false);
  assert.equal(shouldAskToArchive(batch({ status: 'aging' }), [entry(0)]), false);
  assert.equal(shouldAskToArchive(batch({ archivePromptDismissed: true }), [entry(0)]), false);
  assert.equal(shouldAskToArchive(null, [entry(0, null)]), false);
  assert.equal(shouldAskToArchive(batch(), []), false, 'no cellar entries at all');
});

test('Not now resets once bottles come back', () => {
  assert.equal(shouldResetArchivePrompt(batch({ archivePromptDismissed: true }), [entry(1)]), true);
  assert.equal(shouldResetArchivePrompt(batch({ archivePromptDismissed: true }), [entry(0)]), false);
  assert.equal(shouldResetArchivePrompt(batch(), [entry(1)]), false);
});

test('cellar filters', () => {
  assert.equal(inCellarFilter(entry(2), 'in'), true);
  assert.equal(inCellarFilter(entry(0), 'in'), false);
  assert.equal(inCellarFilter(entry(0), 'empty'), true);
  assert.equal(inCellarFilter(entry(0), 'all'), true);
});

const gift = (givenTo: string | undefined, date: string, type: Pour['type'] = 'gifted') => ({ id: Math.random().toString(), type, givenTo, date, createdAt: `${date}T12:00:00Z`, count: 1 }) as Pour;

test('gift names: the latest first, each person once, only from gifts', () => {
  const pours = [gift('sam', '2026-10-01'), gift('Priya', '2026-11-01'), gift('Sam ', '2026-12-01'), gift(undefined, '2026-12-02'), gift('  ', '2026-12-03'), gift('Judge', '2026-12-04', 'competition')];
  assert.deepEqual(usedNames(pours, 'givenTo'), ['Sam', 'Priya']);
  assert.deepEqual(usedNames([], 'givenTo'), []);
  assert.deepEqual(usedNames([{ ...pours[0], type: 'competition', competition: 'County fair' }], 'competition'), ['County fair']);
});

test('gift name suggestions follow what is typed', () => {
  const names = ['Sam', 'Priya', 'The neighbors'];
  assert.deepEqual(suggestNames(names, ''), names);
  assert.deepEqual(suggestNames(names, 'NEIGH'), ['The neighbors']);
  assert.deepEqual(suggestNames(names, 'sam'), names, 'a whole name keeps the others in reach');
  assert.deepEqual(suggestNames(names, 'Zed'), []);
  assert.equal(suggestNames(names, '', 2).length, 2);
});

test('pour titles name who a gift went to, and the competition', () => {
  assert.equal(pourTitle({ type: 'gifted', count: 1, givenTo: 'Sam' }), 'Gifted 1 bottle to Sam');
  assert.equal(pourTitle({ type: 'gifted', count: 2 }), 'Gifted 2 bottles');
  assert.equal(pourTitle({ type: 'drank', count: 1, givenTo: 'Sam' }), 'Drank 1 bottle');
  assert.equal(pourTitle({ type: 'competition', count: 2, competition: 'County fair' }), 'Entered 2 bottles in County fair');
  assert.equal(pourTitle({ type: 'competition', count: 1 }), 'Competition 1 bottle');
});
