import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtBottleSize, packLedger, packagingEach, packLedgers } from './packaging.ts';
import type { Equipment, PackagingEntry } from '../db/types.ts';

const bottle = { id: 'b750', name: '750 ml wine bottles', kind: 'packaging', packaging: 'bottle', bottleSizeMl: 750, lowAt: 12, notes: '', createdAt: 'x', updatedAt: 'x', deletedAt: null } as Equipment;
let n = 0;
const e = (kind: PackagingEntry['kind'], date: string, quantity: number, extra: Partial<PackagingEntry> = {}): PackagingEntry =>
  ({ id: `e${++n}`, equipmentId: 'b750', kind, date, quantity, note: '', createdAt: `2026-01-01T00:00:0${n % 10}Z`, updatedAt: 'x', deletedAt: null, ...extra }) as PackagingEntry;
const none = new Set<string>();

test('the worked example: $12 for 12, $24 for 12, bottle 10, keep 1, $30 for 12', () => {
  const entries = [
    e('bought', '2026-10-02T09:00', 12, { price: 12 }),
    e('bought', '2026-11-12T09:00', 12, { price: 24 }),
    e('bottled', '2026-11-20T09:00', 10, { cellarEntryId: 'c1' }),
    e('returned', '2026-11-25T20:00', 1, { cellarEntryId: 'c1', pourId: 'p1' }),
  ];
  const mid = packLedger(bottle, entries, new Set(['c1']), new Set(['p1']));
  assert.equal(mid.count, 15);
  assert.equal(mid.average, 1.5, 'returns do not change the average');
  assert.equal(mid.lastPrice, 2);
  const after = packLedger(bottle, [...entries, e('bought', '2026-11-28T09:00', 12, { price: 30 })], new Set(['c1']), new Set(['p1']));
  assert.equal(after.count, 27);
  assert.equal(Math.round(after.average! * 100) / 100, 1.94);
  assert.equal(after.lastPrice, 2.5);
  assert.deepEqual(after.rows.map((r) => r.after), [27, 15, 14, 24, 12], 'newest first, with what was left after each');
});

test('free and saved bottles join at the average; losses and counts change only the count', () => {
  const entries = [e('bought', '2026-10-02T09:00', 10, { price: 15 }), e('added', '2026-10-03T09:00', 4, { note: 'store-bought wine' }), e('removed', '2026-10-04T09:00', 2, { reason: 'broken' })];
  const l = packLedger(bottle, entries, none, none);
  assert.equal(l.count, 12);
  assert.equal(l.average, 1.5);
  assert.equal(l.status, 'low', 'at its warning level of 12');
  const counted = packLedger(bottle, [...entries, e('counted', '2026-10-05T09:00', 20)], none, none);
  assert.equal(counted.count, 20);
  assert.equal(counted.status, 'ok');
});

test('free first: no price until one is bought; bottling more than you have stops at 0', () => {
  const l = packLedger(bottle, [e('added', '2026-10-01T09:00', 6), e('bottled', '2026-10-02T09:00', 10, { cellarEntryId: 'c1' })], new Set(['c1']), none);
  assert.equal(l.average, null);
  assert.equal(l.count, 0);
  assert.equal(l.status, 'out');
});

test('a deleted bottling or pour stops counting; no history means nothing to warn about', () => {
  const entries = [e('bought', '2026-10-02T09:00', 12, { price: 12 }), e('bottled', '2026-10-03T09:00', 10, { cellarEntryId: 'gone' }), e('returned', '2026-10-04T09:00', 1, { pourId: 'gone' })];
  assert.equal(packLedger(bottle, entries, none, none).count, 12);
  assert.equal(packLedger(bottle, [], none, none).status, 'none');
  const ledgers = packLedgers([bottle, { ...bottle, id: 'cork', name: '#9 corks', packaging: 'closure' }], [...entries, { ...e('bought', '2026-10-01T09:00', 30, { price: 6 }), equipmentId: 'cork' }], [], []);
  assert.deepEqual(packagingEach(ledgers, ['b750', 'cork']), { each: 1.2, unpriced: 0 });
  assert.deepEqual(packagingEach(ledgers, ['b750', 'nothing']), { each: 1, unpriced: 1 });
});

test('bottle sizes as they are usually named', () => {
  assert.equal(fmtBottleSize(750), '750 ml');
  assert.equal(fmtBottleSize(355), '12 oz');
  assert.equal(fmtBottleSize(473), '16 oz');
  assert.equal(fmtBottleSize(1500), '1.5 L');
  assert.equal(fmtBottleSize(375), '375 ml');
});
