import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoCalc, betterSize, bottlingError, bottlingMoment, bottlingNote, lineBottleMl, loggedWithBottling, newLine, suggestCount, totalMl, type BottleLine } from './bottling.ts';

const GAL = 3785.41;
const line = (count: string, size: string, unit: BottleLine['unit'] = 'ml', container = ''): BottleLine => ({ id: count + size, count, size, unit, container, countTyped: true });

test('default count from the batch volume, rounded down', () => {
  assert.equal(suggestCount(GAL, 750), 5);
  assert.equal(suggestCount(2 * GAL, 750), 10);
  assert.equal(suggestCount(null, 750), 5);
  assert.equal(suggestCount(GAL, 375), 10);
  assert.equal(suggestCount(1500, 750), 2, 'exact fits are not lost to rounding');
});

test('units convert to mL (US cup, pint and quart)', () => {
  assert.equal(Math.round(lineBottleMl(line('1', '1', 'pint'))!), 473);
  assert.equal(Math.round(lineBottleMl(line('1', '1', 'quart'))!), 946);
  assert.equal(Math.round(lineBottleMl(line('1', '1', 'cup'))!), 237);
  assert.equal(Math.round(lineBottleMl(line('1', '12', 'floz'))!), 355);
  assert.equal(lineBottleMl(line('1', '1.5', 'l')), 1500);
  assert.equal(lineBottleMl(line('1', 'abc')), null);
});

test('several sizes: total, note and the next suggestion', () => {
  const lines = [line('2', '750'), line('3', '500'), line('2', '375')];
  assert.equal(totalMl(lines), 3750);
  assert.equal(bottlingNote(lines), '2 × 750 mL, 3 × 500 mL, 2 × 375 mL');
  assert.equal(newLine(GAL, [line('3', '750')]).count, '2', '1 gal minus 3 × 750 mL leaves room for 2 more');
  assert.equal(bottlingNote([line('1', '1890', 'other', 'Growler'), line('6', '12', 'floz')]), '1 × Growler (1.89 L), 6 × 12 fl oz');
});

test('validation', () => {
  assert.equal(bottlingError([line('2', '750')]), null);
  assert.match(bottlingError([line('0', '750')])!, /how many/);
  assert.match(bottlingError([line('2', '')])!, /size/);
  assert.match(bottlingError([line('2', '1000', 'other')])!, /container/);
});

test('auto-calculate: closest to the volume without going over, the edited size kept', () => {
  const gal = 3785.41;
  const counts = (ls: BottleLine[]) => ls.map((l) => l.count).join(',');
  const a = line('0', '750'), b = line('2', '375');
  assert.equal(counts(autoCalc([a], gal, null).lines), '5');
  // 2 × 375 mL entered: the 750s go from 5 to 4
  assert.equal(counts(autoCalc([{ ...a, count: '5' }, b], gal, b.id).lines), '4,2');
  // a tie (4 × 750 + 2 × 375 or 5 × 750 + 0): the counts change least
  const c = line('0', '500');
  assert.equal(counts(autoCalc([{ ...a, count: '4' }, b, c], gal, c.id).lines), '4,2,0');
  // more than the batch holds: over, and nothing else changes
  const r = autoCalc([{ ...a, count: '12' }, b], gal, a.id);
  assert.equal(r.over, true);
  assert.equal(counts(r.lines), '12,2');
  assert.equal(autoCalc([a], gal, null).leftover, 35);
});

test('a tip when another size would leave clearly less behind', () => {
  const five = 4732; // 1.25 gal: 6 × 750 leaves 232 mL
  const tip = betterSize([line('6', '750')], five, null, [375, 473]);
  assert.equal(tip?.ml, 473);
  assert.equal(tip!.lines.map((l) => l.count).join(','), '5,2'); // 10 × 16 oz leaves 2 mL, but 5 × 750 and 2 × 16 oz (36 mL) changes less
  assert.ok(tip!.leftover < 100);
  assert.equal(betterSize([line('5', '750')], 3785.41, null, [375]), null);
});

test('a count typed in that fills the batch to a hair over leaves the other sizes at 0, never below', () => {
  const gal = 3785.411784; // 4 quarts are 3785.412 mL
  const quarts = line('4', '1', 'quart');
  const [b, c] = [line('1', '375'), line('2', '500')];
  const one = autoCalc([quarts, b], gal, quarts.id);
  assert.equal(one.over, false);
  assert.equal(one.leftover, 0);
  assert.deepEqual(one.lines.map((l) => l.count), ['4', '0']);
  assert.deepEqual(autoCalc([quarts, b, c], gal, quarts.id).lines.map((l) => l.count), ['4', '0', '0']);
});

test('what a tip compares with is in whole mL, also when the only size has its count typed in', () => {
  const half = 1892.704; // half a gallon: 2 × 750 leaves 392.704 mL
  const only = line('2', '750');
  assert.equal(betterSize([only], half, null, [])?.was, 393);
  const typed = betterSize([only], half, only.id, []);
  assert.equal(typed?.was, 393);
  assert.equal(typed!.lines[0].count, '2', 'the count typed in stays');
});

test('a bottling goes on the timeline on the day bottled, after what else is on that day', () => {
  const now = '2026-12-25T10:30';
  const others = [{ date: '2026-12-10T20:15' }, { date: '2026-12-10T22:00', deletedAt: 'x' }, { date: '2026-12-12T23:00' }];
  assert.equal(bottlingMoment('2026-12-25', now, others), now, 'today: now');
  assert.equal(bottlingMoment('', now, others), now, 'no date: now');
  assert.equal(bottlingMoment('2026-12-11', now, others), '2026-12-11T10:30', 'an earlier day');
  assert.equal(bottlingMoment('2026-12-10', now, others), '2026-12-10T20:15', 'after the racking that evening, not a deleted entry');
});

test('the carbonation and final reading saved with a bottling belong to it', () => {
  const at = (id: string, type: string, date: string, createdAt: string) => ({ id, type, date, createdAt });
  const bottled = at('b', 'status', '2026-12-25T10:30', '2026-12-25T10:30:05Z');
  const timeline = [
    at('fg', 'gravity', '2026-12-25T10:30', '2026-12-25T10:30:04Z'),
    at('fizz', 'carbonate', '2026-12-25T10:30', '2026-12-25T10:30:05Z'),
    bottled,
    at('note', 'note', '2026-12-25T10:30', '2026-12-25T10:30:05Z'),
    at('own time', 'gravity', '2026-12-24T09:00', '2026-12-25T10:30:04Z'),
    at('later', 'gravity', '2026-12-25T10:30', '2026-12-25T15:00:00Z'),
  ];
  assert.deepEqual(loggedWithBottling(bottled, timeline).map((e) => e.id), ['fg', 'fizz']);
});
