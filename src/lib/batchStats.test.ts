import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, BatchStatus } from '../db/types.ts';
import { batchStats, stageTotals } from './batchStats.ts';

const base = { createdAt: '', updatedAt: '', deletedAt: null };
const TODAY = '2026-06-30';

const batch = (patch: Partial<Batch> = {}): Batch => ({
  ...base,
  id: 'b1',
  name: 'Test',
  recipeId: null,
  beverageType: 'mead',
  style: '',
  status: 'aging',
  startDate: '2026-03-02',
  volumeL: null,
  og: 1.1,
  ingredients: [],
  icon: 'traditional',
  color: '#E8A33A',
  rating: null,
  notes: '',
  ...patch,
});

let n = 0;
const entry = (type: BatchEvent['type'], date: string, patch: Partial<BatchEvent> = {}): BatchEvent => ({ ...base, id: `e${++n}`, batchId: 'b1', type, date, value: null, note: '', ...patch }) as BatchEvent;
const move = (date: string, fromStatus: BatchStatus | undefined, toStatus: BatchStatus) => entry('status', date, { fromStatus, toStatus });
const spans = (b: Batch, events: BatchEvent[]) => batchStats(b, events, TODAY)!.spans.map((s) => [s.stage, s.days, s.to, s.missing].filter((v) => v !== undefined));

test('days in each stage, the last one still going', () => {
  const events = [move('2026-04-01T18:00', 'primary', 'secondary'), move('2026-05-01T09:00', 'secondary', 'aging')];
  assert.deepEqual(spans(batch(), events), [['primary', 30, '2026-04-01'], ['secondary', 30, '2026-05-01'], ['aging', 60, null]]);
  const s = batchStats(batch(), events, TODAY)!;
  assert.equal(s.days, 120);
  assert.equal(s.until, 'today');
  assert.equal(s.bottledDays, null);
});

test('bottled: start to bottles stops at the first bottling, and time in bottles goes on', () => {
  const events = [move('2026-04-01T18:00', 'primary', 'secondary'), move('2026-05-01T09:00', 'secondary', 'bottled'), move('2026-05-03T09:00', 'bottled', 'bottled')];
  const s = batchStats(batch({ status: 'bottled' }), events, TODAY)!;
  assert.deepEqual(s.spans.map((x) => x.days), [30, 30]);
  assert.deepEqual([s.days, s.until, s.bottledDays], [60, 'bottled', 60]);
  // Archiving a bottled batch changes none of it.
  const archived = batchStats(batch({ status: 'archived', statusBeforeArchive: 'bottled' }), [...events, move('2026-06-01T09:00', 'bottled', 'archived')], TODAY)!;
  assert.deepEqual([archived.days, archived.until, archived.bottledDays], [60, 'bottled', 60]);
});

test('archived before bottling: it stops there, and unarchiving carries on', () => {
  const events = [move('2026-04-01T18:00', 'primary', 'secondary'), move('2026-05-01T09:00', 'secondary', 'archived')];
  const s = batchStats(batch({ status: 'archived', statusBeforeArchive: 'secondary' }), events, TODAY)!;
  assert.deepEqual([s.spans.map((x) => x.days), s.days, s.until], [[30, 30], 60, 'archived']);
  const back = [...events, move('2026-05-10T09:00', 'archived', 'secondary')];
  assert.deepEqual(spans(batch({ status: 'secondary' }), back), [['primary', 30, '2026-04-01'], ['secondary', 90, null]]);
  // Unarchived with no history: not taken for the day it was bottled.
  assert.deepEqual(spans(batch({ status: 'bottled' }), [move('2026-05-10T09:00', 'archived', 'bottled')]), [['primary', 120, '2026-06-30', 'secondary']]);
});

test('a stage gone back to adds up', () => {
  const events = [move('2026-04-01T18:00', 'primary', 'secondary'), move('2026-04-11T18:00', 'secondary', 'aging'), move('2026-04-21T18:00', 'aging', 'secondary'), move('2026-05-01T18:00', 'secondary', 'aging')];
  const s = batchStats(batch(), events, TODAY)!;
  assert.deepEqual(s.spans.map((x) => x.days), [30, 10, 10, 10, 60]);
  assert.deepEqual(stageTotals(s.spans).map((r) => [r.stage, r.days, r.times]), [['primary', 30, 1], ['secondary', 20, 2], ['aging', 70, 2]]);
});

