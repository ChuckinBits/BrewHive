import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemType, needReason, nextVesselNames, vesselNamesLike, shoppingCounts, shoppingNeeds, shoppingText } from './shopping.ts';
import { ledgerFor } from './stock.ts';
import type { Batch, IngredientLine, LibraryIngredient, ShoppingItem, StockEntry } from '../db/types.ts';

const at = '2026-01-01T00:00:00Z';
const item = (id: string, name: string, lowStock: LibraryIngredient['lowStock'] = null): LibraryIngredient =>
  ({ id, name, category: 'other', defaultUnit: 'lb', notes: '', lowStock, createdAt: at, updatedAt: at, deletedAt: null }) as LibraryIngredient;
const buy = (ingredientId: string, quantity: number, unit: string): StockEntry =>
  ({ id: `s-${ingredientId}-${quantity}`, ingredientId, kind: 'purchase', date: '2026-01-02T09:00', quantity, unit, price: 10, note: '', createdAt: at, updatedAt: at, deletedAt: null }) as StockEntry;
const line = (id: string, name: string, amount: string, extra: Partial<IngredientLine> = {}): IngredientLine => ({ id, name, amount, ...extra }) as IngredientLine;
const batch = (id: string, name: string, status: Batch['status'], ingredients: IngredientLine[]): Batch => ({ id, name, status, ingredients, deletedAt: null }) as unknown as Batch;

const honey = item('honey', 'Clover honey', { quantity: 6, unit: 'lb' });
const yeast = item('yeast', 'Lalvin 71B', { quantity: 2, unit: 'packet' });
const goferm = item('goferm', 'Go-Ferm');
const water = item('water', 'Spring water');
const library = [honey, yeast, goferm, water];
const entries = [buy('honey', 9, 'lb'), buy('yeast', 1, 'packet'), { ...buy('goferm', 3, 'oz'), id: 'g1' }, { ...buy('goferm', 0, 'oz'), id: 'g2', kind: 'count', date: '2026-01-03T09:00' } as StockEntry];
const ledgers = new Map(library.filter((i) => i.id !== 'water').map((i) => [i.id, ledgerFor(i, entries, [], [])]));

const batches = [
  batch('b1', 'Strawberry Sunrise', 'planned', [line('l1', 'Clover honey', '12 lb', { ingredientId: 'honey' }), line('l2', 'Lalvin 71B', '1 packet')]),
  batch('b2', 'Bochet', 'secondary', [line('l3', 'Clover honey', '16 oz', { ingredientId: 'honey' })]),
  batch('b3', 'Old one', 'bottled', [line('l4', 'Clover honey', '20 lb', { ingredientId: 'honey' })]),
  batch('b4', 'Logged', 'primary', [line('l5', 'Clover honey', '20 lb', { ingredientId: 'honey' }), line('l6', 'Clover honey', '5 lb', { ingredientId: 'honey', notFromStock: true })]),
];

test('short for batches adds up across batches not yet logged; bottled, logged and bought-for-it lines are left out', () => {
  const { shown } = shoppingNeeds(library, ledgers, batches, new Set(['l5']), []);
  const h = shown.find((n) => n.ingredientId === 'honey')!;
  assert.equal(h.section, 'batches');
  assert.equal(h.short, 4, '12 lb + 16 oz = 13 lb needed, 9 lb on hand');
  assert.deepEqual(h.needs.map((n) => n.batchName), ['Strawberry Sunrise', 'Bochet']);
  assert.equal(needReason(h), '4 lb short for Strawberry Sunrise and Bochet · you have 9 lb');
});

test('low and out show in their own section; enough for batches but low still shows as low', () => {
  const { shown } = shoppingNeeds(library, ledgers, batches, new Set(['l5']), []);
  const y = shown.find((n) => n.ingredientId === 'yeast')!;
  assert.equal(y.section, 'stock', '1 packet covers the 1 packet needed, but it is under 2');
  assert.equal(needReason(y), 'Low, 1 packet left');
  const g = shown.find((n) => n.ingredientId === 'goferm')!;
  assert.equal(g.status, 'out');
  assert.equal(needReason(g), 'Out');
  assert.equal(g.lastBuy?.quantity, 3, 'the last purchase, not the count');
  assert.equal(shown.some((n) => n.ingredientId === 'water'), false, 'untracked: never on the list by itself');
  assert.deepEqual(shown.map((n) => n.name), ['Clover honey', 'Go-Ferm', 'Lalvin 71B'], 'batches first, then A to Z');
  assert.deepEqual(shoppingCounts(shown), { urgent: 2, low: 1 });
});

