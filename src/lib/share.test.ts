import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Batch, IngredientLine, Recipe } from '../db/types.ts';
import { DESTINATIONS, batchFacts, captionText, cardFileName, countedLength, destinationOf, discordText, bbcodeText, fmtAgeFor, hashtags, includedText, ingredientSections, latelyWith, placeName, ingredientText, recipeFacts, redditText, shareText, textFor } from './share.ts';

const line = (name: string, quantity: string, unit: string, note = ''): IngredientLine => ({
  id: name,
  name,
  quantity,
  unit,
  amount: [quantity && `${quantity} ${unit}`.trim(), note].filter(Boolean).join(', '),
});

const bramble = {
  id: 'r1',
  createdAt: '',
  updatedAt: '',
  name: 'Bramble Melomel',
  beverageType: 'mead',
  style: 'Melomel',
  batchSizeL: 3.785,
  targetOG: 1.115,
  targetFG: 1.01,
  ingredients: [line('Clover honey', '3', 'lb'), line('Blackberries', '2', 'lb', 'frozen'), line('Spring water', '1', 'gal', 'topped up'), line('Lalvin EC-1118', '1', 'packet')],
  steps: ['Thaw the blackberries.', '  ', 'Pitch the yeast.'],
  icon: 'blackberry',
  color: '#4A2A5E',
  rating: 9,
  notes: 'Deep purple and jammy.',
  isPublished: false,
  ageFor: { amount: 6, unit: 'months' },
} as unknown as Recipe;

test('ages read naturally, long and short', () => {
  assert.equal(fmtAgeFor({ amount: 6, unit: 'months' }), '6 months');
  assert.equal(fmtAgeFor({ amount: 1, unit: 'months' }), '1 month');
  assert.equal(fmtAgeFor({ amount: 3, unit: 'weeks' }, true), '3 wk');
  assert.equal(fmtAgeFor({ amount: 1.5, unit: 'months' }, true), '1.5 mo');
  assert.equal(fmtAgeFor(null), '');
  assert.equal(fmtAgeFor({ amount: 0, unit: 'weeks' }), '');
});

test('ingredients read as written in a recipe, with their note after a comma', () => {
  assert.equal(ingredientText(line('Clover honey', '3', 'lb')), '3 lb Clover honey');
  assert.equal(ingredientText(line('Blackberries', '2', 'lb', 'frozen')), '2 lb Blackberries, frozen');
  assert.equal(ingredientText({ id: 'x', name: 'Oak', amount: 'a handful' }), 'a handful Oak');
  assert.equal(ingredientText({ id: 'x', name: 'Raisins', amount: '' }), 'Raisins');
});

test('a recipe shares its targets, age, ingredients and steps, never its costs', () => {
  const facts = recipeFacts(bramble, '1 gal');
  assert.equal(facts.subtitle, 'Mead · Melomel · 1 gal');
  assert.deepEqual(
    facts.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.115', 'FG 1.010', 'ABV 13.8%', 'Age 6 mo'],
  );
  assert.deepEqual(facts.steps, ['Thaw the blackberries.', 'Pitch the yeast.']);
  assert.ok(!JSON.stringify(facts).includes('cost'));
});

test('a recipe aiming at an ABV shows the FG it should finish near', () => {
  const facts = recipeFacts({ ...bramble, targetMode: 'abv', targetAbv: 12, ageFor: null }, '1 gal');
  assert.deepEqual(
    facts.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.115', 'ABV 12.0%', 'FG ≈ 1.024'],
  );
});

test('copied text has the stats on one line, and notes and rating only when turned on', () => {
  const facts = recipeFacts(bramble, '1 gal');
  const off = shareText(facts, { notes: false, rating: false });
  assert.equal(
    off,
    [
      'Bramble Melomel',
      'Mead · Melomel · 1 gal',
      'OG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo',
      '',
      'Ingredients',
      '- 3 lb Clover honey',
      '- 2 lb Blackberries, frozen',
      '- 1 gal Spring water, topped up',
      '- 1 packet Lalvin EC-1118',
      '',
      'Steps',
      '1. Thaw the blackberries.',
      '2. Pitch the yeast.',
      '',
      'Made with BrewHive · brewhive.app',
    ].join('\n'),
  );
  const on = shareText(facts, { notes: true, rating: true });
  assert.ok(on.includes('Rated 9/10'));
  assert.ok(on.includes('\nNotes\nDeep purple and jammy.\n'));
});

