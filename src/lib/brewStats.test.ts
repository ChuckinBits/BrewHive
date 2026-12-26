import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, CellarEntry, IngredientLine, LibraryIngredient, Photo, Pour } from '../db/types.ts';
import { besideItsYeast, bottlesFilled, brewsOf, brewYears, overview, photosOf, rankYeasts, usedToFerment, yeastsOf, yeastStats } from './brewStats.ts';

const base = { createdAt: '', updatedAt: '', deletedAt: null };
const TODAY = '2026-06-30';
const L = 3.785411784;

const item = (id: string, name: string, category: string) => ({ ...base, id, name, category, defaultUnit: '', notes: '' }) as LibraryIngredient;
const library = [
  item('71b', 'Lalvin 71B', 'yeast'),
  item('d47', 'Lalvin D47', 'yeast'),
  item('ferm', 'Fermaid O', 'nutrient'),
  item('clover', 'Clover honey', 'honey'),
  item('wild', 'Wildflower honey', 'honey'),
  item('apple', 'Apple juice', 'juice'),
  item('grape', 'Grapes', 'fruit'),
  item('straw', 'Strawberries', 'fruit'),
  item('erythritol', 'Erythritol', 'sweetener'),
  item('cane', 'Cane sugar', 'sweetener'),
];
let n = 0;
const line = (name: string, quantity = '', unit = '', patch: Partial<IngredientLine> = {}): IngredientLine => ({ id: `l${++n}`, name, quantity, unit, amount: `${quantity} ${unit}`.trim(), stage: 'primary', ...patch });
const batch = (id: string, patch: Partial<Batch> = {}): Batch => ({
  ...base, id, name: id, recipeId: null, beverageType: 'mead', style: 'Traditional', status: 'aging', startDate: '2026-01-01', volumeL: L, og: 1.1, ingredients: [line('Lalvin 71B', '1', 'packet')], icon: 'traditional', color: '#E8A33A', rating: null, notes: '', ...patch,
});
const entry = (batchId: string, type: BatchEvent['type'], date: string, patch: Partial<BatchEvent> = {}) => ({ ...base, id: `e${++n}`, batchId, type, date, value: null, note: '', ...patch }) as BatchEvent;
const final = (batchId: string, date: string, value: number) => entry(batchId, 'gravity', date, { value, final: true });
const brews = (batches: Batch[], events: BatchEvent[] = []) => brewsOf(batches, events, library, TODAY);

test('planned and deleted batches are not brews; a split batch is one, with its parts', () => {
  const list = brews([batch('a'), batch('plan', { status: 'planned' }), batch('gone', { deletedAt: 'x' }), batch('s', { status: 'split', startDate: '2025-03-01' }), batch('s1', { parentId: 's' }), batch('s2', { parentId: 's' })]);
  assert.deepEqual(list.map((b) => [b.batch.id, b.parts.map((p) => p.batch.id), b.family.length]), [['a', ['a'], 1], ['s', ['s1', 's2'], 3]]);
  assert.deepEqual(brewYears(list), ['2026', '2025']);
  // A sub-batch whose parent was deleted stands on its own.
  assert.equal(brews([batch('s1', { parentId: 'nowhere' })]).length, 1);
});

test('the overview counts a split batch once, and averages what it came to', () => {
  const o = overview(brews([batch('a', { rating: 6, volumeL: 2 * L }), batch('s', { status: 'split', volumeL: 6 * L, splitAt: '2026-02-01' }), batch('s1', { parentId: 's', rating: 9, volumeL: 5 * L, splitAt: '2026-02-01' }), batch('s2', { parentId: 's', rating: 7, volumeL: L, splitAt: '2026-02-01' })], [final('a', '2026-01-21', 1.0), final('s', '2026-01-11', 0.998)]));
  assert.equal(o.brews, 2);
  assert.equal(Math.round(o.volumeL / L), 8);
  assert.equal(Math.round(o.averageVolumeL! / L), 4);
  assert.equal(o.rating, 7);
  assert.equal(o.days, 15);
  assert.equal(o.records.rated!.batch.id, 's1');
  assert.equal(o.records.biggest!.batch.id, 's');
  assert.deepEqual([o.records.fastest!.value, o.records.strongest!.value.toFixed(1)], [10, '13.4']);
});

test('without a final reading there is no ABV or speed yet', () => {
  const o = overview(brews([batch('a')], [entry('a', 'gravity', '2026-01-10', { value: 1.02 })]));
  assert.deepEqual([o.abv, o.days, o.rating, o.records.strongest], [null, null, null, null]);
});

