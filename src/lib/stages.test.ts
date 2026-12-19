import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchEvent, BatchStatus, IngredientLine } from '../db/types.ts';
import { addedLines, rackStages, stageAfterRemoving, currentIngredientStage, ingredientStageAt, statusAt, groupByStage, joinAmount, splitAmount, timelineSections, entryFromLine, lineFromEntry } from './stages.ts';

const base = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '', deletedAt: null };
const line = (id: string, stage?: IngredientLine['stage'], amount = ''): IngredientLine => ({ id, name: id, amount, stage });
const ev = (id: string, date: string, patch: Partial<BatchEvent> = {}): BatchEvent => ({ ...base, id, batchId: 'b', type: 'note', date, value: null, note: '', ...patch });
const stage = (id: string, date: string, from: BatchStatus, to: BatchStatus) => ev(id, date, { type: 'status', fromStatus: from, toStatus: to });

test('racking offers to move on a stage: from Primary to Secondary or Aging, from Secondary to Aging', () => {
  assert.deepEqual(rackStages('primary'), ['secondary', 'aging']);
  assert.deepEqual(rackStages('secondary'), ['aging']);
  for (const s of ['planned', 'aging', 'bottled', 'archived', 'split'] as BatchStatus[]) assert.deepEqual(rackStages(s), [], s);
});

test('ingredients group by stage in stage order, skipping empty stages; old lines count as Primary', () => {
  const groups = groupByStage([line('raisins', 'secondary'), line('honey'), line('sugar', 'bottling'), line('yeast', 'primary')]);
  assert.deepEqual(
    groups.map((g) => [g.stage, g.lines.map((l) => l.id)]),
    [
      ['primary', ['honey', 'yeast']],
      ['secondary', ['raisins']],
      ['bottling', ['sugar']],
    ],
  );
});

test('the current ingredient stage: none while planned, Bottling once bottled', () => {
  assert.equal(currentIngredientStage('planned'), null);
  assert.equal(currentIngredientStage('primary'), 'primary');
  assert.equal(currentIngredientStage('aging'), 'aging');
  assert.equal(currentIngredientStage('bottled'), 'bottling');
});

test('an ingredient counts as added while a timeline entry points at it', () => {
  const entry = ev('e1', '2026-11-05T10:00', { type: 'ingredient', ingredientLineId: 'honey' });
  assert.equal(addedLines([entry]).get('honey')?.id, 'e1');
  assert.equal(addedLines([{ ...entry, deletedAt: '2026-11-06T00:00:00Z' }]).has('honey'), false);
});

test('amounts split back into quantity and unit, keeping unusual text whole', () => {
  assert.deepEqual(splitAmount(line('a', undefined, '3 lb')), { quantity: '3', unit: 'lb' });
  assert.deepEqual(splitAmount(line('a', undefined, '1/2 tsp')), { quantity: '1/2', unit: 'tsp' });
  assert.deepEqual(splitAmount(line('a', undefined, '2')), { quantity: '2', unit: '' });
  assert.deepEqual(splitAmount(line('a', undefined, 'to 1 gal')), { quantity: 'to 1 gal', unit: '' });
  assert.deepEqual(splitAmount(line('a', undefined, '4 g, split in 3')), { quantity: '4 g, split in 3', unit: '' });
  assert.equal(joinAmount('3', 'lb'), '3 lb');
  assert.equal(joinAmount('2', ''), '2');
  assert.equal(joinAmount('', 'lb'), '', 'no quantity, no amount');
});

test('the timeline splits into stage sections, newest first, each stage entry opening its section', () => {
  const events = [
    ev('pitch', '2026-11-01T10:00'),
    ev('reading', '2026-11-05T10:00'),
    stage('to-sec', '2026-11-10T10:00', 'primary', 'secondary'),
    ev('rack', '2026-11-10T11:00'),
    stage('to-aging', '2026-11-20T10:00', 'secondary', 'aging'),
  ];
  assert.deepEqual(
    timelineSections(events, 'aging').map((s) => [s.stage, s.events.map((e) => e.id)]),
    [
      ['aging', ['to-aging']],
      ['secondary', ['rack', 'to-sec']],
      ['primary', ['reading', 'pitch']],
    ],
  );
});

