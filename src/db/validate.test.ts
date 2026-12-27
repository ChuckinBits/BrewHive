import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupWins, cleanRecord, cleanSettings } from './validate.ts';
import type { Settings } from './types.ts';

const stamp = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' };

test('cleanRecord skips what it cannot use', () => {
  assert.equal(cleanRecord('batches', null), null);
  assert.equal(cleanRecord('batches', []), null);
  assert.equal(cleanRecord('batches', { name: 'No id' }), null);
  assert.equal(cleanRecord('batches', { id: '', name: 'Empty id' }), null);
  assert.equal(cleanRecord('batches', { id: 'b1', name: 'No start', status: 'primary' }), null);
  assert.equal(cleanRecord('batches', { id: 'b1', name: 'Odd stage', status: 'fizzing', startDate: '2026-01-01' }), null);
  assert.equal(cleanRecord('events', { id: 'e1', batchId: 'b1', date: '2026-01-01T09:00', type: 'teleport' }), null);
  assert.equal(cleanRecord('cellar', { id: 'c1', name: 'Mead', bottledDate: '2026-01-01', count: '12', bottleSizeMl: 750 }), null);
  assert.equal(cleanRecord('pours', { id: 'p1', date: '2026-01-01', count: 1 }), null);
  assert.equal(cleanRecord('ingredients', { id: 'i1', name: 42 }), null);
});

test('pours: ones with no date, gone before an import, are kept', () => {
  const gone = { id: 'p', cellarEntryId: 'c', date: '', count: 2, type: 'unsaid', note: '', rating: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null };
  assert.deepEqual(cleanRecord('pours', { ...gone }), gone);
  assert.equal(cleanRecord('pours', { ...gone, date: undefined }), null);
});

test('pours: who a gift went to, the competition and its result are text, or left out', () => {
  const ok = { id: 'p1', cellarEntryId: 'c1', date: '2026-01-01', count: 1, type: 'gifted', givenTo: 'Sam', note: '', rating: null, ...stamp };
  assert.deepEqual(cleanRecord('pours', { ...ok }), ok);
  assert.equal('givenTo' in cleanRecord('pours', { ...ok, givenTo: 42 })!, false);
  assert.equal('givenTo' in cleanRecord('pours', { ...ok, givenTo: '' })!, false);
  const entered = { ...ok, type: 'competition', givenTo: undefined, competition: 'County fair', result: '2nd place' };
  assert.deepEqual(cleanRecord('pours', { ...entered, result: 2 })!.competition, 'County fair');
  assert.equal('result' in cleanRecord('pours', { ...entered, result: 2 })!, false);
});

test('cleanRecord tidies loose ends', () => {
  const batch = cleanRecord('batches', {
    id: 'b1',
    name: 'Traditional',
    status: 'primary',
    startDate: '2026-01-01',
    og: '1.100',
    beverageType: 'soda',
    ingredients: [{ id: 'l1', name: 'Honey', stage: 'later' }, { name: 'No id' }, 'junk'],
    ...stamp,
  });
  assert.ok(batch);
  assert.equal(batch.og, null);
  assert.equal(batch.beverageType, 'mead');
  assert.equal(batch.notes, '');
  assert.equal(batch.rating, null);
  assert.deepEqual(batch.ingredients, [{ id: 'l1', name: 'Honey', amount: '' }]);

  const event = cleanRecord('events', { id: 'e1', batchId: 'b1', date: '2026-01-01T09:00', type: 'status', value: 'x', toStatus: 'nowhere', ...stamp });
  assert.ok(event);
  assert.equal(event.value, null);
  assert.equal(event.note, '');
  assert.equal('toStatus' in event, false);

  const item = cleanRecord('ingredients', { id: 'i1', name: 'Honey', cost: { price: 'free' }, ...stamp });
  assert.ok(item);
  assert.equal(item.cost, null);
  assert.equal(item.category, 'other');

  const noStamp = cleanRecord('recipes', { id: 'r1', name: 'Plain' });
  assert.ok(noStamp);
  assert.equal(noStamp.updatedAt, '');
  assert.deepEqual(noStamp.steps, []);
});

