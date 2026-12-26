import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Batch, LibraryIngredient } from '../db/types.ts';
import { batchAbv } from './batch.ts';
import { toLocalMinute } from './format.ts';
import { cleanRecord } from '../db/validate.ts';
import { bottlesFilled } from './brewStats.ts';
import { alreadyHave, bottlesWent, bottleTotals, bottlingsOf, buildImport, choicesFrom, picksError, startPicks, type ImportPlan } from './importing.ts';
import { looksLikeJson, newIngredients, readMeadCornerAccount } from './meadcornerAccount.ts';

const json = readFileSync(new URL('./fixtures/meadcorner-account.json', import.meta.url), 'utf8');
const account = readMeadCornerAccount(json, 'meadcorner-export.json', 'F');
const named = (name: string) => account.batches.find((b) => b.name === name)!;
let n = 0;
const build = (plan: ImportPlan, patch = {}) => buildImport(plan, { ...choicesFrom(plan, startPicks(plan, 'gal')), ...patch }, [], '2026-04-02T12:00:00.000Z', () => `id-${++n}`);

test('a file is told apart by how it starts', () => {
  assert.ok(looksLikeJson(json) && looksLikeJson('\uFEFF {"a":1}'));
  assert.ok(!looksLikeJson('local_time,utc_time'));
});

