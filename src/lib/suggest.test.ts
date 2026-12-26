import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFERED_TYPES, styleForType, stylesFor, type BeverageType } from '../db/types.ts';
import { FLAVOR_COLORS, getFlavor, joinIcon } from '../icons/flavorColors.ts';
import { FLAVORS } from '../icons/flavors.ts';
import { mostlyBrews } from './mostlyBrews.ts';
import { defaultIcon, suggestFromIcon } from './suggest.ts';

test('mead: the icon gives a name and style', () => {
  assert.deepEqual(suggestFromIcon('maple', 'mead', ''), { name: 'Maple Acerglyn', style: 'Acerglyn' });
  assert.deepEqual(suggestFromIcon('traditional', 'mead', ''), { name: 'Traditional Mead', style: 'Traditional' });
  assert.equal(suggestFromIcon('orange', 'mead', '').style, 'Melomel');
  assert.equal(suggestFromIcon('pumpkin', 'mead', '').style, 'Metheglin');
  assert.equal(suggestFromIcon('vanilla', 'mead', '').style, 'Metheglin');
});

test('mead: a chosen style is kept and used in the name', () => {
  assert.deepEqual(suggestFromIcon('maple', 'mead', 'Melomel'), { name: 'Maple Melomel', style: 'Melomel' });
});

test('mead: hops are not malt, so they give a Metheglin and Grain gives a Braggot', () => {
  assert.equal(suggestFromIcon('hops', 'mead', '').style, 'Metheglin');
  assert.deepEqual(suggestFromIcon('grain', 'mead', ''), { name: 'Braggot', style: 'Braggot' });
  assert.deepEqual(suggestFromIcon('bubbles~gold', 'mead', ''), { name: 'Sparkling Mead', style: null }, 'bubbles say nothing of the style');
  assert.deepEqual(suggestFromIcon('traditional~splash', 'mead', ''), { name: 'Traditional Mead', style: 'Traditional' });
});

test('cider: the icon gives a name and style, and an apple only a name', () => {
  const cider = (icon: string) => Object.values(suggestFromIcon(icon, 'cider', ''));
  assert.deepEqual(cider('apple~red'), ['Apple Cider', null]);
  assert.deepEqual(cider('pear'), ['Perry', 'Perry']);
  assert.deepEqual(cider('raspberry'), ['Raspberry Cider', 'Fruit']);
  assert.deepEqual(cider('cinnamon'), ['Cinnamon Cider', 'Spiced']);
  assert.deepEqual(cider('hops'), ['Hopped Cider', 'Hopped']);
  assert.deepEqual(cider('traditional'), ['House Cider', null]);
  assert.deepEqual(cider('traditional~bochet'), ['Fire Cider', 'Fire cider']);
  assert.deepEqual(cider('sugar'), ['Applewine', 'Applewine']);
  assert.deepEqual(cider('sugar~brown'), ['New England Cider', 'New England']);
  assert.deepEqual(cider('snowflake'), ['Ice Cider', 'Ice cider']);
  assert.deepEqual(cider('grain'), ['Malted Cider', null]);
  assert.deepEqual(cider('maple'), ['Maple Cider', null]);
  assert.equal(suggestFromIcon('pear', 'cider', 'Fruit').name, 'Pear Cider', 'a pear with another style picked');
});

test('wine: grapes go by their color, and other fruit is Fruit wine', () => {
  const wine = (icon: string) => Object.values(suggestFromIcon(icon, 'wine', ''));
  assert.deepEqual(wine('grape'), ['Red Wine', 'Red']);
  assert.deepEqual(wine('grape~red'), ['Red Wine', 'Red']);
  assert.deepEqual(wine('grape~green'), ['White Wine', 'White']);
  assert.deepEqual(wine('grape~pink'), ['Rosé Wine', 'Rosé']);
  assert.deepEqual(wine('raspberry'), ['Raspberry Wine', 'Fruit wine']);
  assert.deepEqual(wine('elderflower'), ['Elderflower Wine', 'Country wine']);
  assert.deepEqual(wine('rose'), ['Rose Petal Wine', 'Country wine']);
  assert.deepEqual(wine('bubbles'), ['Sparkling Wine', 'Sparkling']);
  assert.deepEqual(wine('snowflake'), ['Ice Wine', 'Dessert']);
  assert.deepEqual(wine('traditional~splash'), ['House Wine', null]);
  assert.equal(suggestFromIcon('grape', 'wine', 'Fruit wine').name, 'Grape Wine', 'never "Fruit wine Wine"');
});