test('cleanRecord keeps a good record as it is', () => {
  const event = { id: 'e1', batchId: 'b1', date: '2026-01-01T09:00', type: 'gravity', value: 1.05, note: 'Bubbling', final: true, ...stamp };
  assert.deepEqual(cleanRecord('events', event), event);
});

test('cleanSettings keeps only sensible fields', () => {
  const current: Settings = { id: 'app', units: 'us', tempUnit: 'F', theme: 'system', views: {}, sorts: {} };
  const next = cleanSettings(
    { id: 'app', units: 'metric', tempUnit: 'K', theme: 'dark', views: { batches: 'shelf' }, sorts: 5, currency: 'eur', hideIngredientAdd: true, admin: true },
    current,
  );
  assert.equal(next.units, 'metric');
  assert.equal(next.tempUnit, 'F');
  assert.equal(next.theme, 'dark');
  assert.deepEqual(next.views, { batches: 'shelf' });
  assert.deepEqual(next.sorts, {});
  assert.equal(next.currency, undefined);
  assert.equal(next.hideIngredientAdd, true);
  assert.equal('admin' in next, false);
  assert.deepEqual(cleanSettings('junk', current), current);
});


const rec = (id: string, createdAt: string, updatedAt: string) => ({ id, createdAt, updatedAt });

test('a backup record wins when this device lacks it or has an older copy', () => {
  assert.equal(backupWins(rec('b1', '2026-01-01', '2026-02-01'), undefined), true);
  assert.equal(backupWins(rec('b1', '2026-01-01', '2026-02-01'), rec('b1', '2026-01-01', '2026-01-15')), true);
  assert.equal(backupWins(rec('b1', '2026-01-01', '2026-02-01'), rec('b1', '2026-01-01', '2026-03-01')), false);
});

test('an untouched starter ingredient gives way to the backup, however new it is', () => {
  // A fresh install or Erase everything made it just now, never edited.
  const fresh = rec('starter-clover-honey', '2026-11-25T05:00:00Z', '2026-11-25T05:00:00Z');
  const priced = rec('starter-clover-honey', '2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z');
  assert.equal(backupWins(priced, fresh), true);
});

test('a starter edited on this device still wins when it is newer', () => {
  const editedHere = rec('starter-clover-honey', '2026-10-01T00:00:00Z', '2026-11-25T05:00:00Z');
  const older = rec('starter-clover-honey', '2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z');
  assert.equal(backupWins(older, editedHere), false);
});

test('only starter ingredients get that exception', () => {
  const freshBatch = rec('b1', '2026-11-25T05:00:00Z', '2026-11-25T05:00:00Z');
  assert.equal(backupWins(rec('b1', '2026-10-01', '2026-10-20'), freshBatch), false);
});

test('equipment: a name is needed; kind, vessel type, capacity and price are tidied', () => {
  assert.equal(cleanRecord('equipment', { id: 'e1', kind: 'vessel' }), null, 'no name');
  const v = cleanRecord('equipment', { id: 'e2', name: 'Jug', kind: 'vessel', vesselType: 'amphora', capacityL: -3, capacityUnit: 'quarts', price: 'free' })!;
  assert.equal(v.vesselType, 'other');
  assert.equal(v.capacityL, null);
  assert.ok(!('capacityUnit' in v));
  assert.equal(v.price, null);
  assert.equal(v.notes, '');
  assert.equal(cleanRecord('equipment', { id: 'e3', name: 'Siphon', kind: 'spaceship' })!.kind, 'gear');
});

test('a batch and a racking entry keep vessel ids only when they are text', () => {
  const b = cleanRecord('batches', { id: 'b', name: 'B', startDate: '2026-11-01', status: 'primary', vesselId: 7 })!;
  assert.equal(b.vesselId, null);
  const r = cleanRecord('events', { id: 'r', batchId: 'b', date: '2026-11-02T10:00', type: 'rack', vesselId: 'v2', fromVesselId: {} })!;
  assert.equal(r.vesselId, 'v2');
  assert.equal(r.fromVesselId, null);
});