test('missing stage changes are said, not guessed', () => {
  // Nothing logged, in Aging.
  assert.deepEqual(spans(batch(), []), [['primary', 120, null, 'secondary']]);
  // Bottled from Aging, with nothing on how it got there.
  const bottled = move('2026-05-01T09:00', 'aging', 'bottled');
  assert.deepEqual(spans(batch({ status: 'bottled' }), [bottled]), [['primary', 60, '2026-05-01', 'secondary']]);
  // Logged as Bottled from the start.
  assert.deepEqual(spans(batch({ status: 'bottled' }), [move('2026-05-01T09:00', 'bottled', 'bottled')]), [['primary', 60, '2026-05-01', 'secondary']]);
  // Secondary filled in: the move to Aging is still missing; then that too.
  const secondary = move('2026-04-01T09:00', 'primary', 'secondary');
  assert.deepEqual(spans(batch({ status: 'bottled' }), [secondary, bottled]), [['primary', 30, '2026-04-01'], ['secondary', 30, '2026-05-01', 'aging']]);
  const aging = move('2026-04-11T09:00', 'secondary', 'aging');
  assert.deepEqual(spans(batch({ status: 'bottled' }), [secondary, aging, bottled]), [['primary', 30, '2026-04-01'], ['secondary', 10, '2026-04-11'], ['aging', 20, '2026-05-01']]);
  // Skipping a stage is fine: nothing is missing.
  assert.deepEqual(spans(batch(), [move('2026-04-01T09:00', 'primary', 'aging')]), [['primary', 30, '2026-04-01'], ['aging', 90, null]]);
});

test('planned and future batches have none, and entries dated ahead wait', () => {
  assert.equal(batchStats(batch({ status: 'planned' }), [], TODAY), null);
  assert.equal(batchStats(batch({ startDate: '2026-07-04' }), [], TODAY), null);
  assert.deepEqual(spans(batch({ status: 'primary' }), [move('2026-07-04T09:00', 'primary', 'secondary')]), [['primary', 120, null]]);
  assert.deepEqual(spans(batch({ status: 'primary', startDate: TODAY }), []), [['primary', 0, null]]);
});

test('a split batch stops at the split', () => {
  const s = batchStats(batch({ status: 'split', statusBeforeSplit: 'secondary', splitAt: '2026-04-11T18:00' }), [move('2026-04-01T09:00', 'primary', 'secondary'), move('2026-04-11T18:00', 'secondary', 'split')], TODAY)!;
  assert.deepEqual([s.spans.map((x) => x.days), s.days, s.until], [[30, 10], 40, 'split']);
});

test('days to FG, average and fastest rate, and racking', () => {
  const b = batch({ startDate: '2026-03-10' });
  const og = entry('gravity', '2026-03-10T12:00', { value: 1.1, og: true });
  const first = entry('gravity', '2026-03-20T12:00', { value: 1.03 });
  const final = entry('gravity', '2026-03-30T12:00', { value: 1.0, final: true });
  const s = batchStats(b, [og, first, final, entry('rack', '2026-04-01T12:00'), entry('rack', '2026-05-01T12:00'), entry('gravity', '2026-06-01T12:00', { value: 1.0 })], TODAY)!;
  assert.equal(s.daysToFG, 20);
  // The reading after the final one doesn't slow the average.
  assert.ok(Math.abs(s.averageRate! - 5) < 0.01, String(s.averageRate));
  assert.ok(Math.abs(s.fastestRate! - 7) < 0.01, String(s.fastestRate));
  assert.deepEqual([s.rackings, s.lastRacked], [2, '2026-05-01']);
  // One stretch only: the average is the rate now, so it isn't said twice.
  const early = batchStats(batch({ startDate: '2026-03-10', status: 'primary' }), [og, first], TODAY)!;
  assert.deepEqual([early.averageRate, early.fastestRate, early.daysToFG], [null, null, null]);
});

test('sugar fed partway counts in the average, and readings hours apart are not the fastest', () => {
  const b = batch({ startDate: '2026-03-10', status: 'primary' });
  const events = [
    entry('gravity', '2026-03-10T12:00', { value: 1.1, og: true }),
    entry('gravity', '2026-03-20T12:00', { value: 1.05 }),
    entry('gravity', '2026-03-20T14:00', { value: 1.047 }),
    entry('feeding', '2026-03-20T15:00', { value: 1.067 }),
    entry('gravity', '2026-03-30T12:00', { value: 1.02 }),
  ];
  const s = batchStats(b, events, TODAY)!;
  // 50 + 3 + 47 points over 20 days.
  assert.ok(Math.abs(s.averageRate! - 5) < 0.01, String(s.averageRate));
  assert.ok(s.fastestRate! < 5.1, String(s.fastestRate));
});