test('brews are counted by kind, with the styles of each: only kinds that were brewed, Freestyle last', () => {
  const list = [
    batch('a', { style: 'Melomel' }),
    batch('b', { style: 'melomel ' }),
    batch('c', { style: '' }),
    batch('d', { style: '', beverageType: 'cider' }),
    batch('e', { style: 'Ginger beer', beverageType: 'other' }),
    batch('f', { style: '', beverageType: 'beer' }),
  ];
  assert.deepEqual(overview(brews(list)).kinds, [
    { kind: 'Mead', count: 3, styles: [{ style: 'Melomel', count: 2 }, { style: 'No style', count: 1 }] },
    { kind: 'Cider', count: 1, styles: [{ style: 'No style', count: 1 }] },
    { kind: 'Freestyle', count: 2, styles: [{ style: 'Beer', count: 1 }, { style: 'Ginger beer', count: 1 }] },
  ]);
});

test('yeasts are found by link, by name or from the timeline, and a nutrient is not one', () => {
  const b = batch('a', { ingredients: [line('An old name', '1', 'packet', { ingredientId: '71b' }), line('Fermaid O'), line('Yeast nutrient'), line('Yeast hulls')] });
  assert.deepEqual(yeastsOf(b, [], library), [{ key: '71b', name: 'Lalvin 71B' }]);
  assert.deepEqual(yeastsOf(b, [entry('a', 'ingredient', '2026-01-02', { ingredient: 'lalvin d47' }), entry('a', 'ingredient', '2026-01-02', { ingredient: 'Lalvin 71B' })], library).map((y) => y.key), ['71b', 'd47']);
  assert.deepEqual(yeastsOf(batch('a', { ingredients: [line('Wyeast 4184')] }), [], library), [{ key: 'name:wyeast 4184', name: 'Wyeast 4184' }]);
});

test('yeasts average their brews, leaving out any shared with another yeast', () => {
  const d47 = { ingredients: [line('Lalvin D47')] };
  const both = { ingredients: [line('Lalvin D47'), line('Lalvin 71B')] };
  const list = brews(
    [batch('a', { rating: 8, targetFG: 1.0 }), batch('b', { rating: 9, targetFG: 1.0 }), batch('c', { rating: 10, ...d47 }), batch('d', { rating: 1, ...both })],
    [final('a', '2026-01-21', 1.002), final('b', '2026-01-11', 1.01), final('c', '2026-01-06', 1.0), final('d', '2026-01-03', 1.0)],
  );
  const [a, d] = yeastStats(list);
  assert.deepEqual([a.name, a.rating, a.days, a.counts.days, a.shared.length], ['Lalvin 71B', 8.5, 15, 2, 1]);
  assert.deepEqual([a.abv!.toFixed(1), a.lowAbv!.toFixed(1)], ['12.9', '11.8']);
  assert.deepEqual([a.reached, a.aimed], [1, 2]);
  assert.deepEqual([d.name, d.rating, d.aimed], ['Lalvin D47', 10, 0]);
  // One brew says little, so it isn't ranked above two.
  const by = rankYeasts([a, d], 'rating');
  assert.deepEqual([by.ranked.map((y) => y.key), by.single.map((y) => y.key), by.none.length], [['71b'], ['d47'], 0]);
});

test('for speed fewer days come first, and yeasts with nothing finished are apart', () => {
  const y = (key: string, days: number | null, count: number) => ({ key, name: key, days, counts: { days: count } }) as never;
  const by = rankYeasts([y('slow', 30, 2), y('fast', 9, 3), y('new', null, 0), y('once', 2, 1)], 'days');
  assert.deepEqual([by.ranked, by.single, by.none].map((g) => g.map((x) => x.key)), [['fast', 'slow'], ['once'], ['new']]);
});

test('a split batch is one brew of its yeast, and a part given another yeast is left out', () => {
  const list = brews([batch('s', { status: 'split', splitAt: '2026-02-01' }), batch('s1', { parentId: 's', splitAt: '2026-02-01', rating: 8 }), batch('s2', { parentId: 's', splitAt: '2026-02-01', rating: 2 })], [entry('s2', 'ingredient', '2026-02-02', { ingredient: 'Lalvin D47' })]);
  const [a, d] = yeastStats(list);
  assert.deepEqual([a.brews.length, a.rating, a.shared.length], [1, 8, 0]);
  assert.deepEqual([d.brews.length, d.rating, d.shared.map((b) => b.id)], [0, null, ['s']]);
});

