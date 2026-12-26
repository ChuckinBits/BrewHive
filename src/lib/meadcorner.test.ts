import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { LibraryIngredient } from '../db/types.ts';
import { parseCsv } from './csv.ts';
import { bottleMl, carbFor, flavorFor, nameFromFile, readMeadCorner, unitFor } from './meadcorner.ts';
import { batchAbv } from './batch.ts';
import { buildImport, looseName, matchIngredient, stageFor, type ImportChoices, type ImportPlan } from './importing.ts';

const csv = readFileSync(new URL('./fixtures/meadcorner-journal.csv', import.meta.url), 'utf8');
const FILE = 'Blueberry melomel journal 2026-12-17.csv';

test('parseCsv reads quotes, doubled quotes, line breaks in cells, CRLF and a byte order mark', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n"two\nlines",\r\n\r\n'), [
    ['a', 'b'],
    ['x, y', 'say "hi"'],
    ['two\nlines', ''],
  ]);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
});

test('the batch name comes from the file name', () => {
  assert.equal(nameFromFile(FILE), 'Blueberry melomel');
  assert.equal(nameFromFile('Orange Blossom Traditional journal 2026-01-02 (1).csv'), 'Orange Blossom Traditional');
  assert.equal(nameFromFile('journal.csv'), 'Imported batch');
});

test('units, bottle sizes, carbonation and flavors', () => {
  assert.equal(unitFor('lbs'), 'lb');
  assert.equal(unitFor('ML'), 'mL');
  assert.equal(unitFor('each'), '');
  assert.equal(unitFor('handful'), 'handful');
  assert.equal(unitFor('pc'), '', 'MeadCorner\'s piece is a plain count');
  assert.equal(unitFor('other'), '');
  assert.equal(bottleMl('750', 'ml'), 750);
  assert.equal(Math.round(bottleMl('12', 'oz')!), 355);
  assert.equal(bottleMl('1', 'L'), 1000);
  assert.equal(bottleMl('', 'ml'), null);
  assert.equal(carbFor('Still'), null);
  assert.equal(carbFor('Sparkling'), 'sparkling');
  assert.equal(carbFor('Petillant'), 'petillant');
  assert.equal(flavorFor(['Blueberry melomel']), 'blueberry');
  assert.equal(flavorFor(['Big batch', 'Raspberries']), 'raspberry');
  assert.equal(flavorFor(['Plain one']), null);
});

test('loose names match plurals and case', () => {
  assert.equal(looseName('Blueberries'), 'blueberry');
  assert.equal(looseName('  Oak  Cubes '), 'oak cube');
  assert.equal(looseName('Go-Ferm'), 'go-ferm');
  const lib = [{ id: 'b', name: 'Blueberry' }, { id: 'h', name: 'Honey' }, { id: 'x', name: 'Honey', deletedAt: 'gone' }] as LibraryIngredient[];
  assert.equal(matchIngredient('blueberries', lib)?.id, 'b');
  assert.equal(matchIngredient('HONEY', lib)?.id, 'h');
  assert.equal(matchIngredient('Water', lib), undefined);
});

test('readMeadCorner: name, icon, style, stage and dates', () => {
  const plan = readMeadCorner(csv, FILE);
  assert.equal(plan.source, 'MeadCorner');
  assert.equal(plan.name, 'Blueberry melomel');
  assert.equal(plan.beverageType, 'mead');
  assert.equal(plan.icon, 'blueberry');
  assert.equal(plan.style, 'Melomel');
  assert.equal(plan.status, 'bottled');
  assert.equal(plan.startDate, '2025-10-13');
  assert.equal(plan.firstDate, '2025-10-13T15:43');
  assert.equal(plan.rows, 23);
  assert.equal(plan.skipped, 1, 'the gravity row with no reading');
});

