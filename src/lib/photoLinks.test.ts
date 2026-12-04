import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Photo } from '../db/types.ts';
import { coverChoices, coverPhoto, labelPhoto } from './photoLinks.ts';

const blob = new Blob(['x']);
const ph = (over: Partial<Photo>) => ({ id: 'p', batchId: null, eventId: null, cellarId: null, recipeId: null, blob, thumb: null, takenAt: '2026-12-01T10:00', createdAt: '', updatedAt: '', deletedAt: null, ...over }) as Photo;

test('a label is the newest photo taken for the bottles', () => {
  const all = [ph({ id: 'a', cellarId: 'c', takenAt: '2026-12-01T10:00' }), ph({ id: 'b', cellarId: 'c', takenAt: '2026-12-02T10:00' }), ph({ id: 'gone', cellarId: 'c', takenAt: '2026-12-03T10:00', deletedAt: 'x', blob: null })];
  assert.equal(labelPhoto('c', all)?.id, 'b');
  assert.equal(labelPhoto('other', all), null);
});

test('a cover is the photo named, if still kept', () => {
  assert.equal(coverPhoto({ coverPhotoId: 'a' }, [ph({ id: 'a' })])?.id, 'a');
  assert.equal(coverPhoto({ coverPhotoId: 'a' }, [ph({ id: 'a', deletedAt: 'x', blob: null })]), null);
  assert.equal(coverPhoto({}, [ph({ id: 'a' })]), null);
});

test("cover choices: the recipe's batches' photos and its own", () => {
  const all = [ph({ id: 'mine', batchId: 'b1', takenAt: '2026-12-01T10:00' }), ph({ id: 'other', batchId: 'b9' }), ph({ id: 'own', recipeId: 'r', takenAt: '2026-12-03T10:00' }), ph({ id: 'label', batchId: 'b2', cellarId: 'c', takenAt: '2026-12-02T10:00' })];
  assert.deepEqual(coverChoices('r', ['b1', 'b2'], all).map((p) => p.id), ['own', 'label', 'mine']);
});
