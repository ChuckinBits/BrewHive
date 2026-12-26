import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { choicesFrom, picksError, startPicks, type ImportPlan } from './importing.ts';
import { buildImports, goesTo, partName, timelineOfSplit, type SplitPicks } from './importSplit.ts';
import { readMeadCornerAccount } from './meadcornerAccount.ts';
import { timelineOf } from './split.ts';

const account = readMeadCornerAccount(readFileSync(new URL('./fixtures/meadcorner-splits.json', import.meta.url), 'utf8'), 'x.json', 'F');
const named = (name: string) => account.batches.find((b) => b.name === name)!;
let n = 0;
const build = (plan: ImportPlan, split: Partial<SplitPicks> = {}, patch = {}) => {
  const picks = startPicks(plan, 'gal');
  return buildImports(plan, { ...choicesFrom(plan, { ...picks, split: { ...picks.split, ...split } }), ...patch }, [], '2026-04-02T12:00:00.000Z', () => `id-${++n}`);
};
const base = named('Meadow Base');
const tagsFor = (plan: ImportPlan, text: string | number) => {
  const x = plan.split!.after.find((a) => a.entry.value === text || a.entry.note === text || a.entry.bottles?.some((b) => b.note === text))!;
  return [x.to.map((k) => plan.split!.parts.find((p) => p.key === k)!.tag).join(' '), x.why];
};

test('vessels the notes name are found, with names where the notes give one', () => {
  const split = base.split!;
  assert.ok(split.named);
  assert.deepEqual(split.parts.map((p) => [p.tag, p.name]), [['A7', 'A7 Fern Hollow Mead'], ['B7', 'B7 Bramble Bay Mead'], ['C7', '']]);
  assert.equal(startPicks(base, 'gal').split.on, true);
  assert.equal(startPicks(base, 'gal', false).split.on, false, 'not with splitting turned off');
  assert.equal(partName('A2 Added 1 lb of honey', 'A2'), '');
  assert.equal(partName('Jar 2 Night Orchard, dry', 'Jar 2'), 'Jar 2 Night Orchard');
});

test('entries go to the vessel they name, then by their minute, or to all to check', () => {
  assert.deepEqual(tagsFor(base, 1.01), ['B7', 'named']);
  assert.deepEqual(tagsFor(base, 'B7 b4 the reading'), ['B7', 'named'], '"b4" is a word, not a vessel');
  assert.deepEqual(tagsFor(base, 'A7 & C7 off the fruit'), ['A7 C7', 'named']);
  assert.deepEqual(tagsFor(base, 'Bright and sweet'), ['B7', 'minute']);
  assert.deepEqual(tagsFor(base, 1), ['C7', 'rest'], 'the others have a reading from then');
  const acid = base.split!.after.find((x) => x.entry.ingredient?.name === 'Acid Blend')!;
  assert.deepEqual([acid.to, acid.why], [[base.split!.parts[2].key], 'day'], 'the only other entry that day is about C7');
  assert.deepEqual(tagsFor(base, 'None are pasteurized'), ['A7 B7 C7', 'unsaid']);
  assert.deepEqual(tagsFor(base, 'A7 dry'), ['A7', 'named']);
  assert.deepEqual(tagsFor(base, 'B7 sweet'), ['B7', 'named'], 'bottled in the same minute');
});

