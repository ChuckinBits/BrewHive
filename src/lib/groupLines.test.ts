import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent, IngredientLine } from '../db/types.ts';
import { additionsText, groupRepeats } from './groupLines.ts';
import { ingredientTexts } from './share.ts';
import { sharedGroups } from './recipeShare.ts';

let n = 0;
const line = (name: string, quantity: string, unit: string, note = ''): IngredientLine => ({
  id: `l${n++}`,
  name,
  quantity,
  unit,
  amount: [quantity && `${quantity} ${unit}`.trim(), note].filter(Boolean).join(', '),
});
const rows = (lines: IngredientLine[]) => groupRepeats(lines).map((g) => `${g.name}|${g.lines.length}|${g.total}`);

test('the same ingredient added again is one row, where the first one is', () => {
  assert.deepEqual(rows([line('Honey', '3', 'lb'), line('Fermaid O', '0.9', 'g'), line('Water', '1', 'gal'), line('fermaid o ', '0.9', 'g')]), ['Honey|1|', 'Fermaid O|2|1.8 g', 'Water|1|']);
});

test('amounts that convert add up in the unit of the largest', () => {
  assert.deepEqual(rows([line('Honey', '8', 'oz'), line('Honey', '3', 'lb')]), ['Honey|2|3.5 lb']);
  assert.deepEqual(rows([line('Honey', '1/2', 'lb'), line('Honey', '1 1/2', 'lb')]), ['Honey|2|2 lb']);
  assert.deepEqual(rows([line('Nagardo', '0.076', 'g'), line('Nagardo', '0.076', 'g')]), ['Nagardo|2|0.152 g']);
  assert.deepEqual(rows([line('Yeast', '1', 'packet'), line('Yeast', '1', 'packet')]), ['Yeast|2|2 packets']);
});

test('amounts that do not convert, or have no number, stay on their own', () => {
  assert.deepEqual(rows([line('Honey', '3', 'lb'), line('Honey', '1', 'cup'), line('Honey', '1', 'lb')]), ['Honey|2|4 lb', 'Honey|1|']);
  assert.deepEqual(rows([line('Oak', '', '', 'some'), line('Oak', '', '', 'more')]), ['Oak|1|', 'Oak|1|']);
  const keys = groupRepeats([line('Honey', '3', 'lb'), line('Honey', '1', 'cup')]).map((g) => g.key);
  assert.equal(new Set(keys).size, 2);
});

test('logged additions come first, by date', () => {
  const [a, b, c] = [line('Honey', '1', 'lb'), line('Honey', '2', 'lb'), line('Honey', '3', 'lb')];
  const at = (date: string) => ({ date }) as BatchEvent;
  const [g] = groupRepeats([a, b, c], new Map([[c.id, at('2026-12-01T10:00')], [b.id, at('2026-12-05T10:00')]]));
  assert.deepEqual(g.lines, [c, b, a]);
});

test('how it goes in reads as separate additions', () => {
  assert.equal(additionsText([line('F', '0.9', 'g'), line('F', '0.9', 'g')]), 'in 2 additions of 0.9 g');
  assert.equal(additionsText([line('H', '3', 'lb'), line('H', '8', 'oz')]), 'in 2 additions: 3 lb, then 8 oz');
});

test('shared as one line, with notes kept', () => {
  assert.deepEqual(ingredientTexts([line('Fermaid O', '0.9', 'g'), line('Fermaid O', '0.9', 'g'), line('Fermaid O', '0.9', 'g'), line('Fermaid O', '0.9', 'g')]), ['3.6 g Fermaid O, in 4 additions of 0.9 g']);
  assert.deepEqual(ingredientTexts([line('Berries', '2', 'lb', 'frozen'), line('Berries', '1', 'lb', 'frozen')]), ['3 lb Berries, frozen, in 2 additions: 2 lb, then 1 lb']);
  assert.deepEqual(ingredientTexts([line('Berries', '2', 'lb', 'frozen'), line('Berries', '2', 'lb')]), ['4 lb Berries, in 2 additions: 2 lb (frozen), then 2 lb']);
  assert.deepEqual(ingredientTexts([line('Honey', '3', 'lb', 'raw')]), ['3 lb Honey, raw']);
});

test('a shared recipe lists them once per stage, each addition kept', () => {
  const honey = { name: 'Honey', quantity: '3', unit: 'lb' };
  const list = [honey, { name: 'Water', quantity: '1', unit: 'gal' }, { ...honey, stage: 'secondary' as const }, { ...honey, quantity: '8', unit: 'oz' }];
  const groups = sharedGroups(list);
  assert.deepEqual(groups.map((g) => g.amount), ['3.5 lb, in 2 additions: 3 lb, then 8 oz', '1 gal', '3 lb']);
  assert.deepEqual(groups[0].lines, [list[0], list[3]]);
});