test('a vessel saved as a jug comes back as a jar (renamed in v0.3.2)', () => {
  assert.equal(cleanRecord('equipment', { id: 'j', name: 'Jug A', kind: 'vessel', vesselType: 'jug' })!.vesselType, 'jar');
});

test('equipment: a gear icon is kept only when it is one BrewHive draws', () => {
  assert.equal(cleanRecord('equipment', { id: 'g1', name: 'Hydrometer', kind: 'gear', icon: 'hydrometer' })!.icon, 'hydrometer');
  assert.equal('icon' in cleanRecord('equipment', { id: 'g2', name: 'Hydrometer', kind: 'gear', icon: 'rocket' })!, false);
});

test('events and cellar: carbonation details are kept only when they make sense', () => {
  const e = cleanRecord('events', { id: 'e1', batchId: 'b1', date: '2026-11-01', type: 'carbonate', carbMethod: 'fizzy', carbLevel: 'very', primer: 'Honey', primerAmount: 7, psi: -3 })!;
  assert.equal(e.carbMethod, 'natural');
  assert.equal('carbLevel' in e, false);
  assert.equal(e.primer, 'Honey');
  assert.equal('primerAmount' in e, false);
  assert.equal('psi' in e, false);
  const ok = cleanRecord('events', { id: 'e2', batchId: 'b1', date: '2026-11-01', type: 'carbonate', carbMethod: 'forced', carbLevel: 'petillant', psi: 12 })!;
  assert.deepEqual([ok.carbMethod, ok.carbLevel, ok.psi], ['forced', 'petillant', 12]);
  const bottles = { id: 'c1', name: 'Traditional', bottledDate: '2026-11-01', count: 3, bottleSizeMl: 750 };
  assert.equal(cleanRecord('cellar', { ...bottles, carbonation: 'sparkling' })!.carbonation, 'sparkling');
  assert.equal('carbonation' in cleanRecord('cellar', { ...bottles, carbonation: 'flat' })!, false);
});

test('stock: an entry needs its ingredient, a date, a kind and a sensible amount', () => {
  const ok = { id: 's1', ingredientId: 'i1', kind: 'purchase', date: '2026-01-01T09:00', quantity: 3, unit: 'oz', price: 10, note: '', ...stamp };
  assert.deepEqual(cleanRecord('stock', ok), ok);
  assert.equal(cleanRecord('stock', { ...ok, ingredientId: '' }), null, 'no ingredient');
  assert.equal(cleanRecord('stock', { ...ok, date: undefined }), null, 'no date');
  assert.equal(cleanRecord('stock', { ...ok, kind: 'gift' }), null, 'odd kind');
  assert.equal(cleanRecord('stock', { ...ok, quantity: '3' }), null, 'amount as text');
  assert.equal(cleanRecord('stock', { ...ok, quantity: 0 }), null, 'buying nothing');
  assert.equal(cleanRecord('stock', { ...ok, kind: 'count', quantity: 0 })!.quantity, 0, 'counting none is fine');
  const loose = cleanRecord('stock', { ...ok, price: 'cheap', unit: 4, note: undefined })!;
  assert.equal(loose.price, null);
  assert.equal(loose.unit, '');
  assert.equal(loose.note, '');
});

test('ingredients: a low-stock level is kept only when it makes sense', () => {
  const item = { id: 'i1', name: 'Go-Ferm', category: 'nutrient', defaultUnit: 'g', notes: '', ...stamp };
  assert.deepEqual(cleanRecord('ingredients', { ...item, lowStock: { quantity: 2, unit: 'oz' } })!.lowStock, { quantity: 2, unit: 'oz' });
  assert.equal(cleanRecord('ingredients', { ...item, lowStock: { quantity: -1, unit: 'oz' } })!.lowStock, null);
  assert.equal(cleanRecord('ingredients', { ...item, lowStock: 'some' })!.lowStock, null);
});

