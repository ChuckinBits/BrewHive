import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, LibraryIngredient, StockEntry } from '../db/types.ts';
import { averageCost, fmtAmount, ledgerFor, needFor } from './stock.ts';

const item: LibraryIngredient = { id: 'goferm', name: 'Go-Ferm', category: 'nutrient', defaultUnit: 'g', notes: '', createdAt: '', updatedAt: '', deletedAt: null };
const batch = { id: 'b1', name: 'Bramble', deletedAt: null } as Batch;
let n = 0;
const buy = (date: string, quantity: number, unit: string, price: number | null): StockEntry => ({
  id: `s${++n}`, ingredientId: 'goferm', kind: 'purchase', date, quantity, unit, price, note: '', createdAt: `2026-01-01T00:00:0${n}Z`, updatedAt: '', deletedAt: null,
});
const count = (date: string, quantity: number, unit: string): StockEntry => ({ ...buy(date, quantity, unit, null), kind: 'count' });
const use = (date: string, quantity: string, unit: string, over: Partial<BatchEvent> = {}): BatchEvent =>
  ({ id: `e${++n}`, batchId: 'b1', type: 'ingredient', date, value: null, note: '', ingredient: 'Go-Ferm', ingredientId: 'goferm', quantity, unit, createdAt: '', updatedAt: '', deletedAt: null, ...over }) as BatchEvent;

test('untracked until a purchase or count', () => {
  const l = ledgerFor(item, [], [use('2026-10-02T10:00', '5', 'g')], [batch]);
  assert.equal(l.tracked, false);
  assert.equal(averageCost(l), null);
});

test('the Go-Ferm example: buy 3 oz at $10, use 2 oz, buy 3 oz at $12', () => {
  const entries = [buy('2026-10-02T09:00', 3, 'oz', 10), buy('2026-11-28T09:00', 3, 'oz', 12)];
  const used = use('2026-11-20T10:00', '2', 'oz');
  const l = ledgerFor(item, entries, [used], [batch]);
  assert.equal(l.unit, 'oz');
  assert.equal(l.onHand, 4);
  assert.equal(l.average!.toFixed(4), ((1 * (10 / 3) + 12) / 4).toFixed(4)); // $3.83
  assert.equal(l.lastPrice, 4);
  // The use is priced at the average then, $3.33 an ounce: $6.67.
  const row = l.rows.find((r) => r.kind === 'use')!;
  assert.equal(row.kind === 'use' && row.cost!.toFixed(2), '6.67');
  assert.equal(l.useCost.get(used.id)!.price.toFixed(4), (10 / 3).toFixed(4));
  assert.deepEqual(l.rows.map((r) => r.kind), ['purchase', 'use', 'purchase'], 'newest first');
});

test('units convert: bought by the pound, used by the ounce', () => {
  const l = ledgerFor({ ...item, defaultUnit: 'lb' }, [buy('2026-10-01T09:00', 2, 'lb', 20)], [use('2026-10-05T10:00', '8', 'oz')], [batch]);
  assert.equal(l.onHand, 1.5);
  assert.equal(l.average, 10);
});

test('a use that cannot convert is shown but not taken off', () => {
  const l = ledgerFor(item, [buy('2026-10-01T09:00', 2, 'lb', 20)], [use('2026-10-05T10:00', '1', 'cup')], [batch]);
  assert.equal(l.onHand, 2);
  const row = l.rows[0];
  assert.ok(row.kind === 'use' && !row.counted);
});

test('a count sets the amount; using more than you have stops at none', () => {
  const l = ledgerFor(item, [buy('2026-10-01T09:00', 10, 'g', 5), count('2026-10-10T09:00', 3, 'g')], [use('2026-10-12T10:00', '5', 'g')], [batch]);
  assert.equal(l.onHand, 0);
  assert.equal(l.status, 'out');
  assert.equal(l.average, 0.5, 'a count keeps the average');
});