test('readMeadCorner: entries', () => {
  const plan = readMeadCorner(csv, FILE);
  const kinds = plan.entries.map((e) => e.kind);
  assert.equal(kinds.filter((k) => k === 'ingredient').length, 10);
  assert.equal(kinds.filter((k) => k === 'gravity').length, 4);
  assert.equal(kinds.filter((k) => k === 'bottled').length, 1, 'three bottling rows at one moment are one bottling');
  const gravity = plan.entries.filter((e) => e.kind === 'gravity');
  assert.equal(gravity[0].og, true);
  assert.equal(gravity[0].value, 1.12);
  assert.equal(gravity.filter((e) => e.final).map((e) => e.value).join(), '1.006');
  assert.equal(gravity[2].note, 'Berry flavor, "jammy", tastes good');
  const note = plan.entries.find((e) => e.kind === 'note' && !e.photoMissing)!;
  assert.equal(note.note, 'Removed fruit\nSqueezed the bag\nto get the most out');
  const photo = plan.entries.find((e) => e.photoMissing)!;
  assert.equal(photo.note, 'Foam came up the airlock, cleaned it up.');
  assert.ok(!JSON.stringify(plan).includes('token'), 'photo links are not kept');
  const temp = plan.entries.find((e) => e.kind === 'temperature')!;
  assert.equal(temp.tempUnit, 'F');
  assert.equal(Math.round(temp.value! * 10) / 10, 20);
  const tastings = plan.entries.filter((e) => e.kind === 'tasting').map((e) => e.rating);
  assert.deepEqual(tastings, [8, 10], 'ratings out of 5 doubled to 0 to 10');
  const bottled = plan.entries.find((e) => e.kind === 'bottled')!;
  assert.deepEqual(
    bottled.bottles!.map((b) => [b.count, Math.round(b.sizeMl), b.carbonation]),
    [
      [4, 750, null],
      [2, 500, null],
      [2, 355, 'sparkling'],
    ],
  );
});

test('readMeadCorner: ingredient lines add up repeats, with stages from their dates', () => {
  const plan = readMeadCorner(csv, FILE);
  const lines = plan.lines.map((l) => `${l.name} ${l.quantity} ${l.unit} ${l.stage}`);
  assert.deepEqual(lines, [
    'Blueberries 6 lb primary',
    'Pectic Enzyme 1.5 tsp primary',
    'Honey 5.25 lb primary',
    'Water 1.5 gal primary',
    'Go-Ferm 6 g primary',
    'Fermaid O 6.75 g primary',
    'Oak cubes 10 g aging',
    'Potassium metabisulfite 0.5 g bottling',
  ]);
  assert.equal(plan.lines.find((l) => l.name === 'Fermaid O')!.entryKeys.length, 3);
});

test('readMeadCorner: the stage guess follows the entries', () => {
  const head = csv.split('\n')[0];
  const rows = (types: string[]) => [head, ...csv.split('\n').slice(1).filter((r) => types.some((t) => r.includes(`,${t},`)))].join('\n');
  assert.equal(readMeadCorner(rows(['addition', 'gravity']), FILE).status, 'aging', 'a final reading, no bottling');
  const noFinal = rows(['addition']) + '\n2025-10-14 15:41:02,2025-10-14T21:41:02.157Z,gravity,1.12,,,,,,,,,,,,,,,,,,,,,';
  assert.equal(readMeadCorner(noFinal, FILE).status, 'primary');
});