test('batch lines: ownPrice is kept only when true', () => {
  const batch = (ownPrice: unknown) => ({ id: 'b', name: 'B', status: 'primary', startDate: '2026-01-01', ingredients: [{ id: 'l', name: 'Black tea', amount: '2 oz', ownPrice }], ...stamp });
  assert.equal((cleanRecord('batches', batch(true)) as { ingredients: { ownPrice?: boolean }[] }).ingredients[0].ownPrice, true);
  assert.equal('ownPrice' in (cleanRecord('batches', batch('yes')) as { ingredients: object[] }).ingredients[0], false);
});

test('shopping: items need a name; hidden records need their ingredient and key', () => {
  const item = { id: 'x', kind: 'item', type: 'other', name: 'Campden tablets', quantity: 1, unit: '', note: '', done: false, ingredientId: null, equipmentId: null, ...stamp };
  assert.deepEqual(cleanRecord('shopping', item), item);
  assert.equal(cleanRecord('shopping', { ...item, type: undefined, ingredientId: 'i1' })!.type, 'ingredient', 'older items: an ingredient when linked');
  assert.equal(cleanRecord('shopping', { ...item, type: 'toy' })!.type, 'other');
  assert.equal(cleanRecord('shopping', { ...item, name: '' }), null, 'no name');
  assert.equal(cleanRecord('shopping', { ...item, kind: 'wish' }), null, 'odd kind');
  const loose = cleanRecord('shopping', { ...item, quantity: -2, done: 'yes', ingredientId: 7 })!;
  assert.equal(loose.quantity, null);
  assert.equal(loose.done, false);
  assert.equal(loose.ingredientId, null);
  const hidden = { id: 'h', kind: 'hidden', name: '', ingredientId: 'honey', key: 'stock:low', unit: '', note: '', done: false, ...stamp };
  assert.equal(cleanRecord('shopping', hidden)!.key, 'stock:low');
  assert.equal(cleanRecord('shopping', { ...hidden, key: undefined }), null, 'hidden without a key');
});

test('packaging: entries need their item, a date, a kind and a count; bottles and closures keep their fields', () => {
  const e = { id: 'p', equipmentId: 'b', kind: 'bought', date: '2026-01-01T09:00', quantity: 12, price: 24, note: '', cellarEntryId: null, pourId: null, ...stamp };
  assert.deepEqual(cleanRecord('packaging', e), e);
  assert.equal(cleanRecord('packaging', { ...e, equipmentId: '' }), null);
  assert.equal(cleanRecord('packaging', { ...e, kind: 'stolen' }), null);
  assert.equal(cleanRecord('packaging', { ...e, quantity: 0 }), null, 'buying none');
  assert.equal(cleanRecord('packaging', { ...e, kind: 'counted', quantity: 0 })!.quantity, 0, 'counting none is fine');
  assert.equal('price' in cleanRecord('packaging', { ...e, kind: 'added' })!, false, 'only purchases have a price');
  assert.equal(cleanRecord('packaging', { ...e, kind: 'removed', reason: 'lost' })!.reason, 'other');
  const bottle = { id: 'b', name: '750 ml wine bottles', kind: 'packaging', packaging: 'bottle', bottleSizeMl: 750, needsClosure: true, lowAt: 11, notes: '', ...stamp };
  assert.deepEqual(cleanRecord('equipment', bottle), bottle);
  assert.equal(cleanRecord('equipment', { ...bottle, packaging: 'box', bottleSizeMl: -1 })!.packaging, 'bottle');
  assert.equal(cleanRecord('equipment', { ...bottle, closureKind: 'cork', packaging: 'closure' })!.closureKind, 'cork');
});