test('uses before tracking began, in deleted batches, or removed, are left out', () => {
  const gone = { ...batch, id: 'b2', deletedAt: '2026-10-20' } as Batch;
  const l = ledgerFor(
    item,
    [buy('2026-10-01T09:00', 10, 'g', 5)],
    [use('2026-09-01T10:00', '4', 'g'), use('2026-10-02T10:00', '1', 'g', { batchId: 'b2' }), use('2026-10-03T10:00', '1', 'g', { deletedAt: 'x' })],
    [batch, gone],
  );
  assert.equal(l.onHand, 10);
});

test('a purchase after running out starts a fresh average', () => {
  const l = ledgerFor(item, [buy('2026-10-01T09:00', 2, 'oz', 2), buy('2026-10-09T09:00', 2, 'oz', 10)], [use('2026-10-05T10:00', '2', 'oz')], [batch]);
  assert.equal(l.average, 5);
});

test('low stock warns at or below the level, in any unit that converts', () => {
  const low = { ...item, lowStock: { quantity: 4, unit: 'oz' } };
  assert.equal(ledgerFor(low, [buy('2026-10-01T09:00', 1, 'lb', 8)], [], [batch]).status, 'ok');
  assert.equal(ledgerFor(low, [buy('2026-10-01T09:00', 0.25, 'lb', 8)], [], [batch]).status, 'low');
});

test('the same name counts for older entries with no link', () => {
  const l = ledgerFor(item, [buy('2026-10-01T09:00', 10, 'g', 5)], [use('2026-10-02T10:00', '2', 'g', { ingredientId: undefined, ingredient: 'go-ferm ' })], [batch]);
  assert.equal(l.onHand, 8);
});

test('needFor: enough, short by how much, or out', () => {
  const l = ledgerFor(item, [buy('2026-10-01T09:00', 10, 'lb', 50)], [], [batch]);
  assert.deepEqual(needFor(l, 12, 'lb'), { kind: 'short', short: 2 });
  assert.equal(needFor(l, 160, 'oz').kind, 'enough');
  assert.equal(needFor(l, 2, 'cup').kind, 'unknown');
  const out = ledgerFor(item, [count('2026-10-01T09:00', 0, 'lb')], [], [batch]);
  assert.equal(needFor(out, 1, 'lb').kind, 'out');
});

test('fmtAmount', () => {
  assert.equal(fmtAmount(12, 'lb'), '12 lb');
  assert.equal(fmtAmount(1, 'packet'), '1 packet');
  assert.equal(fmtAmount(3, 'packet'), '3 packets');
  assert.equal(fmtAmount(1.234, 'oz'), '1.23 oz');
});

test('after running out, stock still has a price; with only counts, none', () => {
  const out = ledgerFor(item, [buy('2026-10-02T09:00', 3, 'oz', 12)], [use('2026-10-03T10:00', '3', 'oz')], [batch]);
  assert.equal(out.onHand, 0);
  assert.deepEqual(averageCost(out), { price: 4, quantity: 1, unit: 'oz' });
  const counted = ledgerFor(item, [count('2026-10-02T09:00', 3, 'oz')], [], [batch]);
  assert.equal(averageCost(counted), null);
});

test('a batch line bought for that batch is not taken off stock', () => {
  const own = { ...batch, id: 'b2', ingredients: [{ id: 'l1', name: 'Go-Ferm', amount: '2 oz', notFromStock: true }] } as Batch;
  const entries = [buy('2026-10-02T09:00', 3, 'oz', 12)];
  const bought = use('2026-10-03T10:00', '2', 'oz', { batchId: 'b2', ingredientLineId: 'l1' });
  const fromStock = use('2026-10-04T10:00', '1', 'oz');
  const l = ledgerFor(item, entries, [bought, fromStock], [batch, own]);
  assert.equal(l.onHand, 2);
  assert.equal(l.rows.filter((r) => r.kind === 'use').length, 1);
});

test('an entry not taken from stock, such as an imported batch’s, leaves the stock as it is', () => {
  const entries = [buy('2026-10-02T09:00', 30, 'g', 10)];
  const l = ledgerFor(item, entries, [use('2026-10-05T10:00', '6', 'g', { notFromStock: true }), use('2026-10-06T10:00', '4', 'g')], [batch]);
  assert.equal(l.onHand, 26);
});
