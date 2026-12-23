import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, Reminder } from '../db/types.ts';
import { currentGravity } from './batch.ts';
import { HONEY, gravityAfterAdding, poundsOf } from './sugar.ts';
import { canUndoSplit, childVolume, followParent, parentOf, planSplit, scaleLine, sharedOg, splitDateProblem, shares, splitNames, splitProblem, splitReminders, subBatchesOf, timelineOf, unsplitReminders } from './split.ts';

const base = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', deletedAt: null };
const GAL = 3.785411784;
const batch = (patch: Partial<Batch> = {}): Batch =>
  ({
    ...base,
    id: 'p',
    name: 'Bramble',
    recipeId: 'r1',
    beverageType: 'mead',
    style: 'Melomel',
    status: 'secondary',
    startDate: '2026-11-01',
    volumeL: 2 * GAL,
    og: 1.1,
    ingredients: [
      { id: 'l1', name: 'Clover honey', amount: '6 lb', quantity: '6', unit: 'lb', cost: { price: 30, quantity: 12, unit: 'lb' } },
      { id: 'l2', name: 'Yeast', amount: '1 packet', quantity: '1', unit: 'packet' },
      { id: 'l3', name: 'Oak', amount: 'a handful' },
    ],
    icon: 'grape',
    color: '#4A2A5E',
    rating: 8,
    notes: 'Parent notes',
    vessels: [{ vesselId: 'j1', volumeL: GAL }, { vesselId: 'j2', volumeL: GAL }],
    ...patch,
  }) as Batch;
const ev = (id: string, batchId: string, date: string, patch: Partial<BatchEvent> = {}): BatchEvent => ({ ...base, id, batchId, type: 'note', date, value: null, note: '', ...patch });

test('sub-batches are named with letters', () => {
  assert.deepEqual(splitNames('Bramble', 3), ['Bramble A', 'Bramble B', 'Bramble C']);
});

test('shares follow the volumes, or are equal without them', () => {
  assert.deepEqual(shares([{ volumeL: 1 }, { volumeL: 3 }]), [0.25, 0.75]);
  assert.deepEqual(shares([{ volumeL: 1 }, { volumeL: null }]), [0.5, 0.5]);
});

test('ingredient amounts scale with the share; words stay as they are', () => {
  assert.equal(scaleLine({ id: 'a', name: 'Honey', amount: '6 lb', quantity: '6', unit: 'lb' }, 0.5).amount, '3 lb');
  assert.equal(scaleLine({ id: 'n', name: 'Nagardo', amount: '20 mg/L (0.38 g)', quantity: '0.38', unit: 'g', dose: { quantity: '20', unit: 'mg/L' } }, 0.5).amount, '20 mg/L (0.19 g)', 'a dose stays; its total is shared');
  assert.equal(scaleLine({ id: 'a', name: 'Honey', amount: '1 1/2 lb', quantity: '1 1/2', unit: 'lb' }, 1 / 3).amount, '0.5 lb');
  assert.equal(scaleLine({ id: 'b', name: 'Oak', amount: 'a handful' }, 0.5).amount, 'a handful');
  assert.equal(scaleLine({ id: 'c', name: 'Yeast', amount: '1 packet', quantity: '1', unit: 'packet' }, 0.5).amount, '0.5 packet');
});

test('a split needs two parts, names and some volume in each', () => {
  assert.match(splitProblem([{ name: 'A', vesselId: 'j1', volumeL: 1 }])!, /at least two/);
  assert.match(splitProblem([{ name: 'A', vesselId: 'j1', volumeL: 1 }, { name: ' ', vesselId: 'j2', volumeL: 1 }])!, /name/);
  assert.match(splitProblem([{ name: 'A', vesselId: 'j1', volumeL: 1 }, { name: 'B', vesselId: 'j2', volumeL: 0 }])!, /more than 0/);
  assert.equal(splitProblem([{ name: 'A', vesselId: 'j1', volumeL: 1 }, { name: 'B', vesselId: 'j2', volumeL: null }]), null);
});