test('a batch next to the others with its yeast', () => {
  const [a, b, c] = [batch('a'), batch('b'), batch('c', { ingredients: [line('Lalvin D47')] })];
  const list = brews([a, b, c], [final('a', '2026-01-13', 1.0), final('b', '2026-01-11', 1.0)]);
  const beside = besideItsYeast(a, list)!;
  assert.deepEqual([beside.yeast.key, beside.others, beside.days], ['71b', 1, 2]);
  assert.equal(besideItsYeast(c, list), null, 'alone with its yeast');
  assert.equal(besideItsYeast(batch('a'), brews([a, b]))!.days, null, 'nothing finished');
});

test('what ferments goes by the sugar it brings, with all honeys as one', () => {
  const list = [batch('a', { ingredients: [line('Clover honey', '2', 'lb'), line('Wildflower honey', '16', 'oz'), line('Strawberries', '10', 'lb'), line('Spring water', '1', 'gal'), line('Fermaid O', '4', 'g')] }), batch('b', { beverageType: 'cider', ingredients: [line('Apple juice', '1', 'gal')] })];
  assert.deepEqual(usedToFerment(brews(list), [], library).map((u) => [u.name, Math.round(u.pounds), Math.round(u.gallons)]), [['Honey', 3, 0], ['Strawberries', 10, 0], ['Apple juice', 0, 1]]);
  const wine = [batch('w', { ingredients: [line('Grapes', '90', 'lb'), line('Cane sugar', '2', 'lb'), line('Honey', '1', 'cup')] })];
  assert.deepEqual(usedToFerment(brews(wine), [], library).map((u) => u.name), ['Grapes', 'Cane sugar', 'Honey']);
});

test('sugar that did not ferment, or is still to go in, is left out', () => {
  const sweet = line('Clover honey', '1', 'lb', { stage: 'aging' });
  const fed = line('Clover honey', '2', 'lb', { stage: 'secondary' });
  const b = batch('a', { ingredients: [line('Clover honey', '3', 'lb'), fed, sweet, line('Cane sugar', '1', 'lb', { stage: 'bottling' }), line('Strawberries', '5', 'lb', { stage: 'aging' }), line('Erythritol', '1', 'lb')] });
  const back = entry('a', 'backsweeten', '2026-03-02T10:00');
  const events = [
    entry('a', 'ingredient', '2026-01-10T10:00', { ingredient: 'Clover honey', ingredientLineId: fed.id }),
    entry('a', 'stabilize', '2026-03-01T10:00', { method: 'Chemical' }),
    back,
    entry('a', 'ingredient', '2026-03-02T10:00', { ingredient: 'Clover honey', ingredientLineId: sweet.id, partOf: back.id }),
    // Logged without being in the list: one before it was stabilized, one after.
    entry('a', 'ingredient', '2026-01-12T10:00', { ingredient: 'Apple juice', amount: '2 gal', quantity: '2', unit: 'gal' }),
    entry('a', 'ingredient', '2026-03-05T10:00', { ingredient: 'Apple juice', amount: '9 gal', quantity: '9', unit: 'gal' }),
  ];
  assert.deepEqual(usedToFerment(brews([b], events), events, library), [{ name: 'Honey', pounds: 5, gallons: 0 }, { name: 'Apple juice', pounds: 0, gallons: 2 }]);
});

test("a split batch's ingredients count once", () => {
  const honey = line('Clover honey', '6', 'lb');
  const list = [batch('s', { status: 'split', splitAt: '2026-02-01', ingredients: [honey] }), ...['s1', 's2'].map((id) => batch(id, { parentId: 's', splitAt: '2026-02-01', ingredients: [{ ...honey, quantity: '3', amount: '3 lb' }] }))];
  assert.deepEqual(usedToFerment(brews(list), [], library), [{ name: 'Honey', pounds: 6, gallons: 0 }]);
});

test('photos of a brew include its sub-batches, and bottles filled those already gone', () => {
  const list = brews([batch('s', { status: 'split' }), batch('s1', { parentId: 's' })]);
  assert.equal(photosOf(list, [{ batchId: 's' }, { batchId: 's1' }, { batchId: 'x' }, { batchId: 's', deletedAt: 'x' }, { batchId: null }] as Photo[]), 2);
  const cellar = [{ id: 'c', count: 3, bottledDate: '2025-05-01' }, { id: 'd', count: 6, bottledDate: '2026-05-01' }] as CellarEntry[];
  const pours = [{ cellarEntryId: 'c', count: 2 }, { cellarEntryId: 'gone', count: 9 }] as Pour[];
  assert.deepEqual([bottlesFilled(cellar, pours, null), bottlesFilled(cellar, pours, '2025')], [11, 5]);
});
