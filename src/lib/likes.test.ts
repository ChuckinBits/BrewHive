import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanSettings } from '../db/validate.ts';
import type { Like, Settings } from '../db/types.ts';
import { cleanLikes, isLiked, joinLikes, withLike } from './likes.ts';
import { mergeRecords, type SyncRecord } from './syncMerge.ts';
import { sharedSettings } from './syncScope.ts';

const like = (id: string, letter = 'a'): Like => ({ id, code: letter.repeat(22) });
const A = like('k7Qm2xV9');
const B = like('p4Hn8sWt', 'b');

test('a like taken back keeps its code for next time', () => {
  const on = withLike(undefined, A, true);
  assert.ok(isLiked(on, A.id));
  const off = withLike(on, A, false);
  assert.deepEqual([isLiked(off, A.id), off], [false, [{ ...A, off: true }]]);
  assert.deepEqual(withLike(off, off[0], true), [A]);
});

test('a backup adds its likes, without what makes no sense', () => {
  assert.deepEqual(cleanLikes([A, { id: 'x', code: A.code }, { ...B, code: 'short' }, null, { ...B, off: 1, more: 2 }]), [A, B]);
  assert.deepEqual(cleanLikes('no'), []);
  const here = { likes: [{ ...A, off: true }] } as Settings;
  assert.deepEqual(cleanSettings({ likes: [A, B] }, here).likes, [{ ...A, off: true }, B]);
  assert.ok(!('likes' in cleanSettings({}, {} as Settings)));
});

test('devices share their likes, and never ask which to keep', () => {
  const app = (likes?: Like[]) => ({ id: 'app', ...(likes ? { likes } : {}) }) as SyncRecord;
  assert.deepEqual(sharedSettings({ id: 'app', likes: [A] } as Settings).likes, [A]);
  assert.deepEqual(mergeRecords('settings', app(), app([A]), app([B])), { record: app([B, A]), clashes: [], renumbered: new Map() });
  const twice = mergeRecords('settings', app(), app([A]), app([like(A.id, 'c')]));
  assert.deepEqual([twice.clashes, joinLikes(twice.record.likes as Like[], []).length], [[], 1]);
  // Just linked, with nothing agreed on before.
  assert.deepEqual(mergeRecords('settings', undefined, app([A]), app([B])).record, app([B, A]));
  assert.deepEqual(mergeRecords('settings', undefined, app([A]), app()).record, app([A]));
});