test('planning a split: the batch is Split, each part a batch of its own', () => {
  let n = 0;
  const plan = planSplit(batch(), [
    { name: 'Bramble A', vesselId: 'j1', volumeL: GAL },
    { name: 'Bramble B', vesselId: 'j2', volumeL: GAL },
  ], '2026-11-20T10:00', () => `c${++n}`);
  assert.equal(plan.parent.status, 'split');
  assert.equal(plan.parent.statusBeforeSplit, 'secondary');
  assert.equal(plan.parent.splitAt, '2026-11-20T10:00');
  assert.deepEqual(plan.parent.vessels, [], 'its vessels go to the sub-batches');
  const [a, b] = plan.children;
  assert.deepEqual([a.id, a.name, a.status, a.startDate, a.parentId, a.splitAt], ['c1', 'Bramble A', 'secondary', '2026-11-01', 'p', '2026-11-20T10:00']);
  assert.deepEqual(a.vessels, [{ vesselId: 'j1', volumeL: null }]);
  assert.equal(a.volumeL, GAL);
  assert.deepEqual(a.ingredients.map((l) => [l.id, l.amount]), [['l1', '3 lb'], ['l2', '0.5 packet'], ['l3', 'a handful']], 'halved; the line ids stay, so what was logged stays logged');
  assert.deepEqual(a.ingredients[0].cost, { price: 30, quantity: 12, unit: 'lb' }, 'the price per amount is kept, so the cost halves with the amount');
  assert.deepEqual([a.recipeId, a.og, a.icon, a.rating, a.notes], ['r1', 1.1, 'grape', null, ''], 'same recipe, OG and look; unrated, no notes');
  assert.equal(b.vessels![0].vesselId, 'j2');
});

test('a sub-batch\'s timeline starts with the batch\'s history up to the split', () => {
  const parent = batch({ status: 'split', splitAt: '2026-11-20T10:00' });
  const child = batch({ id: 'c1', parentId: 'p', splitAt: '2026-11-20T10:00' });
  const all = [ev('e1', 'p', '2026-11-05T10:00'), ev('e2', 'p', '2026-11-20T10:00'), ev('e3', 'p', '2026-11-25T10:00'), ev('e4', 'c1', '2026-11-22T10:00'), { ...ev('e5', 'p', '2026-11-06T10:00'), deletedAt: 'x' }];
  const t = timelineOf(child, [parent, child], all);
  assert.deepEqual(t.events.map((e) => e.id).sort(), ['e1', 'e2', 'e4']);
  assert.deepEqual([...t.inherited].sort(), ['e1', 'e2']);
  // Split again: the grandchild reaches back through both.
  const grand = batch({ id: 'g1', parentId: 'c1', splitAt: '2026-11-23T10:00' });
  assert.deepEqual(timelineOf(grand, [parent, child, grand], all).events.map((e) => e.id).sort(), ['e1', 'e2', 'e4']);
});

test('a split can be undone until something happens on a sub-batch', () => {
  const parent = batch({ status: 'split', statusBeforeSplit: 'secondary' });
  const kids = [batch({ id: 'c1', name: 'B A', parentId: 'p' }), batch({ id: 'c2', name: 'B B', parentId: 'p' })];
  assert.deepEqual(subBatchesOf(parent, [parent, ...kids]).map((k) => k.id), ['c1', 'c2']);
  assert.equal(canUndoSplit(parent, kids, []), true);
  assert.equal(canUndoSplit(parent, kids, [ev('x', 'c2', '2026-11-22T10:00')]), false, 'an entry on one');
  assert.equal(canUndoSplit(parent, [kids[0], { ...kids[1], status: 'aging' }], []), false, 'one moved on a stage');
});