test('a batch shares what it was measured at, its dates and the recipe it came from', () => {
  const batch = { ...bramble, name: 'Bramble Melomel #2', status: 'bottled', startDate: '2026-03-02', recipeId: 'r1', volumeL: 3.785, rating: null, notes: '' } as unknown as Batch;
  const facts = batchFacts({ batch, volume: '1 gal', og: 1.114, sg: 1.008, abv: 13.9, final: true, estimated: false, bottled: '2026-09-20', recipeName: 'Bramble Melomel', steps: [] });
  assert.deepEqual(
    facts.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.114', 'FG 1.008', 'ABV 13.9%'],
  );
  assert.deepEqual(facts.details, ['Started Mar 2, 2026 · Bottled Sep 20, 2026', 'From the recipe Bramble Melomel']);
  const text = shareText(facts, { notes: true, rating: true });
  assert.ok(text.includes('OG 1.114 → FG 1.008 · 13.9% ABV'));
  assert.ok(!text.includes('Rated'), 'no rating when the batch has none');

  const fermenting = batchFacts({ batch: { ...batch, status: 'primary' }, volume: '1 gal', og: 1.114, sg: 1.05, abv: 8.4, final: false, estimated: true, bottled: null, recipeName: null, steps: [] });
  assert.deepEqual(
    fermenting.stats.map((s) => `${s.label} ${s.value}`),
    ['OG 1.114', 'Gravity 1.050', 'ABV so far ≈ 8.4%'],
  );
});

test('the image file is named after the recipe', () => {
  assert.equal(cardFileName('Bramble Melomel #2'), 'bramble-melomel-2-brewhive.png');
  assert.equal(cardFileName('Crème Brûlée Bochet'), 'creme-brulee-bochet-brewhive.png');
  assert.equal(cardFileName('###'), 'recipe-brewhive.png');
});

test('hashtags follow what it is, with its style', () => {
  assert.deepEqual(hashtags(recipeFacts(bramble, '1 gal')), ['#mead', '#meadmaking', '#homebrew', '#melomel', '#brewhive']);
  assert.deepEqual(hashtags(recipeFacts({ ...bramble, beverageType: 'cider', style: 'Cider' } as Recipe, '1 gal')), ['#cider', '#cidermaking', '#homebrew', '#brewhive']);
  const cider = (style: string) => hashtags(recipeFacts({ ...bramble, beverageType: 'cider', style } as Recipe, '1 gal'))[3];
  assert.deepEqual(['English', 'Ice cider', 'Applewine', 'Perry'].map(cider), ['#englishcider', '#icecider', '#applewine', '#perry']);
});

test('Reddit keeps each line apart, with bold headings and a small link', () => {
  const text = redditText(recipeFacts(bramble, '1 gal'), { notes: false, rating: false });
  assert.ok(text.startsWith('**Bramble Melomel**\n\nMead · Melomel · 1 gal\n\nOG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo\n\n**Ingredients**\n\n- 3 lb Clover honey\n- 2 lb Blackberries, frozen'));
  assert.ok(text.includes('**Steps**\n\n1. Thaw the blackberries.\n2. Pitch the yeast.'));
  assert.ok(text.endsWith('^(Made with [BrewHive](https://brewhive.app))'));
  // Lines in one block end in two spaces, Reddit's line break.
  const batch = batchFacts({ batch: { ...bramble, name: 'B #2', status: 'bottled', startDate: '2026-03-02', notes: '' } as unknown as Batch, volume: '1 gal', og: 1.1, sg: 1.0, abv: 13.1, final: true, estimated: false, bottled: '2026-09-20', recipeName: 'Bramble Melomel', steps: [] });
  assert.ok(redditText(batch, { notes: false, rating: false }).includes('Mead · Melomel · 1 gal  \nStarted Mar 2, 2026 · Bottled Sep 20, 2026  \nFrom the recipe Bramble Melomel'));
});

test('Discord and forums get their own formatting', () => {
  const facts = recipeFacts(bramble, '1 gal');
  const discord = discordText(facts, { notes: true, rating: true });
  assert.ok(discord.startsWith('**Bramble Melomel**\nMead · Melomel · 1 gal\n'));
  assert.ok(discord.includes('Rated 9/10') && discord.endsWith('-# Made with BrewHive · <https://brewhive.app>'));
  const bb = bbcodeText(facts, { notes: false, rating: false });
  assert.ok(bb.includes('[b]Ingredients[/b]\n[list]\n[*]3 lb Clover honey\n'));
  assert.ok(bb.includes('[list=1]\n[*]Thaw the blackberries.\n[*]Pitch the yeast.\n[/list]'));
  assert.ok(bb.endsWith('Made with [url=https://brewhive.app]BrewHive[/url]'));
});

