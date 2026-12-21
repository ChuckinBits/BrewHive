import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent } from '../db/types.ts';
import { draftSteps } from './draftSteps.ts';

let n = 0;
const e = (date: string, patch: Partial<BatchEvent>): BatchEvent => ({
  id: `e${++n}`,
  createdAt: `2026-12-01T00:00:0${n % 10}.000Z`,
  updatedAt: '',
  deletedAt: null,
  batchId: 'b1',
  type: 'note',
  date,
  value: null,
  note: '',
  ...patch,
});

const timeline = [
  e('2026-12-01T09:00', { type: 'gravity', value: 1.114, og: true }),
  e('2026-12-01T09:05', { type: 'ingredient', ingredient: 'Lalvin EC-1118', amount: '1 packet' }),
  e('2026-12-02T08:00', { type: 'ingredient', ingredient: 'Fermaid O', amount: '1.5 g', note: 'with a little water' }),
  e('2026-12-03T08:00', { type: 'note', note: 'Smells great' }),
  e('2026-12-04T08:00', { type: 'ingredient', ingredient: 'Fermaid O', amount: '1.5 g' }),
  e('2026-12-05T08:00', { type: 'temperature', value: 20 }),
  e('2026-12-18T08:00', { type: 'status', toStatus: 'secondary', fromStatus: 'primary' }),
  e('2026-12-18T08:01', { type: 'rack' }),
  e('2026-12-20T08:00', { type: 'stabilize', method: 'Chemical' }),
  e('2026-12-21T08:00', { type: 'tasting', note: 'Jammy' }),
  e('2026-12-22T08:00', { type: 'ingredient', ingredient: 'Old honey', deletedAt: 'x' }),
];
const categoryOf = (ev: BatchEvent) => (ev.ingredient === 'Lalvin EC-1118' ? 'yeast' : undefined);

test('steps from the timeline, in order, by day: readings and tastings left out', () => {
  assert.deepEqual(draftSteps({ startDate: '2026-12-01' }, timeline, { notes: false, categoryOf }), [
    'Day 1: Pitch Lalvin EC-1118, 1 packet.',
    'Days 2 and 4: Add Fermaid O, 1.5 g.',
    'Day 18: Move to secondary.',
    'Day 18: Rack.',
    'Day 20: Stabilize (chemical).',
  ]);
});

test('with notes: note entries become steps, and other notes go with their step', () => {
  const steps = draftSteps({ startDate: '2026-12-01' }, timeline, { notes: true, categoryOf });
  assert.ok(steps.includes('Day 2: Add Fermaid O, 1.5 g (with a little water).'), steps.join('\n'));
  assert.ok(steps.includes('Day 4: Add Fermaid O, 1.5 g.'));
  assert.ok(steps.includes('Day 3: Smells great.'));
  assert.ok(!steps.some((s) => s.includes('Jammy')), 'tastings stay out');
});

test('an empty timeline drafts nothing', () => {
  assert.deepEqual(draftSteps({ startDate: '2026-12-01' }, [], { notes: true }), []);
});

test('additions made once on the same day are one step', () => {
  const must = [
    e('2026-12-01T08:00', { type: 'ingredient', ingredient: 'Clover honey', amount: '3 lb' }),
    e('2026-12-01T08:01', { type: 'ingredient', ingredient: 'Spring water', amount: '1 gal' }),
    e('2026-12-01T08:02', { type: 'ingredient', ingredient: 'Lalvin 71B', amount: '1 packet' }),
    e('2026-12-01T08:03', { type: 'ingredient', ingredient: 'Blackberries', amount: '2 lb, frozen' }),
  ];
  assert.deepEqual(draftSteps({ startDate: '2026-12-01' }, must, { notes: false, categoryOf: (ev) => (ev.ingredient === 'Lalvin 71B' ? 'yeast' : undefined) }), [
    'Day 1: Add Clover honey (3 lb), Spring water (1 gal) and Blackberries (2 lb, frozen).',
    'Day 1: Pitch Lalvin 71B, 1 packet.',
  ]);
});
