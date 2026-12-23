import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent, IngredientLine } from '../db/types.ts';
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

const line = (name: string, amount: string, patch: Partial<IngredientLine> = {}): IngredientLine => ({ id: `l${++n}`, name, amount, ...patch });
const batch = (...ingredients: IngredientLine[]) => ({ startDate: '2026-12-01', ingredients });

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
const list = [line('Lalvin EC-1118', '1 packet'), line('fermaid o', '3 g, split in 2')];
const categoryOf = (ev: BatchEvent) => (ev.ingredient === 'Lalvin EC-1118' ? 'yeast' : undefined);

test('steps in order, without amounts or days; an addition made on several days says which', () => {
  assert.deepEqual(draftSteps(batch(...list), timeline, { notes: false, categoryOf }), [
    'Pitch Lalvin EC-1118.',
    'Add Fermaid O on days 2 and 4.',
    'Move to secondary.',
    'Rack.',
    'Stabilize (chemical).',
  ]);
});

test('with days: each step after day 1 starts with its day', () => {
  assert.deepEqual(draftSteps(batch(...list), timeline, { notes: false, days: true, categoryOf }), [
    'Pitch Lalvin EC-1118.',
    'Days 2 and 4: Add Fermaid O.',
    'Day 18: Move to secondary.',
    'Day 18: Rack.',
    'Day 20: Stabilize (chemical).',
  ]);
});

test('with notes: note entries become steps, and other notes go with their step', () => {
  const steps = draftSteps(batch(...list), timeline, { notes: true, categoryOf });
  assert.ok(steps.includes('Add Fermaid O on days 2 and 4 (day 2: with a little water).'), steps.join('\n'));
  assert.ok(steps.includes('Smells great.'));
  assert.ok(!steps.some((s) => s.includes('Jammy')), 'tastings stay out');
});

test('an empty timeline drafts nothing', () => {
  assert.deepEqual(draftSteps(batch(), [], { notes: true }), []);
});

test('additions made once on the same day are one step, with amounts only for those not on the list', () => {
  const must = [
    e('2026-12-01T08:00', { type: 'ingredient', ingredient: 'Clover honey', amount: '3 lb' }),
    e('2026-12-01T08:01', { type: 'ingredient', ingredient: 'Spring water', amount: '1 gal' }),
    e('2026-12-01T08:02', { type: 'ingredient', ingredient: 'Lalvin 71B', amount: '1 packet' }),
    e('2026-12-01T08:03', { type: 'ingredient', ingredient: 'Blackberries', amount: '2 lb, frozen' }),
  ];
  const opts = { notes: false, categoryOf: (ev: BatchEvent) => (ev.ingredient === 'Lalvin 71B' ? 'yeast' : undefined) };
  assert.deepEqual(draftSteps(batch(line('Clover honey', '3 lb'), line('Spring water', '1 gal')), must, opts), [
    'Add Clover honey, Spring water and Blackberries (2 lb, frozen).',
    'Pitch Lalvin 71B (1 packet).',
  ]);
  // The recipe's own list decides, when it won't match the batch's.
  assert.equal(draftSteps(batch(line('Clover honey', '3 lb')), must, { ...opts, listed: [line('Blackberries', '2 lb')] })[0], 'Add Clover honey (3 lb), Spring water (1 gal) and Blackberries.');
});

test('off the list, additions with different amounts still say their days', () => {
  const doses = [
    e('2026-12-02T08:00', { type: 'ingredient', ingredient: 'DAP', amount: '1 g' }),
    e('2026-12-04T08:00', { type: 'ingredient', ingredient: 'DAP', amount: '2 g' }),
  ];
  assert.deepEqual(draftSteps(batch(), doses, { notes: false }), ['Add DAP (1 g) on day 2.', 'Add DAP (2 g) on day 4.']);
});

test('the same ingredient in two stages is two steps, and so is racking twice', () => {
  const honey = line('Honey', '3 lb');
  const more = line('Honey', '6 oz', { stage: 'secondary' });
  const events = [
    e('2026-12-01T08:00', { type: 'ingredient', ingredient: 'Honey', amount: '3 lb', ingredientLineId: honey.id }),
    e('2026-12-20T08:00', { type: 'rack' }),
    e('2026-12-21T08:00', { type: 'ingredient', ingredient: 'Honey', amount: '6 oz', ingredientLineId: more.id }),
    e('2026-12-30T08:00', { type: 'rack' }),
  ];
  assert.deepEqual(draftSteps(batch(honey, more), events, { notes: false }), ['Add Honey.', 'Rack.', 'Add Honey.', 'Rack.']);
});
