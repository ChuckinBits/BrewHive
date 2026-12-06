import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent } from '../db/types.ts';
import { tourItems, type TourData } from './tour.ts';

const start = '2026-12-06T10:00:00.000Z';
const before = '2026-12-01T10:00:00.000Z';
const after = '2026-12-06T11:00:00.000Z';
const batch = (id: string, name: string, extra: Partial<Batch> = {}) => ({ id, name, createdAt: before, deletedAt: null, ...extra }) as Batch;
const event = (over: Partial<BatchEvent>) => ({ id: Math.random().toString(), batchId: 'b1', createdAt: after, deletedAt: null, ...over }) as BatchEvent;
const empty: TourData = { startedAt: start, seen: [], batches: [batch('b1', 'Strawberry Sunrise'), batch('b2', 'Winter Spice'), batch('b3', 'Orange Blossom Traditional', { nutrientPlan: { lineIds: ['dose-1'] } as Batch['nutrientPlan'] })], events: [], photos: [], reminders: [], cellar: [], stock: [] };

test('six steps in Simple, eight with nutrient schedules and stock', () => {
  assert.deepEqual(tourItems(empty, { nutrients: false, stock: false }).map((i) => i.id), ['open', 'reading', 'primary', 'photo', 'reminder', 'bottle']);
  assert.equal(tourItems(empty, { nutrients: true, stock: true }).length, 8);
  assert.ok(tourItems(empty, { nutrients: true, stock: true }).every((i) => !i.done));
  assert.equal(tourItems(empty, { nutrients: false, stock: false })[0].to, '/batches/b1');
});

test("each step is done by doing it, after the checklist started", () => {
  const d: TourData = {
    ...empty,
    seen: ['open'],
    events: [
      event({ type: 'gravity' }),
      event({ type: 'gravity', createdAt: before }),
      event({ type: 'status', toStatus: 'primary' }),
      event({ type: 'ingredient', ingredientLineId: 'dose-1', batchId: 'b3' }),
    ],
    photos: [{ id: 'p', createdAt: after, deletedAt: null, bytes: 100 } as TourData['photos'][number]],
    reminders: [{ id: 'r', createdAt: before, deletedAt: null } as TourData['reminders'][number]],
  };
  const done = Object.fromEntries(tourItems(d, { nutrients: true, stock: true }).map((i) => [i.id, i.done]));
  assert.deepEqual(done, { open: true, reading: true, primary: true, photo: true, reminder: false, bottle: false, dose: true, stock: false });
});