test('a timeline with no stage entries is one section in the batch\'s stage', () => {
  assert.deepEqual(
    timelineSections([ev('a', '2026-11-01T10:00')], 'aging').map((s) => s.stage),
    ['aging'],
  );
});

test('a batch logged in a later stage keeps its OG and FG in Primary', () => {
  const events = [
    ev('og', '2026-09-01T00:00', { type: 'gravity', value: 1.1, og: true }),
    ev('fg', '2026-10-01T12:00', { type: 'gravity', value: 1.01, final: true }),
    ev('oak', '2026-10-15T12:00', { type: 'ingredient' }),
  ];
  assert.deepEqual(
    timelineSections(events, 'aging').map((s) => [s.stage, s.events.map((e) => e.id)]),
    [
      ['aging', ['oak']],
      ['primary', ['fg', 'og']],
    ],
  );
  // Entries on the start date, between the OG and FG, stay in Primary too: no Bottled section between.
  const bottled = [
    ev('og', '2026-09-01T00:00', { type: 'gravity', value: 1.1, og: true }),
    ev('fermaid', '2026-09-01T12:00', { type: 'ingredient' }),
    ev('ph', '2026-09-01T12:05', { type: 'ph', value: 3.6 }),
    ev('fg', '2026-10-01T12:00', { type: 'gravity', value: 1.01, final: true }),
    ev('label', '2026-11-01T12:00', { type: 'note' }),
  ];
  assert.deepEqual(
    timelineSections(bottled, 'bottled').map((s) => [s.stage, s.events.map((e) => e.id)]),
    [
      ['bottled', ['label']],
      ['primary', ['fg', 'ph', 'fermaid', 'og']],
    ],
  );
  // Without an FG, only the OG is Primary.
  assert.deepEqual(timelineSections(bottled.filter((e) => e.id !== 'fg'), 'bottled').map((s) => [s.stage, s.events.length]), [['bottled', 3], ['primary', 1]]);
  // With history added afterwards, the first change recording "from Bottled" still starts in Primary.
  const logged = [...events.slice(0, 1), stage('to-sec', '2026-09-20T10:00', 'bottled', 'secondary')];
  assert.deepEqual(timelineSections(logged, 'bottled').map((s) => s.stage), ['secondary', 'primary']);
  // With history, the stage changes decide: no OG or FG pulled back into Primary between other entries.
  const history = [
    ev('og', '2026-09-01T00:00', { type: 'gravity', value: 1.1, og: true }),
    ev('read', '2026-09-10T12:00', { type: 'gravity', value: 1.04 }),
    ev('fg', '2026-09-20T12:00', { type: 'gravity', value: 1.0, final: true }),
    stage('to-aging', '2026-10-01T10:00', 'secondary', 'aging'),
  ];
  assert.deepEqual(
    timelineSections(history, 'aging').map((s) => [s.stage, s.events.map((e) => e.id)]),
    [
      ['aging', ['to-aging']],
      ['secondary', ['fg', 'read', 'og']],
    ],
  );
});

test('old stage entries without a stored stage are read from their wording', () => {
  const old = ev('old', '2026-11-10T10:00', { type: 'status', note: 'Moved to Aging' });
  assert.deepEqual(
    timelineSections([ev('a', '2026-11-01T10:00'), old], 'aging').map((s) => s.stage),
    ['aging', 'primary'],
  );
});