test('readMeadCorner refuses files that are not MeadCorner journals', () => {
  assert.throws(() => readMeadCorner('name,amount\nHoney,3', 'x.csv'), /isn't a MeadCorner journal/);
});

const choose = (plan: ImportPlan, patch: Partial<ImportChoices> = {}): ImportChoices => ({
  name: plan.name,
  beverageType: plan.beverageType,
  style: plan.style,
  icon: plan.icon,
  extraIcons: [],
  color: plan.color,
  status: plan.status,
  volumeL: 7.57,
  volumeUnit: 'gal',
  entryKeys: new Set(plan.entries.map((e) => e.key)),
  lines: plan.lines,
  racked: new Set(plan.racked),
  ...patch,
});

let n = 0;
const ids = () => `id-${++n}`;
const LIB = [
  { id: 'lib-honey', name: 'Honey', category: 'honey', cost: { price: 30, quantity: 5, unit: 'lb' } },
  { id: 'lib-fermaid', name: 'Fermaid O', category: 'nutrient' },
  { id: 'lib-blue', name: 'Blueberries', category: 'fruit' },
] as LibraryIngredient[];

test('buildImport: the batch, its timeline and its bottles', () => {
  const plan = readMeadCorner(csv, FILE);
  const { batch, events, cellar } = buildImport(plan, choose(plan), LIB, '2026-12-17T19:00:00.000Z', ids);
  assert.equal(batch.name, 'Blueberry melomel');
  assert.equal(batch.status, 'bottled');
  assert.equal(batch.og, 1.12);
  assert.equal(batch.startDate, '2025-10-13');
  assert.equal(batch.volumeL, 7.57);
  assert.equal(batch.ingredients.length, 8);
  const honey = batch.ingredients.find((l) => l.name === 'Honey')!;
  assert.equal(honey.ingredientId, 'lib-honey');
  assert.deepEqual(honey.cost, { price: 30, quantity: 5, unit: 'lb' });
  assert.equal(honey.amount, '5.25 lb');
  assert.ok(events.every((e) => e.batchId === batch.id));
  assert.equal(events.length, plan.entries.length);
  const fermaid = events.filter((e) => e.ingredient === 'Fermaid O');
  const line = batch.ingredients.find((l) => l.name === 'Fermaid O')!;
  assert.ok(fermaid.length === 3 && fermaid.every((e) => e.ingredientLineId === line.id && e.ingredientId === 'lib-fermaid' && e.notFromStock));
  assert.equal(events.find((e) => e.og)!.value, 1.12);
  assert.equal(events.filter((e) => e.final).length, 1);
  assert.equal(events.filter((e) => e.photoMissing).length, 1);
  // Entries keep the file's order within a minute.
  const created = events.map((e) => e.createdAt);
  assert.deepEqual([...created].sort(), created);

  const bottled = events.find((e) => e.type === 'status')!;
  assert.equal(bottled.toStatus, 'bottled');
  assert.equal(bottled.note, '4 × 750 mL, 2 × 500 mL, 2 × 355 mL');
  assert.deepEqual(bottled.cellarEntryIds, cellar.map((c) => c.id));
  assert.deepEqual(cellar.map((c) => [c.count, c.bottleSizeMl, c.carbonation ?? 'still', c.bottledDate]), [
    [4, 750, 'still', '2026-01-28'],
    [2, 500, 'still', '2026-01-28'],
    [2, 355, 'sparkling', '2026-01-28'],
  ]);
  // 1.120 to the final 1.006.
  assert.ok(cellar.every((c) => c.abv === 15 && c.icon === 'blueberry' && c.name === batch.name));
});

test('buildImport: unticked entries and deleted lines stay out', () => {
  const plan = readMeadCorner(csv, FILE);
  const none = buildImport(plan, choose(plan, { entryKeys: new Set(), status: 'primary' }), LIB, '2026-12-17T19:00:00.000Z', ids);
  assert.equal(none.events.length, 0);
  assert.equal(none.cellar.length, 0);
  assert.equal(none.batch.og, null, 'no OG without its reading');
  assert.equal(none.batch.ingredients.length, 8, 'the ingredient list stays');

  const noLines = buildImport(plan, choose(plan, { lines: [] }), LIB, '2026-12-17T19:00:00.000Z', ids);
  assert.equal(noLines.batch.ingredients.length, 0);
  assert.ok(noLines.events.filter((e) => e.type === 'ingredient').every((e) => !e.ingredientLineId && e.notFromStock), 'entries stay, unlinked');

  const changed = plan.lines.map((l) => (l.name === 'Honey' ? { ...l, stage: 'secondary' as const } : l));
  const staged = buildImport(plan, choose(plan, { lines: changed }), LIB, '2026-12-17T19:00:00.000Z', ids);
  assert.equal(staged.batch.ingredients.find((l) => l.name === 'Honey')!.stage, 'secondary');

  const archived = buildImport(plan, choose(plan, { status: 'archived' }), LIB, '2026-12-17T19:00:00.000Z', ids);
  assert.equal(archived.batch.statusBeforeArchive, 'bottled');
});

// Rows as MeadCorner's own export writes them: the journal in time order, then every hydrometer reading.
const COLUMNS = csv.replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(',');
const journal = (rows: Record<string, string | number>[]) => [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => r[c] ?? '').join(','))].join('\r\n');
const at = (day: string, time = '10:00') => ({ local_time: `2026-03-${day} ${time}:00` });
const all = (plan: ImportPlan, patch: Partial<ImportChoices> = {}) => buildImport(plan, choose(plan, patch), LIB, '2026-12-17T19:00:00.000Z', ids);
const tilt = (day: string, time: string, gravity: number) => ({ ...at(day, time), type: 'hydrometer', gravity, temperature: 20, temperature_unit: 'C', device: 'Tilt', battery: 90 });

test('hydrometer rows: the first reading is the OG, then the last of each day', () => {
  const plan = readMeadCorner(
    journal([{ ...at('09'), type: 'tasting', rating: 4 }, tilt('01', '10:00', 1.1), tilt('01', '18:00', 1.098), tilt('01', '23:00', 1.096), tilt('02', '09:00', 1.09), tilt('02', '22:00', 1.08), tilt('08', '22:00', 1.0)]),
    'Tilted journal.csv',
    'F',
  );
  const gravity = plan.entries.filter((e) => e.kind === 'gravity');
  assert.deepEqual(gravity.map((e) => [e.date.slice(8), e.value, !!e.og]), [
    ['01T10:00', 1.1, true],
    ['01T23:00', 1.096, false],
    ['02T22:00', 1.08, false],
    ['08T22:00', 1.0, false],
  ]);
  assert.equal(gravity[1].note, '68 °F · From Tilt');
  assert.equal(plan.thinned, 2);
  assert.equal(plan.skipped, 0);
  assert.equal(plan.startDate, '2026-03-01', 'hydrometer rows come last in the file, but not in time');
  assert.equal(all(plan).batch.og, 1.1);
});

