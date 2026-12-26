import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deletedSamples } from './samples.ts';

const gone = '2026-12-26T12:00:00.000Z';
const idsOf = (list: { id: string }[]) => list.map((r) => r.id).join();

test('only deleted samples are found, not your own or what is still there', () => {
  const records = [{ id: 's1', deletedAt: null }, { id: 's2', deletedAt: gone }, { id: 'mine', deletedAt: gone }, { id: 's3' }];
  assert.equal(idsOf(deletedSamples(records, ['s1', 's2', 's3'])), 's2');
  assert.equal(idsOf(deletedSamples(records)), '', 'no samples loaded');
});

test('parts of a split come back, unless the split was undone', () => {
  const part = { id: 'a', deletedAt: gone, parentId: 'p' };
  assert.equal(idsOf(deletedSamples([{ id: 'p', splitAt: '2026-11-26T18:00' }, part], ['p', 'a'])), 'a');
  assert.equal(idsOf(deletedSamples([{ id: 'p', splitAt: '2026-11-26T18:00', deletedAt: gone }, part], ['p', 'a'])), 'p,a');
  assert.equal(idsOf(deletedSamples([{ id: 'p' }, part], ['p', 'a'])), '');
});