test('the unit list is A to Z after "no unit", with each short form spelled out', async () => {
  const { INGREDIENT_UNITS, unitLabel } = await import('../db/types.ts');
  const names = INGREDIENT_UNITS.slice(1).map((u) => u.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  assert.equal(unitLabel(INGREDIENT_UNITS[0]), 'No unit (a count)');
  assert.equal(unitLabel(INGREDIENT_UNITS.find((u) => u.id === 'lb')!), 'Pound (lb)');
  assert.equal(unitLabel(INGREDIENT_UNITS.find((u) => u.id === 'cup')!), 'Cup');
});

test('a timeline entry and its ingredient line carry the same name, amount and library link', () => {
  const line = { id: 'l1', name: 'Honey', amount: '3 lb', quantity: '3', unit: 'lb', stage: 'primary' as const, ingredientId: 'i1', cost: { price: 24.99, quantity: 12, unit: 'lb' } };
  assert.deepEqual(entryFromLine(line), { ingredient: 'Honey', amount: '3 lb', quantity: '3', unit: 'lb', ingredientId: 'i1', dose: undefined }, 'no dose: an old one on the entry is cleared');
  const dosed = { id: 'l2', name: 'Nagardo', amount: '20 mg/L (0.38 g)', quantity: '0.38', unit: 'g', dose: { quantity: '20', unit: 'mg/L' as const } };
  assert.deepEqual(entryFromLine(dosed).dose, dosed.dose, 'a dose goes with it');
  assert.deepEqual(lineFromEntry(line, entryFromLine(dosed)).dose, dosed.dose, 'and back');
  const less = lineFromEntry(line, { ingredient: 'Honey', amount: '2.5 lb', quantity: '2.5', unit: 'lb', ingredientId: 'i1' });
  assert.equal(less.amount, '2.5 lb');
  assert.equal(less.stage, 'primary', 'keeps its stage');
  assert.deepEqual(less.cost, line.cost, 'keeps the price it was saved with');
  const other = lineFromEntry(line, { ingredient: 'Clover honey', amount: '3 lb', quantity: '3', unit: 'lb', ingredientId: 'i2' });
  assert.equal(other.name, 'Clover honey');
  assert.equal(other.cost, undefined, 'another ingredient drops the old price');
});

test('statusAt finds the stage on a date from stage changes', () => {
  const change = (date: string, fromStatus: BatchEvent['fromStatus'], toStatus: BatchEvent['toStatus']) => ({ id: date, batchId: 'b', type: 'status', date, value: null, note: '', fromStatus, toStatus, createdAt: '', updatedAt: '' }) as BatchEvent;
  const entries = [change('2026-03-01T09:00', 'primary', 'secondary'), change('2026-05-01T09:00', 'secondary', 'bottled')];
  assert.equal(statusAt('2026-02-10T12:00', 'bottled', entries), 'primary');
  assert.equal(statusAt('2026-03-01T09:00', 'bottled', entries), 'secondary');
  assert.equal(statusAt('2026-04-01T12:00', 'bottled', entries), 'secondary');
  assert.equal(statusAt('2026-06-01T12:00', 'bottled', entries), 'bottled');
  assert.equal(ingredientStageAt('2026-02-10T12:00', 'bottled', entries, '2026-07-01'), 'primary');
  assert.equal(ingredientStageAt('2026-04-01T12:00', 'bottled', entries, '2026-07-01'), 'secondary');
  assert.equal(ingredientStageAt('2026-06-01T12:00', 'bottled', entries, '2026-07-01'), 'bottling', 'bottled on the timeline by then');
  // Logged as Bottled, history added after: its first change says it came from Bottled.
  const logged = [change('2026-03-01T09:00', 'bottled', 'secondary'), change('2026-05-01T09:00', 'secondary', 'bottled')];
  assert.equal(statusAt('2026-02-10T12:00', 'bottled', logged), 'primary');
    // No stage changes: the batch's stage now, or Primary up to its FG.
  assert.equal(statusAt('2026-02-10T12:00', 'aging', []), 'aging');
  const fg = { ...change('2026-03-01T09:00', undefined, undefined), type: 'gravity', value: 1.0, final: true } as BatchEvent;
  assert.equal(statusAt('2026-02-10T12:00', 'aging', [fg]), 'primary');
  assert.equal(statusAt('2026-04-10T12:00', 'aging', [fg]), 'aging');
});

test('removing the latest stage change moves the batch back a stage', () => {
  const change = (id: string, date: string, fromStatus: BatchEvent['fromStatus'], toStatus: BatchEvent['toStatus']) =>
    ({ id, batchId: 'b', type: 'status', date, value: null, note: '', fromStatus, toStatus, createdAt: date, updatedAt: date }) as BatchEvent;
  const toSecondary = change('s', '2026-03-01T09:00', 'primary', 'secondary');
  const toAging = change('a', '2026-05-01T09:00', 'secondary', 'aging');
  // The latest: back to the stage of the change before it.
  assert.equal(stageAfterRemoving(toAging, 'aging', [toSecondary, toAging]), 'secondary');
  // The only one: back to where it moved from.
  assert.equal(stageAfterRemoving(toSecondary, 'secondary', [toSecondary]), 'primary');
  assert.equal(stageAfterRemoving(change('p', '2026-02-01T09:00', 'planned', 'primary'), 'primary', []), 'planned');
  // Not the latest: the batch stays.
  assert.equal(stageAfterRemoving(toSecondary, 'aging', [toSecondary, toAging]), null);
  // The batch has since moved on with the stage buttons (not to this entry's stage): it stays.
  assert.equal(stageAfterRemoving(toAging, 'bottled', [toSecondary, toAging]), null);
  // A "from" that comes later (a batch logged as Bottled, history added after) means Primary.
  assert.equal(stageAfterRemoving(change('x', '2026-03-01T09:00', 'bottled', 'secondary'), 'secondary', []), 'primary');
  // Not a stage entry: nothing to do.
  assert.equal(stageAfterRemoving({ ...toAging, type: 'note' } as BatchEvent, 'aging', [toAging]), null);
});

test('ingredientStageAt follows the batch stage, but only Aging and Bottling it knows about', () => {
  const change = (date: string, fromStatus: BatchEvent['fromStatus'], toStatus: BatchEvent['toStatus']) => ({ id: date, batchId: 'b', type: 'status', date, value: null, note: '', fromStatus, toStatus, createdAt: '', updatedAt: '' }) as BatchEvent;
  const history = [change('2026-03-01T09:00', 'primary', 'secondary'), change('2026-04-01T09:00', 'secondary', 'aging'), change('2026-06-01T09:00', 'aging', 'bottled')];
  const today = '2026-07-01';
  assert.equal(ingredientStageAt('2026-02-01T12:00', 'bottled', history, today), 'primary');
  assert.equal(ingredientStageAt('2026-03-10T12:00', 'bottled', history, today), 'secondary');
  assert.equal(ingredientStageAt('2026-05-01T12:00', 'bottled', history, today), 'aging', 'in Aging on that date');
  assert.equal(ingredientStageAt('2026-06-01T12:00', 'bottled', history, today), 'bottling', 'on the bottling day');
  // No stage changes: a batch entered after the fact. Only an entry dated today follows its stage.
  for (const [status, stage] of [['aging', 'aging'], ['bottled', 'bottling']] as const) {
    assert.equal(ingredientStageAt('2026-07-01T20:00', status, [], today), stage, `${status}, logged today`);
    assert.equal(ingredientStageAt('2026-03-01T12:00', status, [], today), 'primary', `${status}, backdated`);
  }
  assert.equal(ingredientStageAt('2026-07-01T20:00', 'secondary', [], today), 'secondary', 'Secondary as before');
  // Planned, Primary, Split and Archived stay Primary.
  for (const status of ['planned', 'primary', 'split', 'archived'] as BatchStatus[]) {
    assert.equal(ingredientStageAt('2026-07-01T20:00', status, [], today), 'primary', status);
  }
});