test('hydrometer rows: an OG typed in within a day of the first reading wins', () => {
  const early = tilt('01', '10:00', 1.02);
  const typed = (day: string) => readMeadCorner(journal([{ ...at(day, '12:00'), type: 'gravity', gravity: 1.105 }, early, tilt('05', '10:00', 1.05)]), 'x.csv');
  assert.equal(typed('01').entries.find((e) => e.og)!.value, 1.105);
  assert.equal(typed('03').entries.find((e) => e.og)!.value, 1.02);
});

test('step feeds: a reading before and a step feeding after, so the ABV counts all of it', () => {
  const rows = [
    { ...at('01'), type: 'gravity', gravity: 1.1 },
    { ...at('10'), type: 'step_feed', gravity_before: 1.01, gravity_after: 1.04, volume_change: 0.1, volume_change_unit: 'gal', ingredient: '1 lb honey' },
    { ...at('20'), type: 'gravity', gravity: 1.0, final_reading: 'yes' },
  ];
  const { events, batch } = all(readMeadCorner(journal(rows), 'x.csv'));
  assert.deepEqual(events.map((e) => [e.type, e.value]), [['gravity', 1.1], ['gravity', 1.01], ['feeding', 1.04], ['gravity', 1.0]]);
  assert.equal(events[2].note, '1 lb honey\nVolume up 0.1 gal');
  // 90 points, then 40: 0.13 x 131.25.
  assert.equal(batchAbv(batch, events)!.toFixed(1), '17.1');

  const bare = readMeadCorner(journal([rows[0], { ...at('10'), type: 'step_feed', gravity_before: 1.01, gravity_after: 1.04 }]), 'x.csv');
  assert.equal(bare.skipped, 0, 'one with no volume or notes comes in too');
  const first = readMeadCorner(journal([rows[1], rows[2]]), 'x.csv');
  assert.ok(!first.entries.some((e) => e.og), 'a batch first measured at a step feed has no OG');
});

test('a magnum is a bottle, and a half gallon jar a racking', () => {
  const sized = (size: number, unit: string) => readMeadCorner(journal([{ ...at('10'), type: 'bottling', bottle_count: 1, bottle_size: size, bottle_size_unit: unit }]), 'x.csv').racked.length;
  assert.deepEqual([sized(1500, 'ml'), sized(1.5, 'l'), sized(57, 'oz'), sized(64, 'oz')], [0, 0, 1, 1]);
});

test('bottlings over 1.5 liters start as rackings, and can be changed', () => {
  const jug = { ...at('10'), type: 'bottling', bottle_count: 2, bottle_size: 1, bottle_size_unit: 'gal', carbonation: 'Still', notes: 'Onto fruit' };
  const plan = readMeadCorner(journal([{ ...at('01'), type: 'gravity', gravity: 1.1 }, { ...at('09'), type: 'gravity', gravity: 1.0, final_reading: 'yes' }, jug]), 'x.csv');
  assert.equal(plan.status, 'aging', 'no bottles yet');
  const racked = all(plan);
  assert.equal(racked.cellar.length, 0);
  assert.equal(racked.events[2].type, 'rack');
  assert.equal(racked.events[2].note, 'Into 2 × 1 gal\nOnto fruit');

  const none = new Set<string>();
  assert.equal(stageFor(plan.entries, none).status, 'bottled');
  const kept = all(plan, { racked: none });
  assert.deepEqual(kept.cellar.map((c) => [c.count, c.bottleSizeMl, c.notes]), [[2, 3785, 'Onto fruit']]);

  // One moment with both: a racking and a bottling, each with its own note.
  const both = readMeadCorner(journal([jug, { ...at('10'), type: 'bottling', bottle_count: 3, bottle_size: 750, bottle_size_unit: 'ml', notes: 'Dry' }]), 'x.csv');
  const { events, cellar, byKey } = all(both);
  assert.deepEqual(events.map((e) => [e.type, e.note]), [['rack', 'Into 2 × 1 gal\nOnto fruit'], ['status', '3 × 750 mL\nDry']]);
  assert.equal(cellar.length, 1);
  assert.equal(byKey.get(both.entries[0].key)!.length, 2);
  assert.equal(new Set(events.map((e) => e.id)).size, 2);
});

test("the ' MeadCorner writes before =, +, - and @ is taken off", () => {
  const plan = readMeadCorner(journal([{ ...at('01'), type: 'note', notes: "'- racked early" }, { ...at('02'), type: 'note', notes: "'Tis the season" }]), 'x.csv');
  assert.deepEqual(plan.entries.map((e) => e.note), ['- racked early', "'Tis the season"]);
});
