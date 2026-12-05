import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Photo } from '../db/types.ts';
import { coverChoices, coverPhoto, framePlacement, labelPhoto, moveFrame } from './photoLinks.ts';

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

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test('a photo covers its box, centered unless framed', () => {
  // A 4:3 photo in a square: as tall as the box, the middle showing
  const p = framePlacement(100, 100, 400, 300);
  assert.ok(close(p.h, 100) && close(p.w, 400 / 3) && close(p.x, (100 - 400 / 3) / 2) && close(p.y, 0), JSON.stringify(p));
  // Framed on the left edge: can't show past it
  const left = framePlacement(100, 100, 400, 300, { x: 0, y: 0.5, zoom: 1 });
  assert.ok(close(left.x, 0));
  // Zoomed: twice as big, centered on the point
  const z = framePlacement(100, 100, 400, 300, { x: 0.5, y: 0.5, zoom: 2 });
  assert.ok(close(z.h, 200) && close(z.y, -50));
});

test('moving and zooming a frame', () => {
  const moved = moveFrame(null, 100, 100, 400, 300, -10, 0);
  assert.ok(moved.x > 0.5 && close(moved.y, 0.5) && moved.zoom === 1, 'dragging left shows more of the right: ' + JSON.stringify(moved));
  const far = moveFrame(null, 100, 100, 400, 300, -1000, 0);
  const placed = framePlacement(100, 100, 400, 300, far);
  assert.ok(close(placed.x + placed.w, 100), 'stops at the edge');
  const back = moveFrame(far, 100, 100, 400, 300, 5, 0);
  assert.ok(framePlacement(100, 100, 400, 300, back).x > placed.x, 'and comes straight back');
  assert.equal(moveFrame(null, 100, 100, 400, 300, 0, 0, 9).zoom, 4, 'zoom stops at 4');
  assert.equal(moveFrame(null, 100, 100, 400, 300, 0, 0, 0.5).zoom, 1, 'and at 1');
});