test('cellar: packaging is kept in shape', () => {
  const entry = { id: 'c', name: 'Bramble', bottledDate: '2026-01-01', count: 10, bottleSizeMl: 750, batchId: null, style: '', location: '', abv: null, bestAfter: null, ...stamp };
  const kept = cleanRecord('cellar', { ...entry, packaging: { bottleId: 'b', closureIds: ['c', 3], each: 1.35, parts: [{ name: 'Bottle', each: 1.2 }, { name: 'Cork', each: 'x' }, 7] } })!;
  assert.deepEqual(kept.packaging, { bottleId: 'b', closureIds: ['c'], each: 1.35, parts: [{ name: 'Bottle', each: 1.2 }, { name: 'Cork', each: null }] });
  assert.equal(cleanRecord('cellar', { ...entry, packaging: 'yes' })!.packaging, null);
});

test('photos need their JPEG, unless deleted', () => {
  const stamp = { createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' };
  const jpeg = new Blob([new Uint8Array(1234)], { type: 'image/jpeg' });
  const kept = cleanRecord('photos', { id: 'p', ...stamp, batchId: 'b', eventId: 5, blob: jpeg, thumb: 'x', file: 'photos/p.jpg', quality: 'huge', width: '9', caption: null })!;
  assert.equal(kept.bytes, 1234, 'its size is the JPEG it has');
  assert.ok(!('blob' in kept) && !('thumb' in kept) && !('file' in kept), 'the bytes are kept apart, not on the record');
  assert.equal(kept.eventId, null);
  assert.equal(kept.cellarId, null);
  assert.equal(kept.quality, 'standard');
  assert.equal(kept.width, 0);
  assert.equal(kept.caption, '');
  assert.equal(kept.takenAt, '2026-12-01T10:00');
  assert.equal(cleanRecord('photos', { id: 'p', ...stamp, blob: null }), null, 'no JPEG: skipped');
  const gone = cleanRecord('photos', { id: 'p', ...stamp, deletedAt: '2026-12-02T00:00:00Z', blob: jpeg })!;
  assert.equal(gone.bytes, 0, 'a deleted photo keeps no bytes');
});

test('a recipe cover is an id or nothing', () => {
  const stamp = { createdAt: '', updatedAt: '' };
  assert.equal(cleanRecord('recipes', { id: 'r', ...stamp, name: 'R', coverPhotoId: 7 })!.coverPhotoId, null);
  assert.equal(cleanRecord('recipes', { id: 'r', ...stamp, name: 'R', coverPhotoId: 'p1' })!.coverPhotoId, 'p1');
});

test('a recipe keeps a sensible Age for, and drops one it cannot use', () => {
  const base = { id: 'r1', name: 'Bramble', ...stamp };
  assert.deepEqual((cleanRecord('recipes', { ...base, ageFor: { amount: 6, unit: 'months', extra: 1 } }) as { ageFor: unknown }).ageFor, { amount: 6, unit: 'months' });
  assert.equal((cleanRecord('recipes', { ...base, ageFor: { amount: 6, unit: 'years' } }) as { ageFor: unknown }).ageFor, null);
  assert.equal((cleanRecord('recipes', { ...base, ageFor: { amount: -2, unit: 'weeks' } }) as { ageFor: unknown }).ageFor, null);
  assert.equal((cleanRecord('recipes', { ...base, ageFor: '6 months' }) as { ageFor: unknown }).ageFor, null);
  assert.ok(!('ageFor' in (cleanRecord('recipes', base) as object)), 'an older recipe without one stays without');
});

test('a dose in mg/L is kept on lines and entries; anything else is dropped', () => {
  const batch = cleanRecord('batches', {
    id: 'b', ...stamp, name: 'B', status: 'aging', startDate: '2026-01-01',
    ingredients: [
      { id: 'a', name: 'Nagardo', amount: '20 mg/L', quantity: '', unit: 'g', dose: { quantity: '20', unit: 'mg/L' } },
      { id: 'c', name: 'Tannin', amount: '1 g', dose: { quantity: '20', unit: 'ppm' } },
    ],
  }) as unknown as { ingredients: { dose?: unknown }[] };
  assert.deepEqual(batch.ingredients[0].dose, { quantity: '20', unit: 'mg/L' });
  assert.equal('dose' in batch.ingredients[1], false);
  const entry = cleanRecord('events', { id: 'e', ...stamp, batchId: 'b', type: 'ingredient', date: '2026-01-02T10:00', value: null, note: '', dose: { quantity: '20', unit: 'mg/L' } }) as unknown as { dose?: unknown };
  assert.deepEqual(entry.dose, { quantity: '20', unit: 'mg/L' });
  const bad = cleanRecord('events', { id: 'f', ...stamp, batchId: 'b', type: 'ingredient', date: '2026-01-02T10:00', value: null, note: '', dose: 'lots' }) as unknown as Record<string, unknown>;
  assert.equal('dose' in bad, false);
});

test('cleanRecord keeps the import flags on entries only when they are true or false', () => {
  const kept = cleanRecord('events', { id: 'e1', batchId: 'b1', date: '2026-01-01T09:00', type: 'note', note: 'Photo', photoMissing: true, notFromStock: false, ...stamp }) as Record<string, unknown>;
  assert.equal(kept.photoMissing, true);
  assert.equal(kept.notFromStock, false);
  const odd = cleanRecord('events', { id: 'e2', batchId: 'b1', date: '2026-01-01T09:00', type: 'note', note: '', photoMissing: 'yes', notFromStock: 1, ...stamp }) as Record<string, unknown>;
  assert.ok(!('photoMissing' in odd) && !('notFromStock' in odd));
});

test('recipe versions: good ones kept in order, broken ones dropped, the newest is current', () => {
  const stamp = { id: 'r1', createdAt: 'x', updatedAt: 'x', deletedAt: null };
  const snap = { batchSizeL: 3.785, targetOG: 1.1, targetFG: 1, ingredients: [{ id: 'l1', name: 'Honey', amount: '3 lb' }, { name: 'no id' }], steps: ['Mix.', 4] };
  const r = cleanRecord('recipes', {
    ...stamp,
    name: 'Bramble',
    ingredients: [],
    steps: [],
    currentVersion: 9,
    versions: [{ number: 3, name: 'Sweeter', savedAt: 'x', snapshot: snap, shared: true }, { number: 1, name: 5, snapshot: snap }, { number: 'two', snapshot: snap }, { number: 4 }],
    basedOn: { recipeId: 'r0', name: 'Old', version: 2 },
  })!;
  const versions = r.versions as { number: number; name: string; shared?: boolean; snapshot: { ingredients: unknown[]; steps: unknown[] } }[];
  assert.deepEqual(versions.map((v) => v.number), [1, 3]);
  assert.equal(versions[0].name, '');
  assert.equal(versions[1].shared, true);
  assert.equal(versions[1].snapshot.ingredients.length, 1);
  assert.deepEqual(versions[1].snapshot.steps, ['Mix.']);
  assert.equal(r.currentVersion, 3);
  assert.deepEqual(r.basedOn, { recipeId: 'r0', name: 'Old', version: 2, versionName: '' });
  const none = cleanRecord('recipes', { ...stamp, name: 'B', ingredients: [], steps: [], versions: [{ number: 0 }], currentVersion: 2 })!;
  assert.equal('versions' in none, false);
  assert.equal('currentVersion' in none, false);
  const b = cleanRecord('batches', { ...stamp, name: 'B #1', startDate: '2026-12-01', status: 'primary', ingredients: [], recipeId: 'r1', recipeVersion: 'two' })!;
  assert.equal(b.recipeVersion, null);
});

test('a shared recipe: who shared it and its share id are kept, broken ones dropped', () => {
  const base = { id: 'r1', createdAt: 'x', updatedAt: 'x', deletedAt: null, name: 'Bramble', ingredients: [], steps: [] };
  const good = cleanRecord('recipes', { ...base, shareId: 's1', sharedFrom: { by: 'Chuck', addedAt: 'x', extra: 1 }, basedOn: { recipeId: '', name: 'Old', version: 2, by: 'Sam' } })!;
  assert.equal(good.shareId, 's1');
  assert.deepEqual(good.sharedFrom, { by: 'Chuck', addedAt: 'x' });
  assert.deepEqual(good.basedOn, { recipeId: '', name: 'Old', version: 2, versionName: '', by: 'Sam' });
  const bad = cleanRecord('recipes', { ...base, shareId: 5, sharedFrom: 'Chuck' })!;
  assert.ok(!('shareId' in bad));
  assert.equal(bad.sharedFrom, null);
});

test('cleanRecord keeps short links that can still be shown and deleted', () => {
  const link = { secret: 'k7Qm2xV9tRz4LwB8sNcE1g', deleteCode: 'abc-123', madeAt: '2026-12-22T10:00:00.000Z', contents: 'x', version: 2 };
  const recipe = cleanRecord('recipes', { id: 'r1', name: 'Plain', shortLinks: [link, { ...link, secret: 'short' }, { ...link, deleteCode: 7 }, null, { secret: link.secret, deleteCode: 'c', madeAt: 'someday' }], ...stamp });
  assert.deepEqual(recipe?.shortLinks, [link, { secret: link.secret, deleteCode: 'c', madeAt: '1970-01-01T00:00:00.000Z', contents: '' }]);
  const open = { ...link, secret: 'k7Qm2xV9', public: true };
  assert.deepEqual(cleanRecord('recipes', { id: 'r2', name: 'Plain', shortLinks: [open, { ...open, public: 'yes' }, { ...link, public: true }], ...stamp })?.shortLinks, [open]);
  const batch = cleanRecord('batches', { id: 'b1', name: 'Plain', status: 'primary', startDate: '2026-01-01', shortLinks: 'junk', ...stamp });
  assert.equal('shortLinks' in batch!, false);
});

test('events: acid, SO2 and malolactic details are kept only when they make sense', () => {
  const ph = (extra: object) => cleanRecord('events', { id: 'e', batchId: 'b', type: 'ph', date: '2026-12-01T12:00', value: null, note: '', ...extra });
  assert.deepEqual([ph({ ta: 6.5, so2: 30 })?.ta, ph({ ta: 6.5, so2: 30 })?.so2], [6.5, 30]);
  assert.ok(!('ta' in ph({ ta: 'sour' })!) && !('so2' in ph({ so2: -1 })!));
  assert.ok(!('mlf' in ph({ mlf: 'finished' })!), 'only on a malolactic entry');
  assert.equal(cleanRecord('events', { id: 'e', batchId: 'b', type: 'malolactic', date: '2026-12-01', mlf: 'finished' })?.mlf, 'finished');
  assert.equal(cleanRecord('events', { id: 'e', batchId: 'b', type: 'malolactic', date: '2026-12-01', mlf: 'maybe' })?.mlf, 'started');
  assert.ok(cleanRecord('events', { id: 'e', batchId: 'b', type: 'press', date: '2026-12-01' }));
});

test('batches: a Fermaid K and DAP schedule keeps its parts, and drops broken ones', () => {
  const plan = { pitchedAt: '2026-12-01T12:00', og: 1.05, need: 'medium', lineIds: ['k1', 'k2'], mix: 'kdap', dapLineIds: ['d1', 'd2'], juiceYan: 120 };
  const kept = (p: object) => cleanRecord('batches', { id: 'b', name: 'B', startDate: '2026-12-01', status: 'primary', nutrientPlan: p })?.nutrientPlan as Record<string, unknown>;
  assert.deepEqual(kept({ ...plan }), plan);
  const broken = kept({ ...plan, mix: 'x', dapLineIds: [1], juiceYan: 'lots' });
  assert.ok(!('mix' in broken) && !('dapLineIds' in broken) && broken.juiceYan === null);
});

test('reminders: daily is a repeat', () => {
  assert.equal(cleanRecord('reminders', { id: 'r', dueAt: '2026-12-01T18:00', kind: 'other', repeat: 'daily' })?.repeat, 'daily');
});
