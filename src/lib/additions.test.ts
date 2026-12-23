import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent, IngredientLine } from '../db/types.ts';
import { adjustSharedLine, editLine, editParts, loggedMatches, matchEntry, partsOf, waitingLines } from './additions.ts';

const base = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '', deletedAt: null };
const sweet: BatchEvent = { ...base, id: 'sweet', batchId: 'b', type: 'backsweeten', date: '2026-11-10T09:00', value: 1.015, note: '' };
const honey: BatchEvent = { ...base, id: 'honey', batchId: 'b', type: 'ingredient', date: '2026-11-10T09:00', value: null, note: 'Backsweetening', ingredient: 'Clover honey', amount: '', quantity: '1', unit: 'lb', ingredientId: 'clover', ingredientLineId: 'line', partOf: 'sweet' };
const line: IngredientLine = { id: 'line', name: 'Clover honey', amount: '', quantity: '1', unit: 'lb', ingredientId: 'clover', stage: 'secondary', cost: { price: 10, quantity: 1, unit: 'lb' } };
const opts = { date: '2026-11-11T08:00', note: 'Backsweetening' };

const sugar: BatchEvent = { ...honey, id: 'sugar', createdAt: '2026-11-02T00:00:00Z', ingredient: 'Table sugar', quantity: '4', unit: 'oz', ingredientId: 'table', ingredientLineId: 'line2' };
const line2: IngredientLine = { ...line, id: 'line2', name: 'Table sugar', quantity: '4', unit: 'oz', ingredientId: 'table' };
const v = (name: string, quantity: string, unit: string, ingredientId?: string) => ({ name, amount: '', quantity, unit, ingredientId });

test("an entry's additions: oldest first, removed ones left out", () => {
  assert.deepEqual(partsOf(sweet, [sugar, sweet, honey]).map((e) => e.id), ['honey', 'sugar']);
  assert.deepEqual(partsOf(sweet, [sweet, { ...honey, deletedAt: '2026-11-12' }]), []);
  assert.deepEqual(partsOf(null, [honey]), []);
});

test('nothing logged and nothing picked: nothing changes', () => {
  assert.deepEqual(editParts([], [{ value: null }], [line], opts), { add: [], update: [], remove: [] });
});

test('picked on an entry that had none, or on a line added next to one it had: added', () => {
  const two = v('Table sugar', '4', 'oz', 'table');
  assert.deepEqual(editParts([], [{ value: v('Clover honey', '1', 'lb', 'clover') }, { value: two }], [], opts).add.map((a) => a.name), ['Clover honey', 'Table sugar']);
  const change = editParts([honey], [{ partId: 'honey', value: v('Clover honey', '1', 'lb', 'clover') }, { value: two }], [line], opts);
  assert.deepEqual(change.add, [two]);
  assert.deepEqual(change.update.map((u) => u.entry.id), ['honey']);
  assert.deepEqual(change.remove, []);
});

test('changed: the part and its line take the new amount, the part the entry date; same ingredient keeps its price', () => {
  const change = editParts([honey], [{ partId: 'honey', value: v('Clover honey', '2', 'lb', 'clover') }], [line], opts);
  const [u] = change.update;
  assert.equal(u.entry.id, 'honey');
  assert.equal(u.entry.quantity, '2');
  assert.equal(u.entry.date, opts.date);
  assert.equal(u.entry.partOf, 'sweet');
  assert.equal(u.line?.id, 'line');
  assert.equal(u.line?.quantity, '2');
  assert.equal(u.line?.stage, 'secondary');
  assert.deepEqual(u.line?.cost, line.cost);
});

test('changed to another ingredient: the line drops its old price', () => {
  const [u] = editParts([honey], [{ partId: 'honey', value: v('Table sugar', '1', 'lb', 'table') }], [line], opts).update;
  assert.ok(u.line?.name === 'Table sugar' && u.line.cost === undefined);
});

test('changed, with its line already off the batch: only the part is updated', () => {
  const [u] = editParts([honey], [{ partId: 'honey', value: v('Clover honey', '2', 'lb') }], [], opts).update;
  assert.equal(u.line, null);
});

test('cleared, or its line removed: the part and its line come off; the others stay', () => {
  assert.deepEqual(editParts([honey], [{ partId: 'honey', value: null }], [line], opts).remove, [{ entry: honey, lineId: 'line' }]);
  const change = editParts([honey, sugar], [{ partId: 'sugar', value: v('Table sugar', '4', 'oz', 'table') }], [line, line2], opts);
  assert.deepEqual(change.remove, [{ entry: honey, lineId: 'line' }]);
  assert.deepEqual(change.update.map((u) => u.entry.id), ['sugar']);
  assert.deepEqual(editParts([honey], [], [], opts).remove, [{ entry: honey, lineId: null }]);
});