test('a hidden item stays hidden until why it is on the list changes', () => {
  const hiddenHoney: ShoppingItem = { id: 'h', kind: 'hidden', name: '', ingredientId: 'honey', key: 'batches:4', unit: '', note: '', done: false, createdAt: at, updatedAt: at, deletedAt: null } as ShoppingItem;
  const first = shoppingNeeds(library, ledgers, batches, new Set(['l5']), [hiddenHoney]);
  assert.equal(first.shown.some((n) => n.ingredientId === 'honey'), false);
  assert.equal(first.hidden.length, 1);
  const more = batches.map((b) => (b.id === 'b2' ? { ...b, ingredients: [line('l3', 'Clover honey', '3 lb', { ingredientId: 'honey' })] } : b));
  const after = shoppingNeeds(library, ledgers, more, new Set(['l5']), [hiddenHoney]);
  assert.equal(after.shown.find((n) => n.ingredientId === 'honey')?.short, 6, 'needing more brings it back');
});

test('copy as text: sections, amounts and reasons; ticked items left out', () => {
  const { shown } = shoppingNeeds(library, ledgers, batches, new Set(['l5']), []);
  const mine = [
    { id: 'm1', kind: 'item', name: 'Campden tablets', quantity: 1, unit: 'pack', note: 'for the cider', done: false, deletedAt: null },
    { id: 'm2', kind: 'item', name: 'Spring water', quantity: 2, unit: 'gal', note: '', done: true, deletedAt: null },
  ] as ShoppingItem[];
  assert.equal(
    shoppingText(shown, mine, 'Shopping list'),
    [
      'Shopping list',
      '',
      'Needed for batches',
      '- Clover honey, 4 lb (for Strawberry Sunrise, Bochet)',
      '',
      'Low or out',
      '- Go-Ferm (out)',
      '- Lalvin 71B (low, 1 packet left)',
      '',
      'Added by you',
      '- Campden tablets, 1 pack (for the cider)',
    ].join('\n'),
  );
});

test('new vessels are numbered on from the ones you have', () => {
  assert.deepEqual(nextVesselNames('Carboy 2', ['Carboy 1', 'Carboy 2', 'Bucket'], 2), ['Carboy 3', 'Carboy 4']);
  assert.deepEqual(nextVesselNames('Big carboy', ['Big carboy'], 1), ['Big carboy 2']);
  assert.deepEqual(nextVesselNames('1 gal jug (3)', ['1 gal jug (3)'], 1), ['1 gal jug (3) 2'], 'brackets in a name are matched as written');
  assert.deepEqual(nextVesselNames('Fermonster', ['Carboy 1'], 1), ['Fermonster'], 'a new name, one of it: as it is');
  assert.deepEqual(nextVesselNames('Fermonster', ['Carboy 1'], 2), ['Fermonster 1', 'Fermonster 2'], 'a new name, several: numbered from 1');
});

test('older items without a type: an ingredient when linked to one', () => {
  assert.equal(itemType({ ingredientId: 'x' }), 'ingredient');
  assert.equal(itemType({ ingredientId: null }), 'other');
  assert.equal(itemType({ type: 'gear', ingredientId: null }), 'gear');
});

test('names to add more under: the same type and size, without their numbers', () => {
  const v = (name: string, vesselType: string, capacityL: number | null) => ({ name, kind: 'vessel', vesselType, capacityL, deletedAt: null });
  const all = [v('Carboy 1', 'carboy', 18.927), v('Carboy 2', 'carboy', 18.93), v('Big carboy', 'carboy', 18.927), v('Jar A', 'jar', 3.785), v('Carboy 3', 'carboy', 22.7), { ...v('Old', 'carboy', 18.927), deletedAt: 'x' }];
  assert.deepEqual(vesselNamesLike(all, 'carboy', 18.927), ['Big carboy', 'Carboy']);
  assert.deepEqual(vesselNamesLike(all, 'jar', 3.785), ['Jar A']);
  assert.deepEqual(vesselNamesLike(all, 'bucket', 18.927), []);
});