test('Freestyle and beer: a name, and only a style that was picked', () => {
  assert.deepEqual(suggestFromIcon('ginger', 'other', ''), { name: 'Ginger Brew', style: null });
  assert.deepEqual(suggestFromIcon('traditional~splash', 'other', ''), { name: 'House Brew', style: null });
  assert.deepEqual(suggestFromIcon('hops', 'beer', 'IPA'), { name: 'Hops Beer', style: 'IPA' });
  assert.equal(suggestFromIcon('hops', 'beer', 'Melomel').style, null, 'a mead style does not belong to beer');
});

test('every icon in every color suggests a style from the list, or none', () => {
  for (const f of FLAVORS) {
    for (const c of FLAVOR_COLORS[f.id] ?? [{ id: null }]) {
      for (const type of ['mead', 'cider', 'wine'] as const) {
        const icon = joinIcon(f.id, c.id);
        const { name, style } = suggestFromIcon(icon, type, '');
        assert.ok(name && !/undefined|  /.test(name), `${icon} ${type}: ${name}`);
        const listed = stylesFor(type) as { name: string }[];
        assert.ok(style === null || listed.some((s) => s.name === style), `${icon} ${type}: ${style}`);
      }
    }
  }
});

test('each type starts with an icon of its own', () => {
  const icons = OFFERED_TYPES.map((t) => defaultIcon(t.id));
  assert.deepEqual(icons, ['traditional', 'apple', 'grape', 'traditional~splash']);
  assert.deepEqual(icons.map((i) => getFlavor(i).label), ['Traditional', 'Green apple', 'Purple grape', 'Splash']);
});

test('what someone mostly brews: the most common kind, then the latest', () => {
  const b = (id: string, beverageType: BeverageType, startDate = '2026-01-01', parentId?: string) => ({ id, beverageType, startDate, parentId });
  assert.equal(mostlyBrews([]), 'mead');
  assert.equal(mostlyBrews([b('a', 'cider'), b('b', 'cider'), b('c', 'mead')]), 'cider');
  assert.equal(mostlyBrews([b('a', 'cider'), b('s1', 'mead'), b('s2', 'mead')], ['s1', 's2']), 'cider', 'samples do not count');
  assert.equal(mostlyBrews([b('a', 'wine', '2026-02-01'), b('b', 'mead')]), 'wine', 'between equals, the latest');
  assert.equal(mostlyBrews([b('a', 'wine'), b('b', 'cider'), b('c', 'cider'), b('w1', 'wine', '2026-01-01', 'a'), b('w2', 'wine', '2026-01-01', 'a')]), 'cider', 'the parts of a split do not count');
  assert.equal(mostlyBrews([b('a', 'beer'), b('b', 'beer'), b('c', 'wine')]), 'wine', 'only a kind that is offered');
});

test('switching type clears styles from another list, keeps custom ones', () => {
  assert.equal(styleForType('Melomel', 'beer'), '');
  assert.equal(styleForType('Stout', 'beer'), 'Stout');
  assert.equal(styleForType('Session cyser', 'wine'), 'Session cyser');
  assert.equal(styleForType('Melomel', 'cider'), '');
  assert.equal(styleForType('Session cyser', 'cider'), 'Session cyser');
  assert.equal(styleForType('Ice cider', 'mead'), '');
  assert.equal(styleForType('Heirloom', 'cider'), 'Heirloom');
  assert.equal(styleForType('Anything', 'other'), 'Anything');
});