test('a caption fits the place it is going, leaving out the least needed first', () => {
  const facts = recipeFacts(bramble, '1 gal');
  const long = captionText(facts, { notes: true, rating: false }, 2200);
  assert.ok(long.includes('Ingredients:\n• 3 lb Clover honey') && long.includes('Deep purple') && long.endsWith('#mead #meadmaking #homebrew #melomel #brewhive'));
  for (const limit of [500, 300, 280, 150]) {
    const text = captionText(facts, { notes: true, rating: true }, limit);
    assert.ok(text.length <= limit, `${limit}: ${text.length}`);
    assert.ok(text.startsWith('Bramble Melomel'));
  }
  const x = captionText(facts, { notes: true, rating: true }, 280);
  assert.ok(!x.includes('Ingredients') && x.includes('13.8% ABV') && x.includes('#mead'));
});

test('every destination makes text within its limit', () => {
  const facts = recipeFacts({ ...bramble, steps: Array.from({ length: 30 }, (_, i) => `Step number ${i + 1}, which goes on for a while to make it long.`) }, '1 gal');
  for (const d of DESTINATIONS) {
    const text = textFor(d, facts, { notes: true, rating: true });
    assert.ok(text.startsWith('Bramble Melomel') || text.startsWith('**Bramble') || text.startsWith('[b]Bramble'), d.id);
    if (d.limit) assert.ok(text.length <= d.limit, `${d.id}: ${text.length} > ${d.limit}`);
    assert.ok(!/\$|cost|price/i.test(text), `${d.id} has no costs`);
  }
  assert.equal(destinationOf('nowhere').id, 'instagram');
  assert.ok(textFor(destinationOf('nostr'), facts, { notes: false, rating: false }).endsWith('#mead #meadmaking #homebrew #melomel #brewhive'));
});

// Ingredients by stage, a Steps switch, and captions that carry the steps a card leaves out.
const cyser = {
  ...bramble,
  name: 'Orchard Cyser',
  style: 'Cyser',
  ingredients: [line('Apple juice', '1', 'gal'), { ...line('Cinnamon sticks', '1', ''), stage: 'secondary' }, line('Lalvin D47', '1', 'packet'), { ...line('Oak cubes', '1', 'oz'), stage: 'aging' }],
  steps: ['Mix.', 'Pitch.', 'Rack onto the cinnamon.'],
} as unknown as Recipe;

test('ingredients are split by stage only when some go in after Primary', () => {
  assert.deepEqual(ingredientSections(bramble.ingredients), []);
  assert.deepEqual(ingredientSections(cyser.ingredients), [
    { label: 'Primary', items: ['1 gal Apple juice', '1 packet Lalvin D47'] },
    { label: 'Secondary', items: ['1 Cinnamon sticks'] },
    { label: 'Aging', items: ['1 oz Oak cubes'] },
  ]);
  const facts = recipeFacts(cyser, '1 gal');
  const off = { notes: false, rating: false };
  assert.ok(shareText(facts, off).includes('Ingredients\nPrimary:\n- 1 gal Apple juice\n- 1 packet Lalvin D47\nSecondary:\n- 1 Cinnamon sticks\nAging:\n- 1 oz Oak cubes'));
  assert.ok(captionText(facts, off).includes('Ingredients:\nPrimary:\n• 1 gal Apple juice'));
  assert.ok(redditText(facts, off).includes('**Ingredients**\n\n*Primary*\n\n- 1 gal Apple juice\n- 1 packet Lalvin D47\n\n*Secondary*\n\n- 1 Cinnamon sticks'));
  assert.ok(discordText(facts, off).includes('**Ingredients**\n*Primary*\n- 1 gal Apple juice'));
  assert.ok(bbcodeText(facts, off).includes('[b]Ingredients[/b]\n[i]Primary[/i]\n[list]\n[*]1 gal Apple juice\n[*]1 packet Lalvin D47\n[/list]\n[i]Secondary[/i]'));
  assert.ok(!shareText(recipeFacts(bramble, '1 gal'), off).includes('Primary'));
});