test('splitting moves open reminders to each sub-batch, and undoing brings them back once', () => {
  const rem = (over: Partial<Reminder>): Reminder =>
    ({ ...base, id: 'r', batchId: 'p', kind: 'bottle', text: 'Backsweeten or bottle', dueAt: '2026-12-10T18:00', repeat: 'none', note: '', doneAt: null, ...over }) as Reminder;
  const all = [rem({ id: 'r1' }), rem({ id: 'r2', kind: 'taste', text: '' }), rem({ id: 'done', doneAt: '2026-12-01T10:00' }), rem({ id: 'theirs', batchId: 'x' })];
  const { copies, remove } = splitReminders('p', ['a', 'b'], all);
  assert.deepEqual(remove, ['r1', 'r2']);
  assert.equal(copies.length, 4);
  assert.deepEqual(
    copies.map((c) => [c.batchId, c.kind, c.text]),
    [
      ['a', 'bottle', 'Backsweeten or bottle'],
      ['a', 'taste', ''],
      ['b', 'bottle', 'Backsweeten or bottle'],
      ['b', 'taste', ''],
    ],
  );
  assert.ok(copies.every((c) => !('id' in c) && c.doneAt === null && c.dueAt === '2026-12-10T18:00'));
  // Undo: the copies, saved on a and b, come back to p once each.
  const saved = copies.map((c, i) => ({ ...base, ...c, id: `c${i}` }) as Reminder);
  const back = unsplitReminders('p', ['a', 'b'], [...saved, rem({ id: 'theirs', batchId: 'x' })]);
  assert.deepEqual(
    back.back.map((r) => [r.id, r.batchId]),
    [
      ['c0', 'p'],
      ['c1', 'p'],
    ],
  );
  assert.deepEqual(back.remove, ['c2', 'c3']);
});

test("a sub-batch's gravity now is the last reading before the split, not the OG it carried over", () => {
  const parent = batch({ og: 1.05, status: 'split', splitAt: '2026-12-01' });
  const child = batch({ id: 'c', name: 'Bramble A', og: 1.05, parentId: 'p', splitAt: '2026-12-01', volumeL: GAL, status: 'secondary' });
  const all = [ev('r1', 'p', '2026-11-20', { type: 'gravity', value: 1.0 })];
  const own = all.filter((e) => e.batchId === child.id);
  // Its own entries alone have no reading: the OG is all there is.
  assert.equal(currentGravity(child, own), 1.05);
  const sg = currentGravity(child, timelineOf(child, [parent, child], all).events);
  assert.equal(sg, 1.0);
  // Backsweetening 1 gallon at 1.000 with 9 oz of honey: about 1.019, not 1.067.
  const after = gravityAfterAdding(1, sg!, poundsOf(9, 'oz', HONEY)!, HONEY);
  assert.ok(Math.abs(after - 1.019) < 0.001, String(after));
});

test('a split after racking with some loss: each sub-batch gets the volume the batch kept, or what went in', () => {
  const lossy = [
    { name: 'A', vesselId: 'j1', volumeL: 0.9 * GAL },
    { name: 'B', vesselId: 'j2', volumeL: 0.9 * GAL },
  ];
  // Kept at 2 gal: 1 gal each.
  const kept = planSplit(batch({ volumeL: 2 * GAL }), lossy, '2026-11-20T10:00', () => 'c');
  assert.deepEqual(kept.children.map((c) => Math.round((c.volumeL! / GAL) * 100) / 100), [1, 1]);
  // Took the 1.8 gal in the vessels: 0.9 each.
  const used = planSplit(batch({ volumeL: 1.8 * GAL }), lossy, '2026-11-20T10:00', () => 'c');
  assert.deepEqual(used.children.map((c) => c.volumeL), [0.9 * GAL, 0.9 * GAL]);
  // Shares follow the amounts when they differ.
  assert.equal(childVolume({ volumeL: 4 }, [{ volumeL: 1 }, { volumeL: 2 }], 1 / 3, 1), 1.333);
  // Unknown amounts: an equal share; no batch volume: what went in.
  assert.equal(childVolume({ volumeL: 4 }, [{ volumeL: null }, { volumeL: null }], 0.5, null), 2);
  assert.equal(childVolume({ volumeL: null }, [{ volumeL: 1 }, { volumeL: 2 }], 1 / 3, 1), 1);
});

