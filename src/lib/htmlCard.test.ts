import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlCard, htmlPage } from './htmlCard.ts';
import type { ShareFacts } from './share.ts';

const facts = {
  kind: 'recipe',
  name: 'Tom & <b>Jerry</b>',
  subtitle: 'Mead · 1 gal',
  details: [],
  stats: [{ label: 'OG', value: '1.115' }, { label: 'FG', value: '1.010' }, { label: 'ABV', value: '13.8%' }, { label: 'Age', value: '6 mo' }],
  ingredients: ['3 lb "Raw" honey'],
  ingredientStages: [],
  steps: ['Mix.', '<script>alert(1)</script>'],
  notes: 'One\nTwo',
  rating: 9,
} as unknown as ShareFacts;
const card = (options = {}, more = {}) => htmlCard({ facts, options: { notes: false, rating: false, ...options }, theme: 'light', color: '#4a2a5e', art: '', ...more });

test('the HTML card has the recipe, with everything in it escaped', () => {
  const html = card();
  assert.ok(html.includes('Tom &amp; &lt;b&gt;Jerry&lt;/b&gt;') && html.includes('3 lb &quot;Raw&quot; honey'));
  assert.ok(html.includes('OG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo'));
  assert.ok(!/<script|<b>|<img|src=|url\(|class=/.test(html));
  assert.match(html, /^<div style="[^"]*border-top:8px solid #4a2a5e/);
});

test('notes, rating, steps, the button and the name only when chosen', () => {
  assert.ok(!/Two|Rated|Add to BrewHive|Shared by/.test(card()));
  const all = card({ notes: true, rating: true, link: 'https://brewhive.app/app/#/r/1abc', by: 'A "B"' });
  assert.ok(all.includes('One<br>Two') && all.includes('Rated 9/10') && all.includes('Shared by A &quot;B&quot; · Made with'));
  assert.ok(all.includes('<a href="https://brewhive.app/app/#/r/1abc" '));
  assert.ok(!card({ steps: false }).includes('Mix.'));
});

test('a color that isn’t one can’t get into the styles', () => {
  assert.ok(!card({}, { color: 'red;background:url(//x)' }).includes('url('));
});

test('as a page, it has a title and says its characters are UTF-8', () => {
  assert.match(htmlPage(facts.name, card()), /^<!DOCTYPE html>[\s\S]*charset="utf-8"[\s\S]*<title>Tom &amp; &lt;b&gt;Jerry&lt;\/b&gt;<\/title>/);
});
