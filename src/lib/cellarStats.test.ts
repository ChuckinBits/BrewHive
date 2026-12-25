import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CellarEntry, Pour } from '../db/types.ts';
import { averageRating, awardCount, brewCount, competitionCount, countByType, favorites, giftsTo, inYear, isAward, livePours, people, pourYears } from './cellarStats.ts';

const entries = [
  { id: 'a', name: 'Traditional', batchId: 'b1' },
  { id: 'a2', name: 'Traditional', batchId: 'b1' },
  { id: 'c', name: 'Melomel', batchId: null },
] as CellarEntry[];
let n = 0;
const pour = (cellarEntryId: string, date: string, patch: Partial<Pour> = {}) => ({ id: `p${++n}`, cellarEntryId, date, createdAt: `${date}T12:00:00Z`, count: 1, type: 'drank', note: '', rating: null, ...patch }) as Pour;

test('pours of bottles taken off the cellar are left out; the latest come first', () => {
  const list = livePours([pour('a', '2026-01-01'), pour('gone', '2026-02-01'), pour('c', '2026-03-01')], entries);
  assert.deepEqual(list.map((x) => x.entry.id), ['c', 'a']);
});

test('counts are in bottles, by kind and by year', () => {
  const list = livePours([pour('a', '2025-12-31', { count: 3 }), pour('a', '2026-01-01', { type: 'gifted', count: 2 }), pour('c', '2026-01-02', { type: 'competition' })], entries);
  assert.deepEqual(countByType(list), { drank: 3, gifted: 2, competition: 1, unsaid: 0 });
  assert.deepEqual(pourYears(list), ['2026', '2025']);
  assert.deepEqual(countByType(inYear(list, '2025')), { drank: 3, gifted: 0, competition: 0, unsaid: 0 });
  assert.equal(inYear(list, null).length, 3);
});

test('sizes of one batch are one brew; favorites go by their average rating', () => {
  const list = livePours([pour('a', '2026-01-01', { rating: 8 }), pour('a2', '2026-01-02', { rating: 6, count: 2 }), pour('a', '2026-01-03'), pour('c', '2026-01-04', { rating: 9 }), pour('c', '2026-01-05', { rating: 1, type: 'gifted' })], entries);
  assert.equal(brewCount(list), 2);
  assert.deepEqual(favorites(list).map((f) => [f.entry.name, f.rating, f.bottles]), [['Melomel', 9, 1], ['Traditional', 7, 4]]);
  assert.equal(favorites(list, 1).length, 1);
  assert.equal(averageRating([]), null);
});

test('people: the most bottles first, spelled as last typed, no name at the end', () => {
  const gift = (givenTo: string | undefined, date: string, count = 1) => pour('a', date, { type: 'gifted', givenTo, count });
  const list = livePours([gift('sam', '2026-01-01'), gift('Priya', '2026-01-02'), gift('Sam', '2026-01-03'), gift(undefined, '2026-01-04', 9), pour('a', '2026-01-05')], entries);
  assert.deepEqual(people(list).map((p) => [p.name, p.gifts.length]), [['Sam', 2], ['Priya', 1], ['', 1]]);
  assert.equal(giftsTo(list, 'SAM').length, 2);
  assert.equal(giftsTo(list, '').length, 1);
});

test('competitions: each year is another one; awards come from the result', () => {
  const entry = (competition: string | undefined, date: string, result?: string) => pour('a', date, { type: 'competition', competition, result });
  const list = livePours([entry('County fair', '2025-08-01', 'Gold'), entry('county fair', '2026-08-01', '38 points'), entry('County Fair', '2026-08-01', '3rd in melomel'), entry(undefined, '2026-09-01'), entry(undefined, '2026-09-01')], entries);
  assert.equal(competitionCount(list), 3);
  assert.equal(awardCount(list), 2);
});

test('results that read as an award', () => {
  for (const yes of ['2nd place, melomel', 'First', 'Bronze medal', 'Best of show', 'Honorable mention', '1st round, then gold']) assert.equal(isAward(yes), true, yes);
  for (const no of ['', undefined, '38 points', 'No medal', "Didn't place", 'Out in the first round', '2nd round', '4th place', 'Golden color']) assert.equal(isAward(no), false, String(no));
});

test('bottles gone before an import have no date: in every year together, and in none alone', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const base = { createdAt: at, updatedAt: at, deletedAt: null, note: '', rating: null };
  const of = (id: string, type: Pour['type'], date: string, batchId: string) => ({ pour: { ...base, id, cellarEntryId: id, type, date, count: 1 } as Pour, entry: { ...base, id, batchId } as unknown as CellarEntry });
  const list = [of('a', 'gifted', '', 'x'), of('b', 'unsaid', '', 'x'), of('c', 'competition', '', 'x'), of('d', 'competition', '', 'y'), of('e', 'drank', '2026-02-01', 'x')];
  assert.deepEqual(pourYears(list), ['2026']);
  assert.deepEqual(countByType(inYear(list, null)), { drank: 1, gifted: 1, competition: 2, unsaid: 1 });
  assert.deepEqual(countByType(inYear(list, '2026')), { drank: 1, gifted: 0, competition: 0, unsaid: 0 });
  assert.equal(competitionCount(list), 2, 'without a name or a date, each brew is one');
});