test('it becomes a split batch and its parts, each with its own entries', () => {
  const [whole, a, b, c] = build(base);
  assert.equal(whole.batch.status, 'split');
  assert.equal(whole.batch.statusBeforeSplit, 'aging');
  assert.equal(whole.batch.splitAt, base.split!.at);
  assert.deepEqual(whole.events.map((e) => e.type), ['gravity', 'ingredient', 'gravity', 'rack']);
  assert.equal(whole.events[3].note, 'Into 1 × 1 gal, 1 × 1 gal, 1 × 1 gal');
  assert.deepEqual([a, b, c].map((r) => [r.batch.name, r.batch.status, r.batch.parentId === whole.batch.id, r.batch.og]), [
    ['A7 Fern Hollow Mead', 'bottled', true, 1.1],
    ['B7 Bramble Bay Mead', 'bottled', true, 1.1],
    ['Meadow Base C7', 'aging', true, 1.1],
  ]);
  assert.deepEqual([whole, a, b, c].map((r) => r.cellar.map((x) => x.count)), [[], [3], [2], []]);
  // 100 points: the parts' bottles count the history they share.
  assert.ok(a.cellar[0].abv! > 13);
  assert.deepEqual([whole, a, b, c].map((r) => r.reminders.length), [0, 1, 1, 1]);
  assert.ok(a.events.every((e) => e.batchId === a.batch.id && e.date >= whole.batch.splitAt!));
  assert.equal(a.events[0].note, 'A7: Fern Hollow Mead - a test\nOnto fern tips');
  const all = timelineOf(a.batch, [whole.batch, a.batch], [...whole.events, ...a.events]);
  assert.equal(all.inherited.size, whole.events.length, 'all of its history is shared');
});

test('ingredients: a share of what went in before, and of an addition to all', () => {
  const [whole, a, b] = build(base);
  assert.deepEqual(whole.batch.ingredients.map((l) => l.amount), ['9 lb']);
  assert.deepEqual(a.batch.ingredients.map((l) => l.amount), ['3 lb', '2 oz']);
  assert.deepEqual(b.batch.ingredients.map((l) => l.amount), ['3 lb', '8 oz'], 'its own 6 oz, and a third of the 6 for all');
  assert.equal(a.batch.ingredients[0].id, whole.batch.ingredients[0].id);
});

test('the timeline, set apart by the split', () => {
  const { after, racked, before } = timelineOfSplit(base.entries, base.split!);
  assert.equal(after.length + racked.length + before.length, base.entries.length);
  assert.deepEqual(racked.map((e) => e.kind), ['bottled']);
  assert.ok(before.every((e) => e.date <= base.split!.at) && after.every((e) => e.date >= base.split!.at));
  assert.deepEqual(before.map((e) => e.kind), ['gravity', 'ingredient', 'gravity']);
});

test('moving an entry, naming a part, and leaving entries out', () => {
  const [first, second] = base.split!.parts;
  const honey = base.split!.after.find((x) => x.why === 'unsaid' && x.entry.ingredient)!;
  const split = { names: new Map([[first.key, 'Fern']]), moved: new Map([[honey.key, [second.key]]]) };
  assert.deepEqual(goesTo(honey, { on: true, ...split }), [second.key]);
  const [, a, b] = build(base, split);
  assert.equal(a.batch.name, 'Fern');
  assert.deepEqual([a.batch.ingredients.length, b.batch.ingredients[1].amount], [1, '12 oz']);
  const none = build(base, {}, { entryKeys: new Set() });
  assert.ok(none.every((r) => r.events.length === 0));
  const picks = startPicks(base, 'gal');
  assert.match(picksError({ ...picks, split: { ...picks.split, names: new Map([[first.key, ' ']]) } })!, /name/);
});

test('vessels with no names are only offered as a split', () => {
  const plan = named('Hilltop Session');
  assert.equal(plan.split!.named, false);
  assert.deepEqual(plan.split!.parts.map((p) => p.tag), ['A', 'B']);
  assert.equal(build(plan).length, 1, 'off until it is switched on');
  const [whole, a, b] = build(plan, { on: true });
  assert.deepEqual([a.batch.name, b.batch.name], ['Hilltop Session A', 'Hilltop Session B']);
  assert.deepEqual([whole, a, b].map((r) => r.cellar.length), [0, 1, 0], 'bottles come out of one vessel, the first until moved');
});

test('one racking, or none, is no split', () => {
  const plain = readMeadCornerAccount(readFileSync(new URL('./fixtures/meadcorner-account.json', import.meta.url), 'utf8'), 'x.json', 'F');
  assert.ok(plain.batches.every((b) => b.split === null));
});