// An import adds repeat additions up into one line: 4 oz and 8 oz of honey as 12 oz.
const total: IngredientLine = { ...line, id: 'total', quantity: '12', unit: 'oz', amount: '12 oz' };
const four: BatchEvent = { ...honey, id: 'four', partOf: undefined, quantity: '4', unit: 'oz', amount: '4 oz', ingredientLineId: 'total' };
const eight: BatchEvent = { ...honey, id: 'eight', quantity: '8', unit: 'oz', amount: '8 oz', ingredientLineId: 'total' };

test('a shared line: saved unchanged it stays; a new amount changes the total by the difference', () => {
  const edit = (value: ReturnType<typeof v> | null) => editParts([eight], [{ partId: 'eight', value }], [total], opts, [four, eight]);
  assert.deepEqual(edit(v('Clover honey', '8', 'oz', 'clover')).update[0].line, total);
  const [u] = edit(v('Clover honey', '10', 'oz', 'clover')).update;
  assert.ok(u.line?.quantity === '14' && u.line.amount === '14 oz' && u.entry.quantity === '10');
  assert.equal(edit(v('Clover honey', '1', 'lb', 'clover')).update[0].line?.quantity, '20', 'in another unit');
  const [gone] = edit(null).remove;
  assert.ok(gone.lineId === null && gone.line?.quantity === '4', 'cleared: the other addition stays listed');
});

test('a shared line whose entry is now something else: that gets a line of its own', () => {
  const [u] = editParts([eight], [{ partId: 'eight', value: v('Table sugar', '3', 'oz', 'table') }], [total], opts, [four, eight]).update;
  assert.equal(u.line?.quantity, '4');
  assert.ok(u.own?.name === 'Table sugar' && u.own.quantity === '3' && u.own.id !== 'total' && u.own.cost === undefined);
  assert.equal(u.entry.ingredientLineId, u.own?.id);
});

test('a shared line that has no number to work from is left alone', () => {
  assert.equal(adjustSharedLine({ ...total, quantity: 'some', unit: '' }, eight, null), null);
  const plain = { ...total, quantity: 'some', unit: '' };
  assert.deepEqual(editLine(plain, eight, { ...eight, quantity: '9' }, true), { line: plain });
});

test('waiting lines: not on the timeline yet, the same ingredient and amount first', () => {
  const lines: IngredientLine[] = [line2, { ...line, id: 'big', quantity: '3' }, { ...line, id: 'half', quantity: '0.5', stage: 'aging' }, line];
  const found = waitingLines(lines, [honey], { ingredient: 'clover honey', quantity: '8', unit: 'oz' }, 'primary');
  assert.deepEqual(found.map((w) => [w.line.id, w.same, w.exact]), [['half', true, true], ['big', true, false], ['line2', false, false]]);
});

test('already logged: an entry with no line, or a repeat from another stage; not equal doses of one stage', () => {
  const waiting: IngredientLine = { ...line, id: 'waiting', stage: 'aging' };
  assert.deepEqual(loggedMatches(waiting, [waiting], [{ ...honey, ingredientLineId: undefined }]).map((m) => [m.entry.id, m.extra]), [['honey', null]]);
  assert.deepEqual(loggedMatches(waiting, [waiting, line], [honey]).map((m) => m.extra?.id), ['line']);
  assert.deepEqual(loggedMatches({ ...waiting, stage: 'secondary' }, [line], [honey]), [], 'the same stage: a staggered dose');
  assert.deepEqual(loggedMatches({ ...waiting, quantity: '2' }, [line], [honey]), [], 'another amount: another addition');
  assert.deepEqual(loggedMatches(waiting, [waiting, line], [{ ...honey, deletedAt: 'x' }]), []);
});

test('matching the repeat an old Sugar added entry left: the extra line goes, and the import stays out of stock', () => {
  const waiting: IngredientLine = { ...line, id: 'waiting' };
  const parent: BatchEvent = { ...sweet, ingredientLineId: 'waiting', notFromStock: true };
  const [m] = loggedMatches(waiting, [waiting, line], [honey, parent]);
  const change = matchEntry(waiting, m, [waiting, line]);
  assert.deepEqual(change.lines.map((l) => l.id), ['waiting']);
  const [entry, old] = change.events;
  assert.ok(entry.ingredientLineId === 'waiting' && entry.notFromStock === true);
  assert.ok(old.id === 'sweet' && old.ingredientLineId === undefined && old.notFromStock === undefined);
});

test('matching an entry with another amount: the list says what went in; with none, it stays', () => {
  const waiting: IngredientLine = { ...line, id: 'waiting' };
  const match = (e: BatchEvent) => matchEntry(waiting, { entry: e, extra: null, stale: null }, [waiting]).lines[0].quantity;
  assert.equal(match({ ...honey, quantity: '2', amount: '2 lb' }), '2');
  assert.equal(match({ ...honey, quantity: '', unit: '' }), '1');
});
