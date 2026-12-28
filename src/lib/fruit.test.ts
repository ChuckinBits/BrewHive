import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, BatchEvent, IngredientLine, LibraryIngredient } from '../db/types.ts';
import { starterIngredients } from '../db/starterIngredients.ts';
import { analyzeGravity, attenuation, batchAbv, daysToTarget, effectiveOG, finalReading, gravityNow, heldToYeast, projectedAbv } from './batch.ts';
import { gravityFromBrix } from './calc.ts';
import { abvWithFruit, estimatedOg, fruitAdds, fruitEffect, fruitSum, sugarOf, toleranceOf, usualSugar, yeastLimit, yeastStopsAt } from './fruit.ts';

const close = (a: number | null | undefined, b: number, by = 0.05) => assert.ok(a != null && Math.abs(a - b) <= by, `${a} is not near ${b}`);
const LIBRARY = starterIngredients(true) as LibraryIngredient[];
const named = (name: string) => LIBRARY.find((i) => i.name === name)!;

const batch = { id: 'b', og: 1.1, startDate: '2026-01-01', status: 'secondary', volumeL: 3.785411784, ingredients: [] } as unknown as Batch;
let n = 0;
const entry = (type: string, day: number, extra: Partial<BatchEvent> = {}): BatchEvent =>
  ({ id: `e${++n}`, batchId: 'b', type, date: `2026-01-${String(day).padStart(2, '0')}T12:00`, value: null, note: '', createdAt: `c${String(n).padStart(4, '0')}`, updatedAt: '', deletedAt: null, ...extra }) as BatchEvent;
const reading = (day: number, value: number, extra: Partial<BatchEvent> = {}) => entry('gravity', day, { value, ...extra });
/** Two pounds of raspberries in a gallon. */
const effect = (ferments = true, name = 'Raspberries') => fruitEffect(1, fruitAdds(2, 'lb', sugarOf(named(name))!)!, ferments)!;
const raspberries = (day: number, ferments = true) => entry('ingredient', day, { ingredient: 'Raspberries', fruit: effect(ferments) });

test('every starter fruit has a sugar, and every juice but lemon and the concentrates', () => {
  const missing = LIBRARY.filter((i) => ['fruit', 'juice'].includes(i.category) && !sugarOf(i)).map((i) => i.name);
  assert.deepEqual(missing.sort(), ['Apple juice concentrate', 'Grape concentrate', 'Lemon juice']);
});

test('names are told apart: tart and sweet cherries, pineapple and apples, grapes for wine', () => {
  const of = (name: string) => usualSugar(name, 'fruit')?.sugar;
  assert.deepEqual([of('Cherries, tart'), of('Tart cherries'), of('Cherries, sweet'), of('Pineapple'), of('Apples'), of('Crab apples'), of('Grapes'), of('Red wine grapes')], [8.5, 8.5, 12.8, 9.9, 10.4, 13, 15.5, 20]);
  assert.equal(of('Dried apricots'), undefined);
  assert.equal(of('Dried figs'), undefined);
  assert.equal(of('Raisins'), 65.2);
  assert.equal(usualSugar('Raspberries', 'spice'), null);
  assert.equal(usualSugar('Pineapple juice', 'juice')?.sugar, 12.8);
});

test('2 lb of fruit in a gallon at 10% ABV', () => {
  const after = (name: string) => Math.round(abvWithFruit(10, effect(true, name)) * 10) / 10;
  assert.deepEqual(['Raspberries', 'Strawberries', 'Cherries, sweet', 'Grapes', 'Raisins'].map(after), [8.7, 8.6, 9.5, 9.8, 15.7]);
  close(abvWithFruit(10, effect(false)), 8.25);
});

test('the sum adds up, and the juice thins it the same whether or not the sugar ferments', () => {
  const one = (n: number) => Math.round(n * 10) / 10;
  for (let abv = 5; abv < 18; abv += 0.037) {
    const [yes, no] = [fruitSum(abv, effect(true)), fruitSum(abv, effect(false))];
    assert.equal(yes.thinned, no.thinned);
    assert.equal(no.sugar, 0);
    for (const s of [yes, no]) assert.equal(one(s.now - s.thinned + s.sugar), s.after);
  }
});

test('fruit is weighed and juice is poured or weighed', () => {
  const berries = sugarOf(named('Raspberries'))!;
  assert.equal(fruitAdds(2, 'cup', berries), null);
  assert.equal(fruitAdds(0, 'lb', berries), null);
  const juice = sugarOf(named('Apple juice'))!;
  close(fruitAdds(1, 'gal', juice)!.points, 46.3, 0.3);
  close(fruitAdds(8.731, 'lb', juice)!.gallons, 1, 0.01);
});

test('your own sugar counts in place of the usual', () => {
  const own = sugarOf({ ...named('Raspberries'), sugar: 8 })!;
  assert.deepEqual([own.kind, own.sugar, own.water], ['fruit', 8, 85.6]);
  assert.equal(sugarOf({ name: 'My concentrate', category: 'juice', sugar: 68 })!.sugar, 68);
  assert.equal(sugarOf({ name: 'My berry', category: 'fruit' }), null);
});

test('the OG a must should start near, and what it leaves out', () => {
  const line = (name: string, quantity: string, unit: string, stage = 'primary') => ({ id: name, name, quantity, unit, amount: '', stage, ingredientId: named(name)?.id }) as unknown as IngredientLine;
  const est = estimatedOg([line('Clover honey', '3', 'lb'), line('Strawberries', '2', 'lb'), line('Blueberries', '2', 'lb', 'secondary'), line('Grape concentrate', '8', 'fl oz')], 1, LIBRARY)!;
  close(est.og, 1.1095, 0.0002);
  assert.deepEqual([est.from, est.missing], [['Clover honey', 'Strawberries'], ['Grape concentrate']]);
  assert.equal(estimatedOg([line('Clover honey', '3', 'lb')], null, LIBRARY), null);
  assert.equal(estimatedOg([line('Lalvin 71B', '1', 'packet')], 1, LIBRARY), null);
});