test("a sub-batch shares the OG of the batch it was split from, through splits of splits", () => {
  const p = batch({ og: 1.077, status: 'split', splitAt: '2026-11-20T10:00' });
  const c = batch({ id: 'c', og: 1.052, parentId: 'p', splitAt: '2026-11-20T10:00' });
  const g = batch({ id: 'g', og: null, parentId: 'c', splitAt: '2026-11-22T10:00' });
  assert.equal(sharedOg(c, [p, c, g]), 1.077);
  assert.equal(sharedOg(g, [p, c, g]), 1.077);
  assert.equal(sharedOg(p, [p, c, g]), null, 'a batch of its own shares nothing');
  // The original deleted: the sub-batch is on its own.
  const gone = { ...p, deletedAt: '2026-12-01T00:00:00Z' };
  assert.equal(parentOf(c, [gone, c]), undefined);
  assert.equal(sharedOg(c, [gone, c]), null);
  // No OG on the original: a sub-batch can have its own.
  assert.equal(sharedOg(c, [{ ...p, og: null }, c]), null);
});

test('changes to a split batch reach its sub-batches: OG, start date and their share of the ingredients', () => {
  const parent = batch({ status: 'split', splitAt: '2026-11-20T10:00' });
  const child = planSplit(batch({ shortLinks: [{ secret: 's', deleteCode: 'd', madeAt: '', contents: '' }] }), [{ name: 'A', vesselId: 'j1', volumeL: GAL }, { name: 'B', vesselId: 'j2', volumeL: GAL }], '2026-11-20T10:00', () => 'c').children[0];
  assert.equal('shortLinks' in child, false);
  const none = new Set<string>();
  assert.equal(followParent(parent, { ...parent, notes: 'x', rating: 5 }, child, none), child, 'nothing shared changed');
  const after = {
    ...parent,
    og: 1.077,
    startDate: '2026-10-30',
    ingredients: [{ ...parent.ingredients[0], amount: '8 lb', quantity: '8' }, parent.ingredients[1], { id: 'l4', name: 'Tea', amount: '4 bags', quantity: '4', unit: 'bags' }],
  };
  const next = followParent(parent, after, child, none);
  assert.equal(next.og, 1.077);
  assert.equal(next.startDate, '2026-10-30');
  assert.deepEqual(next.ingredients.map((l) => [l.name, l.amount]), [['Clover honey', '4 lb'], ['Yeast', '0.5 packet'], ['Tea', '2 bags']]);
  // An ingredient it logged itself since the split is its own.
  assert.deepEqual(followParent(parent, after, child, new Set(['l1', 'l3'])).ingredients.map((l) => l.amount), ['3 lb', '0.5 packet', 'a handful', '2 bags']);
  // Its own start date (split while planned) stays; a removed OG goes only if it was the shared one.
  assert.equal(followParent(parent, after, { ...child, startDate: '2026-11-25' }, none).startDate, '2026-11-25');
  assert.equal(followParent(parent, { ...parent, og: null }, child, none).og, null);
  assert.equal(followParent({ ...parent, og: null }, { ...parent, og: null }, { ...child, og: 1.05 }, none).og, 1.05);
});

test('entries go on the side of the split they belong to', () => {
  const p = batch({ status: 'split', splitAt: '2026-11-20T10:00' });
  const c = batch({ id: 'c', parentId: 'p', splitAt: '2026-11-20T10:00' });
  assert.match(splitDateProblem(c, p, '2026-11-20T09:59')!, /before the split on Nov 20, 2026\. Log it on Bramble/);
  assert.equal(splitDateProblem(c, p, '2026-11-20T10:00'), null);
  assert.equal(splitDateProblem(c, p, '2026-11-18T09:00', '2026-11-19T09:00'), null, 'one that was there already can stay');
  assert.equal(splitDateProblem(c, undefined, '2026-11-01T09:00'), null, 'no original to log it on');
  assert.match(splitDateProblem(p, undefined, '2026-11-20T10:01')!, /after the split/);
  assert.equal(splitDateProblem(p, undefined, '2026-11-20T10:00'), null);
  assert.equal(splitDateProblem(batch(), undefined, '2020-01-01T00:00'), null);
});