test('files that are not an account are refused, saying why', () => {
  assert.throws(() => readMeadCornerAccount('{"batches": [', 'x.json'), /couldn't be read/);
  assert.throws(() => readMeadCornerAccount('{"name":"x"}', 'x.json'), /isn't a MeadCorner account export/);
  assert.throws(() => readMeadCornerAccount('{"app":"brewhive","data":{}}', 'x.json'), /BrewHive backup/);
  assert.throws(() => readMeadCornerAccount('{"schemaVersion":2,"batches":[{}]}', 'x.json'), /one at a time/);
  assert.throws(() => readMeadCornerAccount('{"schemaVersion":1,"batches":[]}', 'x.json'), /no batches/);
});

test('every batch comes in, latest first, with ids of their own', () => {
  assert.deepEqual(account.batches.map((b) => b.name), ['Just an idea', 'Orchard Cyser', 'Heather Traditional']);
  assert.equal(new Set(account.batches.map((b) => b.id)).size, 3);
  assert.ok(!/token|someone@/.test(JSON.stringify(account)), 'no photo links or profile');
});

test('a batch: volume, notes, timeline, bottles and reminders', () => {
  const { batch, events, cellar, reminders } = build(named('Heather Traditional'));
  assert.equal(batch.volumeUnit, 'L');
  assert.equal(Math.round(batch.volumeL! * 100) / 100, 4);
  assert.equal(batch.startDate, toLocalMinute('2026-01-05T18:00:00.000Z').slice(0, 10));
  assert.equal(batch.status, 'bottled');
  assert.equal(batch.og, 1.1);
  assert.equal(batch.notes, 'For the solstice\n\nWarm the honey first.\n\nPlanned in MeadCorner:\nFermaid O, 4 g\nIn four doses\nOak cubes, 10 g');
  // 90 points, then the 40 fed.
  assert.equal(batchAbv(batch, events)!.toFixed(1), '17.1');
  assert.equal(events.filter((e) => e.type === 'rack').length, 1);
  assert.deepEqual(cellar.map((c) => [c.count, c.bottleSizeMl, c.carbonation]), [[4, 750, 'sparkling']]);
  assert.deepEqual(events.filter((e) => e.type === 'tasting').map((e) => [e.rating, e.taster ?? '', e.note]), [[8, '', 'Dry'], [null, 'Robin', 'Lovely and floral']]);
  assert.equal(events.find((e) => e.photoMissing)!.date, toLocalMinute('2026-01-07T18:00:00.000Z'));
  assert.deepEqual(reminders.map((r) => [r.text, r.dueAt, r.batchId, r.doneAt]), [['Taste it again', toLocalMinute('2026-06-01T18:00:00.000Z'), batch.id, null]]);
});

test('planned ingredients that never went in are on the list, not ticked off', () => {
  const plan = named('Heather Traditional');
  assert.deepEqual(plan.lines.map((l) => [l.name, l.quantity, l.unit, l.entryKeys.length]), [['Heather Honey', '3', 'lb', 1], ['Fermaid O', '1', 'g', 1], ['Oak cubes', '10', 'g', 0]]);
});

test('hydrometer readings attached to a batch, and a batch with nothing logged', () => {
  const cyser = named('Orchard Cyser');
  assert.deepEqual(cyser.entries.map((e) => [e.value, !!e.og, e.note]), [[1.09, true, '68 °F · From Pill'], [1.059, false, '68 °F · From Pill']]);
  assert.equal(cyser.thinned, 1);
  assert.equal(cyser.status, 'primary');
  const idea = build(named('Just an idea'));
  assert.equal(idea.events.length, 0);
  assert.equal(idea.batch.startDate, toLocalMinute('2026-04-01T18:00:00.000Z').slice(0, 10));
});

test('with the bottles gone, the bottling stays on the timeline, and they still count as filled', () => {
  const { events, cellar, pours } = build(named('Heather Traditional'), { toCellar: false });
  assert.deepEqual(cellar.map((c) => c.count), [0]);
  assert.deepEqual(pours.map((p) => [p.cellarEntryId, p.type, p.count, p.date]), [[cellar[0].id, 'unsaid', 4, '']]);
  assert.equal(bottlesFilled(cellar, pours, null), 4);
  assert.equal(bottlesFilled(cellar, pours, cellar[0].bottledDate.slice(0, 4)), 4, 'in the year they were bottled');
  assert.equal(events.filter((e) => e.toStatus === 'bottled').length, 1);
});

test('only the bottles left go in the Cellar, and the timeline keeps them all', () => {
  const plan = named('Heather Traditional');
  const { key } = bottlingsOf(plan.entries).find(({ bottles: b }) => b.count === 4)!.bottles;
  const some = build(plan, { left: new Map([[key, 1]]) });
  assert.deepEqual(some.cellar.map((c) => c.count), [1]);
  assert.match(some.events.find((e) => e.toStatus === 'bottled')!.note, /^4 × 750 mL/);
  const none = build(plan, { left: new Map([[key, 0]]) });
  assert.deepEqual(none.cellar.map((c) => c.count), [0], 'none left is an empty one');
  assert.equal(none.batch.status, 'bottled');

  const picks = startPicks(plan, 'gal');
  assert.deepEqual(bottleTotals(plan, picks), { filled: 4, left: 4 });
  assert.deepEqual(bottleTotals(plan, { ...picks, left: new Map([[key, 9]]) }), { filled: 4, left: 4 }, 'never more than were filled');
  assert.deepEqual(bottleTotals(plan, { ...picks, racked: new Set() }), { filled: 5, left: 5 }, 'a jug counts once it is Bottles');
  assert.deepEqual(bottleTotals(plan, { ...picks, entryKeys: new Set() }), { filled: 0, left: 0 });
});

test('where the bottles that are gone went', () => {
  const plan = named('Heather Traditional');
  const b = bottlingsOf(plan.entries).find(({ bottles }) => bottles.count === 4)!.bottles;
  const left = new Map([[b.key, 1]]);
  const went = new Map([[b.key, { drank: 0, gifted: 2, competition: 0 }]]);
  const { cellar, pours } = build(plan, { left, went });
  assert.deepEqual(pours.map((p) => [p.type, p.count]), [['gifted', 1], ['gifted', 1], ['unsaid', 1]], 'gifts one by one, to name who got each');
  assert.equal(bottlesFilled(cellar, pours, null), 4);
  assert.ok(pours.every((p) => cleanRecord('pours', { ...p })), 'a backup keeps them');

  assert.deepEqual(bottlesWent(b), { gone: 0, drank: 0, gifted: 0, competition: 0, unsaid: 0 });
  assert.deepEqual(bottlesWent(b, new Map([[b.key, 3]]), went), { gone: 1, drank: 0, gifted: 1, competition: 0, unsaid: 0 }, 'never more than are gone');
  assert.deepEqual(build(plan, { went }).pours, [], 'nothing for bottles still there');
});

test('your own ingredients, with a category and the unit used most', () => {
  assert.deepEqual(account.ingredients, [
    { name: 'Heather Honey', category: 'honey', defaultUnit: 'lb', notes: 'From the farm stand' },
    { name: 'Malolactic acid mix', category: 'additive', defaultUnit: '', notes: '' },
    { name: 'Honey', category: 'honey', defaultUnit: '', notes: '' },
  ]);
  assert.deepEqual(newIngredients(account.ingredients, [{ id: 'h', name: 'honey' }] as LibraryIngredient[]).map((i) => i.name), ['Heather Honey', 'Malolactic acid mix']);
});

test('a batch you already have: the same name, started within a day', () => {
  const have = [{ name: 'Heather traditional ', startDate: '2026-01-04' }, { name: 'Gone', startDate: '2026-01-04', deletedAt: 'x' }] as Batch[];
  assert.ok(alreadyHave(have, 'Heather Traditional', '2026-01-05'));
  assert.ok(!alreadyHave(have, 'Heather Traditional', '2026-01-08'));
  assert.ok(!alreadyHave(have, 'Gone', '2026-01-04'));
});

test('the picks need a name and a volume that is a number', () => {
  const picks = startPicks(named('Heather Traditional'), 'gal');
  assert.equal(picks.volume, '4');
  assert.equal(picksError(picks), null);
  assert.match(picksError({ ...picks, name: ' ' })!, /name/);
  assert.match(picksError({ ...picks, volume: 'lots' })!, /number/);
});