test('the Steps switch takes the steps out of every text, and they are in unless turned off', () => {
  const facts = recipeFacts(cyser, '1 gal');
  for (const d of DESTINATIONS) {
    const on = textFor(d, facts, { notes: false, rating: false });
    const off = textFor(d, facts, { notes: false, rating: false, steps: false });
    if (!d.limit || d.limit >= 2000) assert.ok(on.includes('Rack onto the cinnamon.'), `${d.id} has the steps`);
    assert.ok(!off.includes('Rack onto the cinnamon.') && !/Steps/.test(off), `${d.id} leaves them out`);
  }
});

test('a short caption carries the steps the card leaves out, or none when even those do not fit', () => {
  const facts = recipeFacts({ ...cyser, ingredients: [], steps: Array.from({ length: 10 }, (_, i) => `Do part ${i + 1}.`) }, '1 gal');
  const all = captionText(facts, { notes: false, rating: false, stepsShown: 6 }, 2200);
  assert.ok(all.includes('Steps:\n1. Do part 1.\n') && all.includes('10. Do part 10.'));
  const rest = captionText(facts, { notes: false, rating: false, stepsShown: 6 }, 240);
  assert.ok(rest.includes('More steps:\n7. Do part 7.\n8. Do part 8.\n9. Do part 9.\n10. Do part 10.') && !rest.includes('1. Do part 1.'), rest);
  assert.ok(rest.length <= 240);
  const none = captionText(facts, { notes: false, rating: false, stepsShown: 1 }, 120);
  assert.ok(!none.includes('Do part'));
  assert.ok(captionText(facts, { notes: false, rating: false }, 240).indexOf('Do part') === -1, 'without knowing what the card shows, no partial list');
});

test('the recipe link and name go before the last line, as each place writes links', () => {
  const link = `https://brewhive.app/app/#/r/1${'x'.repeat(600)}`;
  const facts = recipeFacts(bramble, '1 gal');
  const options = { notes: false, rating: false, steps: true, link, by: 'Chuck' };
  assert.ok(shareText(facts, options).endsWith(`Add this recipe to BrewHive: ${link}\n\nShared by Chuck\nMade with BrewHive · brewhive.app`));
  assert.ok(redditText(facts, options).includes(`[Add this recipe to BrewHive](${link})`));
  assert.ok(discordText(facts, options).includes(`(<${link}>)`));
  // A public link goes in bare, as Discord shows no preview for one in angle brackets.
  assert.ok(discordText(facts, { ...options, previews: true }).includes(`: ${link}\n`));
  assert.ok(bbcodeText(facts, options).includes(`[url=${link}]Add this recipe to BrewHive[/url]`));
  for (const d of DESTINATIONS) {
    const text = textFor(d, facts, options);
    assert.equal(text.includes(link), !d.noLinks, d.id);
    if (d.limit) assert.ok(countedLength(text, d.linkCounts) <= d.limit, d.id);
    assert.ok(!textFor(d, facts, { ...options, link: undefined }).includes('#/r/'), d.id);
  }
});

test('a link counts the same however long, where the place shortens links', () => {
  assert.equal(countedLength('Hi https://a.b/cccccccccccccccccccccccccccccccc', 23), 26);
  assert.equal(countedLength('Hi https://a.b/c'), 16);
});

test('chat apps are one place, also for whoever shared to one of them before', () => {
  assert.equal(DESTINATIONS.length, 16);
  for (const id of ['whatsapp', 'signal', 'telegram', 'messages']) assert.equal(destinationOf(id).id, 'messages');
  assert.equal(placeName(destinationOf('messages')), 'a chat');
  assert.equal(placeName(destinationOf('story')), 'Story');
});

test('the places used lately: newest first, each once, three at most', () => {
  assert.deepEqual(latelyWith(undefined, 'x'), ['x']);
  assert.deepEqual(latelyWith(['x', 'reddit', 'nostr'], 'discord'), ['discord', 'x', 'reddit']);
  assert.deepEqual(latelyWith(['x', 'reddit', 'nostr'], 'reddit'), ['reddit', 'x', 'nostr']);
});

test('what goes along, in a line', () => {
  assert.equal(includedText({ steps: true, notes: false, 'your name': false }), 'Ingredients and steps, without notes or your name.');
  assert.equal(includedText({ steps: true, 'recipe link': true, notes: false, rating: false, 'your name': false }), 'Ingredients, steps and recipe link, without notes, rating or your name.');
  assert.equal(includedText({ steps: true, notes: undefined, 'your name': true }), 'Ingredients, steps and your name.');
  assert.equal(includedText({}), 'Ingredients.');
});
