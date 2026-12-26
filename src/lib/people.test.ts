import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, CellarEntry, Pour } from '../db/types.ts';
import { livePours } from './cellarStats.ts';
import { averageTasting, knownPeople, peopleCount, tastedCount, tasters, tastingsBy, tastingsByOthers } from './people.ts';

const batches = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'x', name: 'X', deletedAt: 'x' }] as Batch[];
let n = 0;
const tasting = (batchId: string, date: string, taster: string | undefined, rating: number | null = null) => ({ id: `e${++n}`, batchId, type: 'tasting', date, createdAt: date, taster, rating }) as BatchEvent;
const gift = (date: string, givenTo?: string) => ({ id: `p${++n}`, cellarEntryId: 'c', date, createdAt: date, type: 'gifted', count: 1, givenTo }) as Pour;

const events = [tasting('a', '2026-01-01', 'Sam', 8), tasting('a', '2026-01-02', undefined, 1), tasting('b', '2026-02-01', ' sam ', 9), tasting('b', '2026-03-01', 'Priya'), tasting('x', '2026-04-01', 'Jo')];

test('your own tastings, and those of deleted batches, are not feedback', () => {
  const list = tastingsByOthers(events, batches);
  assert.deepEqual(list.map((t) => t.taster), ['Priya', 'sam', 'Sam']);
  assert.deepEqual(tasters(list).map((t) => [t.name, t.tastings.length]), [['sam', 2], ['Priya', 1]]);
  const sam = tastingsBy(list, 'SAM');
  assert.deepEqual([tastedCount(sam), averageTasting(sam), averageTasting(tastingsBy(list, 'Priya'))], [2, 8.5, null]);
});

test('someone gifted who also tasted is one person', () => {
  const pours = [gift('2026-01-05', 'SAM'), gift('2026-01-06', 'Ray'), gift('2026-01-07')];
  assert.equal(peopleCount(livePours(pours, [{ id: 'c' } as CellarEntry]), tastingsByOthers(events, batches)), 3);
  assert.deepEqual(knownPeople(pours, events.slice(0, 4), 'gifts'), ['Ray', 'SAM', 'Priya']);
  assert.deepEqual(knownPeople(pours, events.slice(0, 4), 'tasters'), ['Priya', 'sam', 'Ray']);
});

test('two tastings in the same minute: the last one saved comes first', () => {
  const at = (taster: string, createdAt: string) => ({ ...tasting('a', '2026-01-01T12:00', taster), createdAt });
  const sam = at('Sam', '2026-01-01T19:00:05.000Z');
  const ana = at('Ana', '2026-01-01T19:00:09.000Z');
  assert.deepEqual(knownPeople([], [sam, ana], 'tasters'), ['Ana', 'Sam']);
  assert.deepEqual(knownPeople([], [ana, sam], 'tasters'), ['Ana', 'Sam']);
});