test('fruit in secondary: thinned, plus its sugar, with no reading since', () => {
  const events = [reading(10, 1.0), raspberries(12)];
  close(batchAbv(batch, [events[0]]), 13.125, 0.001);
  close(batchAbv(batch, events), abvWithFruit(13.125, effect()), 0.001);
  // Read at 1.000 again: the sugar fermented, so nothing changes.
  close(batchAbv(batch, [...events, reading(20, 1.0)]), abvWithFruit(13.125, effect()), 0.001);
  close(attenuation(batch, [...events, reading(20, 1.0)]), 100, 0.001);
});

test('a reading that shows the gravity went up replaces the estimate', () => {
  const events = [reading(10, 1.0), raspberries(12), reading(13, 1.008)];
  const thinned = 13.125 * effect().dilution;
  close(batchAbv(batch, events), thinned, 0.001);
  close(effectiveOG(batch, events)! - 1, 0.1 * effect().dilution + 0.008, 0.0001);
  close(batchAbv(batch, [...events, reading(20, 1.0)]), thinned + 0.008 * 131.25, 0.001);
});

test('fruit in a stabilized batch thins it and makes no alcohol, even after the final reading', () => {
  const final = reading(10, 1.0, { final: true });
  const events = [final, entry('stabilize', 11), raspberries(12, false)];
  close(batchAbv(batch, events), 13.125 * effect().dilution, 0.001);
  close(batchAbv(batch, [...events, reading(13, 1.004)]), 13.125 * effect().dilution, 0.001);
  assert.equal(finalReading(events), final);
  assert.equal(gravityNow(batch, events), null);
});

test('fruit that ferments after the final reading means fermentation is not over', () => {
  const events = [reading(10, 1.0, { final: true }), raspberries(12)];
  assert.equal(finalReading(events), null);
  close(batchAbv(batch, [...events, reading(20, 1.0, { final: true })]), abvWithFruit(13.125, effect()), 0.001);
});

test('fruit twice, and fruit after an estimated ABV', () => {
  const once = abvWithFruit(13.125, effect());
  close(batchAbv(batch, [reading(10, 1.0), raspberries(12), raspberries(14)]), abvWithFruit(once, effect()), 0.001);
  close(batchAbv(batch, [entry('estimate', 10, { value: 12 }), raspberries(12)]), abvWithFruit(12, effect()), 0.001);
});

test('a feeding still counts as before, with fruit after it', () => {
  const fed = [reading(5, 1.02), entry('feeding', 6, { value: 1.05 }), reading(10, 1.0)];
  close(batchAbv(batch, fed), 0.13 * 131.25, 0.001);
  close(effectiveOG(batch, fed), 1.13, 1e-9);
  const both = analyzeGravity(batch, [...fed, raspberries(12)]);
  close(both.addedSugar, 0.03, 1e-9);
  close(both.fermented * 131.25, abvWithFruit(0.13 * 131.25, effect()), 0.001);
});

test('yeast tolerance: yours, or what the notes say', () => {
  assert.equal(toleranceOf(named('Lalvin 71B')), 14);
  assert.equal(toleranceOf(named('Lalvin EC-1118')), 18);
  assert.equal(toleranceOf({ ...named('Lalvin 71B'), tolerance: 15 }), 15);
  assert.equal(toleranceOf({ category: 'yeast', notes: 'Fruity.' }), null);
  assert.deepEqual(yeastLimit([{ name: 'lalvin 71b' }, { name: 'Lalvin EC-1118' }], LIBRARY), { name: 'Lalvin EC-1118', tolerance: 18 });
});

test('the potential stops at the yeast, and never below what is measured', () => {
  const free = projectedAbv(1.13, {});
  close(free!.potential, 17.06);
  close(yeastStopsAt(1.13, { name: '71B', tolerance: 14 }), 1.0233, 0.0001);
  const held = heldToYeast(free, 1.13, 14)!;
  close(held.potential, 14, 1e-9);
  close(held.potentialFG, 1.0233, 0.0001);
  close(heldToYeast(free, 1.13, 14, 15)!.potential, 15, 1e-9);
  assert.equal(heldToYeast(free, 1.13, 18), free);
  // A tolerance isn't known to a tenth: just past it isn't held.
  assert.equal(heldToYeast(free, 1.13, 16.8), free);
  close(daysToTarget(batch, [reading(3, 1.08), reading(5, 1.06)], 1.002)!.targetFG, 1, 1e-9);
  assert.equal(heldToYeast(free, 1.13, null), free);
  const strong = { ...batch, og: 1.13 } as Batch;
  close(daysToTarget(strong, [reading(3, 1.1), reading(5, 1.08)], 1.0233)!.targetFG, 1.0233, 1e-9);
});

test('a reading in Brix: as it is from a hydrometer, corrected from a refractometer', () => {
  close(gravityFromBrix(20.5, false, 1.105), 1.085, 0.0006);
  close(gravityFromBrix(17, true, 1.105), 1.09, 0.0006);
  // Without an OG, or before anything has fermented, there's nothing to correct.
  assert.equal(gravityFromBrix(17, true, null), gravityFromBrix(17, false, null));
  assert.equal(gravityFromBrix(25, true, 1.105), gravityFromBrix(25, false, 1.105));
  assert.ok(gravityFromBrix(-1.5, false, null) < 1);
});
