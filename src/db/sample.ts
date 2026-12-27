// Sample data so a new user can see how the app looks when it is in use.
// Dates are set relative to today, so the samples never look stale.

import { getAll, putMany, type StoreName } from './idb.ts';
import { cellar, ensureOgEntries, ensureStarterIngredients, equipment, ingredients, loadSettings, packaging, photos, releasePhotos, saveSettings, shopping, stock } from './store.ts';
import type { Batch, BatchEvent, BatchStatus, CellarEntry, Equipment, EventType, GearIcon, IngredientCost, IngredientLine, IngredientStage, LibraryIngredient, PackagingEntry, Pour, Recipe, RecipeSnapshot, Reminder, Settings, StockEntry, VesselType } from './types.ts';
import { L_PER_GAL } from '../lib/calc.ts';
import { costOf } from '../lib/cost.ts';
import { daysFromToday, newId } from '../lib/format.ts';
import { addHours, fermaidOGrams, goFerm } from '../lib/nutrients.ts';
import { entryFromLine, joinAmount } from '../lib/stages.ts';
import { RESTORABLE, deletedSamples, type RestorableStore } from '../lib/samples.ts';
import { planSplit } from '../lib/split.ts';
import { snapshotOf } from '../lib/versions.ts';

// Ingredients only the samples use (the rest are starter ingredients), priced so the samples show costs. Fixed ids: added once, never overwriting yours.
const SAMPLE_INGREDIENTS: Pick<LibraryIngredient, 'id' | 'name' | 'category' | 'defaultUnit' | 'notes' | 'cost'>[] = [
  { id: 'sample-spring-water', name: 'Spring water', category: 'other', defaultUnit: 'gal', notes: '', cost: { price: 1.49, quantity: 1, unit: 'gal' } },
  { id: 'sample-oranges', name: 'Oranges', category: 'fruit', defaultUnit: '', notes: '', cost: { price: 0.89, quantity: 1, unit: '' } },
];

// Prices for the starter ingredients the samples use. Loading sample data gives them these prices,
// only where an ingredient has no price yet, so a price you set is never replaced.
const SAMPLE_PRICES: Record<string, IngredientCost> = {
  'Wildflower honey': { price: 24.99, quantity: 12, unit: 'lb' },
  'Clover honey': { price: 19.99, quantity: 12, unit: 'lb' },
  'Orange blossom honey': { price: 29.99, quantity: 12, unit: 'lb' },
  'Apple juice': { price: 6.99, quantity: 1, unit: 'gal' },
  'Red wine grapes': { price: 1.75, quantity: 1, unit: 'lb' },
  'Lalvin 71B': { price: 1.49, quantity: 1, unit: 'packet' },
  'Lalvin EC-1118': { price: 1.29, quantity: 1, unit: 'packet' },
  'Lalvin D47': { price: 1.49, quantity: 1, unit: 'packet' },
  'Fermaid O': { price: 14.99, quantity: 100, unit: 'g' },
  'Go-Ferm': { price: 9.99, quantity: 50, unit: 'g' },
  'Pectic enzyme': { price: 3.99, quantity: 24, unit: 'tsp' },
  'Cinnamon sticks': { price: 5.99, quantity: 12, unit: '' },
  'Oak cubes': { price: 7.99, quantity: 3, unit: 'oz' },
  Blackberries: { price: 8.99, quantity: 2, unit: 'lb' },
  Strawberries: { price: 3.99, quantity: 1, unit: 'lb' },
  'Lemon peel': { price: 2.99, quantity: 1, unit: 'oz' },
  Clove: { price: 4.49, quantity: 60, unit: '' },
};

const stamp = () => {
  const now = new Date().toISOString();
  return { createdAt: now, updatedAt: now, deletedAt: null };
};

/** Copies recipe lines into a batch with fresh ids and a stage for each, by name. */
const staged = (from: IngredientLine[], stages: Record<string, IngredientStage> = {}): IngredientLine[] =>
  from.map((line) => ({ ...line, id: newId(), stage: stages[line.name] ?? 'primary' }));

/** Library ids and prices by name, filled in when the sample data loads. */
let libraryIds = new Map<string, string>();
let libraryCosts = new Map<string, IngredientCost>();

/** One ingredient line, linked to the library ingredient of that name: name, quantity, unit and an optional note on the amount. */
const line = (name: string, quantity: string, unit: string, note = ''): IngredientLine => {
  const ingredientId = libraryIds.get(name.toLowerCase());
  return { id: newId(), name, quantity, unit, amount: [joinAmount(quantity, unit), note].filter(Boolean).join(', '), ...(ingredientId ? { ingredientId } : {}) };
};
const lines = (...items: Parameters<typeof line>[]): IngredientLine[] => items.map((args) => line(...args));

/** Batch lines keep the price they were bought at: the library's price, as when any batch is saved. */
const priced = (from: IngredientLine[]): IngredientLine[] =>
  from.map((l) => {
    const cost = libraryCosts.get(l.name.toLowerCase());
    return cost ? { ...l, cost } : l;
  });

const at = (daysAgo: number, hour = 18) => `${daysFromToday(-daysAgo)}T${String(hour).padStart(2, '0')}:00:00`;

/** A local yyyy-mm-ddThh:mm some hours from now, for a schedule that's always partway through. */
const hoursFromNow = (hours: number) => {
  const d = new Date(Date.now() + hours * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * A TOSNA nutrient schedule, as the Nutrients calculator makes one: Go-Ferm for a 5 g packet of
 * yeast, and the Fermaid-O in four doses, each a line, with the plan on the batch.
 */
const tosna = (og: number, gallons: number, need: 'low' | 'medium' | 'high', pitchedAt: string) => {
  const dose = String(Math.round((fermaidOGrams(og, gallons, need) / 4) * 10) / 10);
  const goFermLine = line('Go-Ferm', String(Math.round(goFerm(5).grams * 10) / 10), 'g');
  const doses = [1, 2, 3, 4].map(() => line('Fermaid O', dose, 'g'));
  return { lines: [goFermLine, ...doses], plan: { pitchedAt, og, need, lineIds: doses.map((d) => d.id), goFermLineId: goFermLine.id } };
};

/** The stores samples go in. Ingredients aren't among them: the library is yours to keep. */
const SAMPLE_STORES: StoreName[] = ['recipes', 'batches', 'events', 'cellar', 'pours', 'equipment', 'stock', 'shopping', 'packaging', 'reminders', 'photos'];
// Records kept (a cleared sample's are flagged deleted, and come back when it's loaded again).
const idsIn = async (store: StoreName) => new Set((await getAll<{ id: string; deletedAt?: string | null }>(store)).filter((r) => !r.deletedAt).map((r) => r.id));

let loading: Promise<void> | null = null;

/**
 * Loads the sample data, once: with it loaded already, only what was deleted since comes back. A
 * second tap while it's loading waits for the first.
 */
export function loadSampleData(): Promise<void> {
  loading ??= (async () => {
    if (hasSampleData(await loadSettings())) await restoreSampleData();
    else await addSampleData();
  })().finally(() => {
    loading = null;
  });
  return loading;
}

/** Adds it, and remembers what was added (everything that wasn't there before), so Clear the sample data takes away just that. */
async function addSampleData(): Promise<void> {
  const before = new Map<StoreName, Set<string>>();
  for (const store of SAMPLE_STORES) before.set(store, await idsIn(store));
  await writeSampleData();
  const ids: Record<string, string[]> = {};
  for (const store of SAMPLE_STORES) ids[store] = [...(await idsIn(store))].filter((id) => !before.get(store)!.has(id));
  await saveSettings({ sample: { loadedAt: new Date().toISOString(), ids } });
}

/** Whether sample data is loaded (and not cleared since). */
export const hasSampleData = (settings: Pick<Settings, 'sample'>) => !!settings.sample && Object.values(settings.sample.ids).some((list) => list.length > 0);

/** The sample batches, recipes, bottles and equipment that were deleted, by store. */
async function deletedSampleData(): Promise<Map<RestorableStore, { id: string }[]>> {
  const ids = (await loadSettings()).sample?.ids ?? {};
  const deleted = new Map<RestorableStore, { id: string }[]>();
  for (const store of RESTORABLE) {
    const gone = deletedSamples(await getAll<{ id: string }>(store), ids[store]);
    if (gone.length) deleted.set(store, gone);
  }
  return deleted;
}

/** Whether any of the sample data was deleted, for Restore sample data. */
export const anySampleDeleted = async () => (await deletedSampleData()).size > 0;

/** Brings back the samples that were deleted, as they were. A batch's timeline and a bottle's pours were kept with them. */
async function restoreSampleData(): Promise<void> {
  const now = new Date().toISOString();
  for (const [store, gone] of await deletedSampleData()) await putMany(store, gone.map((r) => ({ ...r, deletedAt: null, updatedAt: now })));
}

/**
 * Takes away the sample data, and what was added to it since: entries, reminders and photos on a
 * sample batch, bottles from one and their pours. Your own batches and the ingredient library stay.
 */
export async function clearSampleData(): Promise<void> {
  const ids = (await loadSettings()).sample?.ids ?? {};
  const of = (store: string) => new Set(ids[store] ?? []);
  const sampleBatches = of('batches');
  const sampleCellar = new Set(of('cellar'));
  for (const c of await cellar.list()) if (c.batchId && sampleBatches.has(c.batchId)) sampleCellar.add(c.id);
  // Photos first (a batch's go; a cover or a label in use stays), then the rest, a store at a time.
  for (const id of sampleBatches) await releasePhotos({ batchId: id });
  for (const id of of('recipes')) await releasePhotos({ recipeId: id });
  for (const id of of('photos')) await photos.remove(id);
  const now = new Date().toISOString();
  const go = async <T extends { id: string; deletedAt?: string | null }>(store: StoreName, gone: (r: T) => boolean) => {
    const marked = (await getAll<T>(store)).filter((r) => !r.deletedAt && gone(r)).map((r) => ({ ...r, deletedAt: now, updatedAt: now }));
    if (marked.length) await putMany(store, marked);
  };
  await go<BatchEvent>('events', (e) => of('events').has(e.id) || sampleBatches.has(e.batchId));
  await go<Reminder>('reminders', (r) => of('reminders').has(r.id) || (!!r.batchId && sampleBatches.has(r.batchId)));
  await go<Pour>('pours', (p) => of('pours').has(p.id) || sampleCellar.has(p.cellarEntryId));
  await go<CellarEntry>('cellar', (c) => sampleCellar.has(c.id));
  await go<Batch>('batches', (b) => sampleBatches.has(b.id));
  await go<Recipe>('recipes', (r) => of('recipes').has(r.id));
  for (const store of ['stock', 'shopping', 'packaging', 'equipment'] as const) await go<{ id: string }>(store, (r) => of(store).has(r.id));
  await saveSettings({ sample: null });
}

async function writeSampleData(): Promise<void> {
  // The samples use the starter ingredients, plus a few of their own.
  await ensureStarterIngredients();
  const existing = await ingredients.list();
  for (const item of SAMPLE_INGREDIENTS) if (!existing.some((i) => i.id === item.id)) await ingredients.save(item);
  // Starter ingredients the samples use get a price, unless they already have one.
  for (const item of await ingredients.list()) {
    const price = SAMPLE_PRICES[item.name];
    if (price && !item.cost) await ingredients.save({ ...item, cost: price });
  }
  const library = await ingredients.list();
  libraryIds = new Map(library.map((i) => [i.name.toLowerCase(), i.id]));
  libraryCosts = new Map(library.filter((i) => i.cost).map((i) => [i.name.toLowerCase(), i.cost as IngredientCost]));

  const recipe = (data: Omit<Recipe, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'isPublished'>): Recipe => ({
    ...data,
    id: newId(),
    isPublished: false,
    ...stamp(),
  });

  const traditional = recipe({
    name: 'First Traditional',
    beverageType: 'mead',
    style: 'Traditional',
    batchSizeL: L_PER_GAL,
    targetOG: 1.1,
    targetFG: 1.0,
    ingredients: lines(['Wildflower honey', '3', 'lb'], ['Spring water', '1', 'gal', 'topped up'], ['Lalvin 71B', '1', 'packet'], ['Fermaid O', '4', 'g', 'split in 3']),
    steps: [
      'Sanitize everything that touches the mead.',
      'Mix the honey into half the water until dissolved, then top up to 1 gallon.',
      'Take an OG reading, then pitch the yeast.',
      'Add nutrients on days 1, 2 and 4.',
      'Rack off the sediment once gravity is stable, then age until clear.',
    ],
    icon: 'traditional',
    color: '#E8A33A',
    rating: 8,
    notes: 'A forgiving first recipe. Dry, clean and ready to drink in about three months.',
    ageFor: { amount: 3, unit: 'months' },
  });

  const blackberry = recipe({
    name: 'Bramble Melomel',
    beverageType: 'mead',
    style: 'Melomel',
    batchSizeL: L_PER_GAL,
    targetOG: 1.115,
    targetFG: 1.01,
    ingredients: lines(['Clover honey', '3', 'lb'], ['Blackberries', '2', 'lb', 'frozen'], ['Spring water', '1', 'gal', 'topped up'], ['Lalvin EC-1118', '1', 'packet'], ['Pectic enzyme', '0.5', 'tsp']),
    steps: [
      'Thaw the blackberries and add them to a sanitized bucket with pectic enzyme.',
      'Dissolve the honey in water and pour it over the fruit.',
      'Pitch the yeast. Punch the fruit cap down daily for the first week.',
      'Rack off the fruit after 2 to 3 weeks.',
      'Age at least 6 months.',
    ],
    icon: 'blackberry',
    color: '#4A2A5E',
    rating: 9,
    notes: 'Deep purple and jammy. Gets much better with a year in the bottle.',
    ageFor: { amount: 6, unit: 'months' },
  });
  // Bramble Melomel has two versions: the first had less honey and a shorter age, and #1 was brewed from it.
  const brambleV1: RecipeSnapshot = {
    ...snapshotOf(blackberry),
    ingredients: blackberry.ingredients.map((l) => (l.name === 'Clover honey' ? { ...l, id: newId(), quantity: '2.5', amount: '2.5 lb' } : { ...l, id: newId() })),
    targetOG: 1.104,
    ageFor: { amount: 4, unit: 'months' },
  };
  blackberry.versions = [
    { number: 1, name: 'Original', savedAt: new Date(`${daysFromToday(-230)}T12:00:00`).toISOString(), snapshot: brambleV1 },
    { number: 2, name: 'More honey', savedAt: new Date(`${daysFromToday(-12)}T12:00:00`).toISOString(), snapshot: snapshotOf(blackberry) },
  ];
  blackberry.currentVersion = 2;

  const cyser = recipe({
    name: 'Orchard Cyser',
    beverageType: 'mead',
    style: 'Cyser',
    batchSizeL: L_PER_GAL,
    targetOG: 1.09,
    targetFG: 1.005,
    ingredients: lines(['Apple juice', '1', 'gal', 'no preservatives'], ['Orange blossom honey', '1.5', 'lb'], ['Cinnamon sticks', '1', ''], ['Lalvin D47', '1', 'packet']).map((l) =>
      l.name === 'Cinnamon sticks' ? { ...l, stage: 'secondary' as const } : l,
    ),
    steps: ['Warm a little juice and dissolve the honey in it.', 'Combine with the rest of the juice, take an OG reading and pitch the yeast.', 'Add the cinnamon stick in secondary for 1 to 2 weeks, tasting as you go.'],
    icon: 'apple',
    color: '#D9B44A',
    rating: null,
    notes: '',
  });

  const batch = (data: Omit<Batch, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>): Batch => ({ ...data, id: newId(), ...stamp() });

  const b1 = batch({
    name: 'Bramble Melomel #2',
    recipeId: blackberry.id,
    recipeVersion: 2,
    beverageType: 'mead',
    style: 'Melomel',
    status: 'primary',
    startDate: daysFromToday(-9),
    volumeL: L_PER_GAL,
    og: 1.114,
    targetFG: 1.01,
    ingredients: priced([...staged(blackberry.ingredients), line('Fermaid O', '3', 'g', 'split in 2'), { ...line('Oak cubes', '1', 'oz', 'medium toast'), stage: 'aging' }]),
    icon: 'blackberry',
    color: '#4A2A5E',
    rating: null,
    notes: '',
  });
  const b2 = batch({
    name: 'Orchard Cyser',
    recipeId: cyser.id,
    beverageType: 'mead',
    style: 'Cyser',
    status: 'secondary',
    startDate: daysFromToday(-34),
    volumeL: L_PER_GAL,
    og: 1.092,
    targetFG: 1.0,
    ingredients: priced(staged(cyser.ingredients, { 'Cinnamon sticks': 'secondary' })),
    icon: 'apple',
    extraIcons: ['cinnamon'],
    color: '#D9B44A',
    rating: 7,
    notes: '',
  });
  const b3 = batch({
    name: 'Winter Spice',
    recipeId: null,
    beverageType: 'mead',
    style: 'Metheglin',
    status: 'aging',
    startDate: daysFromToday(-120),
    volumeL: L_PER_GAL,
    og: 1.105,
    targetFG: 1.0,
    ingredients: priced([
      ...lines(['Wildflower honey', '3', 'lb'], ['Spring water', '1', 'gal', 'topped up'], ['Lalvin D47', '1', 'packet']),
      ...lines(['Cinnamon sticks', '2', ''], ['Clove', '4', ''], ['Oranges', '1', '', 'zest only']).map((l) => ({ ...l, stage: 'secondary' as const })),
    ]),
    icon: 'cinnamon',
    extraIcons: ['spice-mix', 'orange'],
    color: '#B5672F',
    rating: 8.5,
    notes: 'Go easy on the cloves next time.',
  });
  // Planned with a nutrient schedule, counting from its planned start.
  const sunriseNutrients = tosna(1.11, 5, 'medium', `${daysFromToday(7)}T18:00`);
  const b4 = batch({
    name: 'Strawberry Sunrise',
    recipeId: null,
    beverageType: 'mead',
    style: 'Melomel',
    status: 'planned',
    startDate: daysFromToday(7),
    volumeL: 5 * L_PER_GAL,
    og: null,
    targetFG: 1.0,
    ingredients: priced(
      [...lines(['Clover honey', '12', 'lb'], ['Strawberries', '15', 'lb', 'frozen, then thawed'], ['Spring water', '4', 'gal', 'topped up'], ['Pectic enzyme', '2.5', 'tsp'], ['Lalvin 71B', '1', 'packet']), ...sunriseNutrients.lines],
    ),
    nutrientPlan: sunriseNutrients.plan,
    icon: 'strawberry',
    color: '#E5646A',
    rating: null,
    notes: 'A big batch for summer. Freezing the berries first helps them give up their juice.',
  });
  // Two days in, on a TOSNA schedule: Go-Ferm and the first dose in, the second due now.
  const pitched = hoursFromNow(-50);
  const blossomNutrients = tosna(1.105, 1, 'low', pitched);
  const b7 = batch({
    name: 'Orange Blossom Traditional',
    recipeId: null,
    beverageType: 'mead',
    style: 'Traditional',
    status: 'primary',
    startDate: pitched.slice(0, 10),
    volumeL: L_PER_GAL,
    og: 1.105,
    targetFG: 1.01,
    ingredients: priced([...lines(['Orange blossom honey', '3', 'lb'], ['Spring water', '1', 'gal', 'topped up'], ['Lalvin D47', '1', 'packet']), ...blossomNutrients.lines]),
    icon: 'traditional',
    extraIcons: ['orange'],
    color: '#E8B04B',
    rating: null,
    notes: 'D47 needs little nitrogen, so its Fermaid-O doses are small. Keep it under 68 °F.',
    nutrientPlan: blossomNutrients.plan,
  });
  const b5 = batch({
    name: 'First Traditional',
    recipeId: traditional.id,
    beverageType: 'mead',
    style: 'Traditional',
    status: 'bottled',
    startDate: daysFromToday(-210),
    volumeL: L_PER_GAL,
    og: 1.1,
    targetFG: 1.0,
    ingredients: priced(staged(traditional.ingredients)),
    icon: 'traditional',
    color: '#E8A33A',
    rating: 8,
    notes: '',
  });

  const b6 = batch({
    name: 'Lemon Hydromel',
    recipeId: null,
    beverageType: 'mead',
    style: 'Hydromel',
    status: 'aging',
    startDate: daysFromToday(-62),
    volumeL: 2.5 * L_PER_GAL,
    og: 1.05,
    targetFG: 1.0,
    ingredients: priced([
      ...lines(['Orange blossom honey', '4', 'lb'], ['Spring water', '2.5', 'gal', 'topped up'], ['Fermaid O', '5', 'g', 'split in 2'], ['Lalvin EC-1118', '1', 'packet']),
      { ...line('Lemon peel', '0.5', 'oz', 'zest of 2 lemons'), stage: 'secondary' as const },
    ]),
    icon: 'lemon',
    color: '#E9D46A',
    rating: 7.5,
    notes: 'Light and quick. Kegged and carbonated to drink young.',
  });

  // The first Bramble: bottled and archived, its bottles in the cellar. Archived batches sit on the shelf as books.
  const b0 = batch({
    name: 'Bramble Melomel #1',
    recipeId: blackberry.id,
    recipeVersion: 1,
    beverageType: 'mead',
    style: 'Melomel',
    status: 'archived',
    statusBeforeArchive: 'bottled',
    startDate: daysFromToday(-220),
    volumeL: L_PER_GAL,
    og: 1.104,
    targetFG: 1.0,
    ingredients: priced(staged(brambleV1.ingredients)),
    icon: 'blackberry',
    color: '#4A2A5E',
    rating: null,
    notes: 'The first try at this recipe. #2 gets oak.',
  });

  // A red wine, on a finished Fermaid K and DAP schedule for grapes that brought 120 ppm of their own.
  // Six weeks in, pressed, and in malolactic, so its sulfite waits.
  const wineDoses = lines(['Fermaid K', '4.7', 'g'], ['Fermaid K', '4.7', 'g'], ['DAP', '1.5', 'g'], ['DAP', '1.5', 'g']);
  const wine = batch({
    name: 'Backyard Merlot',
    recipeId: null,
    beverageType: 'wine',
    style: 'Red',
    status: 'secondary',
    startDate: daysFromToday(-42),
    volumeL: 5 * L_PER_GAL,
    og: 1.095,
    targetFG: 0.995,
    ingredients: priced([
      ...lines(['Red wine grapes', '75', 'lb', 'crushed and destemmed'], ['Potassium metabisulfite', '1.6', 'g', 'at crush'], ['Pectic enzyme', '2.5', 'tsp'], ['Tartaric acid', '19', 'g'], ['Lalvin RC-212', '2', 'packet']),
      ...wineDoses,
      ...lines(['Malolactic bacteria', '1', 'packet'], ['Oak, French', '2', 'oz', 'medium toast']).map((l) => ({ ...l, stage: 'secondary' as const })),
    ]),
    nutrientPlan: { pitchedAt: at(41, 12).slice(0, 16), og: 1.095, need: 'medium', lineIds: wineDoses.slice(0, 2).map((l) => l.id), goFermLineId: null, mix: 'kdap', dapLineIds: wineDoses.slice(2).map((l) => l.id), juiceYan: 120 },
    icon: 'grape',
    color: '#6E1F35',
    rating: null,
    notes: 'Merlot from a neighbor\'s vines. Punched down twice a day on the skins.',
  });

  // A 6 gal cider split after primary: 5 gal stays plain in the carboy, a gallon goes on oak to try it.
  // The cider stops at Split, and each part is a sub-batch with its own timeline from then on, made the
  // way the app's split makes them.
  const splitDay = daysFromToday(-30) + 'T18:00';
  const cider = batch({
    name: 'Heirloom Cider',
    recipeId: null,
    beverageType: 'cider',
    style: 'Heirloom',
    status: 'secondary',
    startDate: daysFromToday(-50),
    volumeL: 6 * L_PER_GAL,
    og: 1.052,
    targetFG: 1.0,
    ingredients: priced(lines(['Apple juice', '6', 'gal', 'no preservatives'], ['Pectic enzyme', '3', 'tsp'], ['Fermaid O', '6', 'g'], ['Lalvin 71B', '1', 'packet'])),
    icon: 'apple~red',
    color: '#E3AE4E',
    rating: null,
    notes: 'Split after primary to try a gallon on oak.',
  });
  const split = planSplit(
    cider,
    [
      { name: 'Heirloom Cider A', vesselId: 'sample-carboy', volumeL: 5 * L_PER_GAL },
      { name: 'Heirloom Cider B', vesselId: 'sample-jug-b', volumeL: L_PER_GAL },
    ],
    splitDay,
    newId,
  );
  const ciderSplit: Batch = split.parent;
  const ciderA: Batch = { ...split.children[0], ...stamp(), status: 'aging', rating: 7, notes: 'The plain cider, for comparison.' };
  const ciderB: Batch = {
    ...split.children[1],
    ...stamp(),
    notes: 'A gallon on oak cubes, to see if the rest should get some.',
    ingredients: [...split.children[1].ingredients, ...priced([{ ...line('Oak cubes', '0.25', 'oz', 'medium toast'), stage: 'secondary' as const }])],
  };

  const event = (batchId: string, type: EventType, date: string, value: number | null = null, note = ''): BatchEvent => ({
    id: newId(),
    batchId,
    type,
    date,
    value,
    note,
    ...stamp(),
  });

  const stage = (batchId: string, date: string, fromStatus: BatchStatus, toStatus: BatchStatus, note = ''): BatchEvent => ({
    ...event(batchId, 'status', date, null, note),
    fromStatus,
    toStatus,
    auto: false,
  });

  /** Ingredient entries for a batch's lines that went in at a time: those in `stage`, or just the named ones. */
  const logged = (b: Batch, date: string, which: IngredientStage | string[], note = ''): BatchEvent[] =>
    b.ingredients
      .filter((l) => (Array.isArray(which) ? which.includes(l.name) : (l.stage ?? 'primary') === which))
      .map((l) => ({ ...event(b.id, 'ingredient', date, null, note), ...entryFromLine(l), ingredientLineId: l.id }));
  /** An ingredient entry that isn't for a line on the list, such as a second nutrient addition. */
  const added = (b: Batch, date: string, name: string, quantity: string, unit: string): BatchEvent => {
    const ingredientId = libraryIds.get(name.toLowerCase());
    return { ...event(b.id, 'ingredient', date), ingredient: name, quantity, unit, amount: joinAmount(quantity, unit), ...(ingredientId ? { ingredientId } : {}) };
  };
  const yeastOf = (b: Batch) => b.ingredients.filter((l) => l.name.startsWith('Lalvin')).map((l) => l.name);
  const mustOf = (b: Batch) => b.ingredients.filter((l) => (l.stage ?? 'primary') === 'primary' && !l.name.startsWith('Lalvin')).map((l) => l.name);

  const [goFermLineId, dose1] = [blossomNutrients.plan.goFermLineId, blossomNutrients.plan.lineIds[0]];
  const sampleEvents: BatchEvent[] = [
    ...logged(b7, addHours(pitched, -1), ['Orange blossom honey', 'Spring water']),
    ...logged(b7, pitched, yeastOf(b7)),
    ...b7.ingredients.filter((l) => l.id === goFermLineId).map((l) => ({ ...event(b7.id, 'ingredient', pitched, null, 'Rehydrated the yeast in it'), ...entryFromLine(l), ingredientLineId: l.id })),
    ...b7.ingredients.filter((l) => l.id === dose1).map((l) => ({ ...event(b7.id, 'ingredient', addHours(pitched, 25), null, 'Dose 1'), ...entryFromLine(l), ingredientLineId: l.id })),
    event(b7.id, 'gravity', addHours(pitched, 42), 1.094, 'Krausen on top, smells of orange blossom'),
    // The pectic enzyme isn't logged yet: its + Add shows how ingredients are ticked off.
    ...logged(b1, at(9, 17), mustOf(b1).filter((n) => !n.startsWith('Pectic') && n !== 'Fermaid O')),
    ...logged(b1, at(9), yeastOf(b1), 'Rehydrated first'),
    ...logged(b1, at(8), ['Fermaid O'], 'First half'),
    event(b1.id, 'note', at(8, 9), null, 'Punched down the fruit cap. Smells like jam already.'),
    event(b1.id, 'gravity', at(7), 1.096),
    added(b1, at(6), 'Fermaid O', '1.5', 'g'),
    event(b1.id, 'gravity', at(5), 1.071),
    event(b1.id, 'gravity', at(3), 1.048),
    event(b1.id, 'temperature', at(3, 19), 19.5),
    event(b1.id, 'ph', at(3, 19), 3.4),
    event(b1.id, 'gravity', at(1), 1.031, 'Airlock still busy'),

    ...logged(b2, at(34, 17), mustOf(b2)),
    ...logged(b2, at(34), yeastOf(b2)),
    event(b2.id, 'gravity', at(27), 1.05),
    event(b2.id, 'gravity', at(20), 1.018),
    event(b2.id, 'feeding', at(17), 1.034, 'Added 8 oz honey to push it a little stronger'),
    event(b2.id, 'gravity', at(13), 1.006),
    stage(b2.id, at(12), 'primary', 'secondary'),
    { ...event(b2.id, 'rack', at(12), null, 'Racked off the yeast'), fromVessels: [{ vesselId: 'sample-bucket', volumeL: null }], vessels: [{ vesselId: 'sample-jug-a', volumeL: null }] },
    ...logged(b2, at(12, 19), 'secondary'),
    { ...event(b2.id, 'tasting', at(4), null, 'Apple up front, cinnamon just showing. Pull the stick soon.'), rating: 7 },

    ...logged(b3, at(120, 17), mustOf(b3)),
    ...logged(b3, at(120), yeastOf(b3)),
    event(b3.id, 'gravity', at(106), 1.04),
    event(b3.id, 'gravity', at(92), 1.008),
    { ...event(b3.id, 'gravity', at(75), 1.002), final: true },
    stage(b3.id, at(74, 17), 'primary', 'secondary'),
    { ...event(b3.id, 'rack', at(74), null, 'Into the oak barrel, onto the spices'), fromVessels: [{ vesselId: 'sample-jug-c', volumeL: null }], vessels: [{ vesselId: 'sample-barrel', volumeL: null }] },
    ...logged(b3, at(74, 19), 'secondary'),
    { ...event(b3.id, 'moved', at(73)), place: 'Basement' },
    { ...event(b3.id, 'stabilize', at(60), null, 'Sorbate and sulfite'), method: 'Chemical' },
    stage(b3.id, at(60), 'secondary', 'aging'),
    // Stabilized, then backsweetened: Sugar added, not ticked to ferment.
    event(b3.id, 'backsweeten', at(55), 1.012, 'Wildflower honey to taste, about 4 oz'),

    ...logged(b5, at(210, 17), mustOf(b5).filter((n) => n !== 'Fermaid O')),
    ...logged(b5, at(210), yeastOf(b5)),
    ...logged(b5, at(209), ['Fermaid O'], 'First of three'),
    event(b5.id, 'gravity', at(196), 1.03),
    event(b5.id, 'gravity', at(180), 1.0),
    { ...event(b5.id, 'gravity', at(150), 0.998), final: true },
    stage(b5.id, at(95), 'aging', 'bottled', '5 × 750 mL'),
    // Bottle conditioned with a little honey.
    { ...event(b5.id, 'carbonate', at(95)), carbMethod: 'natural', carbLevel: 'sparkling', primer: 'Honey', primerAmount: '3 oz' },

    ...logged(b6, at(62, 17), mustOf(b6).filter((n) => n !== 'Fermaid O')),
    ...logged(b6, at(62), yeastOf(b6)),
    ...logged(b6, at(61), ['Fermaid O'], 'All at once: a small batch'),
    event(b6.id, 'gravity', at(56), 1.022),
    event(b6.id, 'gravity', at(49), 1.004),
    { ...event(b6.id, 'gravity', at(42), 0.998), final: true },
    stage(b6.id, at(41, 17), 'primary', 'secondary'),
    { ...event(b6.id, 'rack', at(41)), fromVessels: [{ vesselId: 'sample-carboy', volumeL: null }], vessels: [{ vesselId: 'sample-keg', volumeL: null }] },
    ...logged(b6, at(41, 19), 'secondary'),
    stage(b6.id, at(28), 'secondary', 'aging'),
    { ...event(b6.id, 'carbonate', at(21)), carbMethod: 'forced', carbLevel: 'petillant', psi: 12 },
    { ...event(b6.id, 'tasting', at(7), null, 'Bright and spritzy, like a honey lemonade. Gone too fast.'), rating: 7.5 },

    ...logged(b0, at(220, 17), mustOf(b0)),
    ...logged(b0, at(220), yeastOf(b0)),
    event(b0.id, 'gravity', at(213), 1.04),
    event(b0.id, 'gravity', at(200), 1.006),
    { ...event(b0.id, 'gravity', at(186), 0.999), final: true },
    stage(b0.id, at(185, 17), 'primary', 'secondary'),
    { ...event(b0.id, 'rack', at(185)), fromVessels: [{ vesselId: 'sample-bucket', volumeL: null }], vessels: [{ vesselId: 'sample-jug-a', volumeL: null }] },
    stage(b0.id, at(120), 'secondary', 'aging'),
    { ...event(b0.id, 'stabilize', at(90)), method: 'Chemical' },
    stage(b0.id, at(40), 'aging', 'bottled', '8 × 375 mL'),
    stage(b0.id, at(38), 'bottled', 'archived'),

    ...logged(wine, at(42, 12), ['Red wine grapes', 'Potassium metabisulfite', 'Pectic enzyme', 'Tartaric acid']),
    { ...event(wine.id, 'ph', at(42, 11), 3.62, 'Before the tartaric acid'), ta: 5.5 },
    ...logged(wine, at(41, 12), ['Lalvin RC-212'], 'A day after the sulfite'),
    ...wineDoses.map((l, i) => ({ ...event(wine.id, 'ingredient', at(i % 2 ? 38 : 40, 12)), ...entryFromLine(l), ingredientLineId: l.id })),
    event(wine.id, 'temperature', at(38), 27, 'Warm under the cap. Punched down.'),
    event(wine.id, 'gravity', at(38), 1.06),
    event(wine.id, 'gravity', at(35), 1.022),
    event(wine.id, 'press', at(33), null, 'Nine days on the skins. Dark, and a little grippy.'),
    { ...event(wine.id, 'gravity', at(29), 0.995), final: true },
    stage(wine.id, at(28, 17), 'primary', 'secondary'),
    { ...event(wine.id, 'rack', at(28), null, 'Off the heavy sediment'), fromVessels: [{ vesselId: 'sample-crock', volumeL: null }], vessels: [{ vesselId: 'sample-wine-carboy', volumeL: null }] },
    ...logged(wine, at(27), ['Malolactic bacteria']),
    { ...event(wine.id, 'malolactic', at(27, 19), null, 'No sulfite until it finishes'), mlf: 'started' as const },
    ...logged(wine, at(14), ['Oak, French']),
    { ...event(wine.id, 'ph', at(4), 3.55), ta: 6.1 },
    { ...event(wine.id, 'tasting', at(3), null, 'Plum and black cherry. Softer than last week.'), rating: 7.5 },

    ...logged(ciderSplit, at(50, 17), mustOf(ciderSplit)),
    ...logged(ciderSplit, at(50), yeastOf(ciderSplit)),
    event(ciderSplit.id, 'gravity', at(44), 1.018),
    event(ciderSplit.id, 'gravity', at(37), 1.002),
    { ...event(ciderSplit.id, 'gravity', at(31), 1.0), final: true },
    stage(ciderSplit.id, at(30, 17), 'primary', 'secondary'),
    {
      ...event(ciderSplit.id, 'rack', splitDay, null, 'Five gallons plain, one to try on oak'),
      fromVessels: [{ vesselId: 'sample-conical', volumeL: null }],
      vessels: [{ vesselId: 'sample-carboy', volumeL: 5 * L_PER_GAL }, { vesselId: 'sample-jug-b', volumeL: L_PER_GAL }],
    },
    stage(ciderA.id, at(14), 'secondary', 'aging'),
    { ...event(ciderA.id, 'tasting', at(6), null, 'Bone dry and crisp, like a farmhouse cider.'), rating: 7, taster: 'Jo' },
    ...logged(ciderB, at(28), ['Oak cubes']),
    event(ciderB.id, 'gravity', at(14), 0.998),
    event(ciderB.id, 'note', at(14, 19), null, 'The oak is coming through. Two more weeks, then taste against A.'),
  ];

  const c1: CellarEntry = {
    id: newId(),
    batchId: b5.id,
    name: 'First Traditional',
    style: 'Traditional',
    bottleSizeMl: 750,
    count: 3,
    bottledDate: daysFromToday(-95),
    bestAfter: daysFromToday(-5),
    location: 'Hall closet, top shelf',
    abv: 13.4,
    carbonation: 'sparkling',
    icon: 'traditional',
    color: '#E8A33A',
    rating: 8,
    notes: '',
    ...stamp(),
  };
  const c2: CellarEntry = {
    id: newId(),
    batchId: b0.id,
    name: 'Bramble Melomel #1',
    style: 'Melomel',
    bottleSizeMl: 375,
    count: 6,
    bottledDate: daysFromToday(-40),
    bestAfter: daysFromToday(140),
    location: 'Basement rack',
    abv: 13.8,
    icon: 'blackberry',
    color: '#4A2A5E',
    rating: null,
    notes: 'Still young. Try one at six months.',
    ...stamp(),
  };

  const samplePours: Pour[] = [
    { id: newId(), cellarEntryId: c1.id, date: daysFromToday(-30), count: 1, type: 'drank', note: 'Dry and floral. A little hot still.', rating: 7, ...stamp() },
    { id: newId(), cellarEntryId: c1.id, date: daysFromToday(-12), count: 1, type: 'gifted', givenTo: 'The neighbors', note: 'A thank you for the wildflower honey', rating: null, ...stamp() },
    { id: newId(), cellarEntryId: c2.id, date: daysFromToday(-8), count: 2, type: 'competition', competition: 'County fair', result: '2nd place, melomel', note: 'The judges said give it time.', rating: 7.5, ...stamp() },
  ];

  await putMany('recipes', [traditional, blackberry, cyser]);
  // Vessels, holding the batches still in one (bottled ones have left theirs), and a little gear.
  const vessel = (id: string, name: string, vesselType: VesselType, gallons: number, price: number | null, notes = ''): Equipment => ({
    id, name, kind: 'vessel', vesselType, capacityL: gallons * L_PER_GAL, capacityUnit: 'gal', price, notes, ...stamp(),
  });
  const gear = (id: string, name: string, icon: GearIcon, price: number | null, notes = '', quantity?: number): Equipment => ({
    id, name, kind: 'gear', icon, price, notes, ...(quantity ? { quantity } : {}), ...stamp(),
  });
  b1.vessels = [{ vesselId: 'sample-bucket', volumeL: null }];
  b2.vessels = [{ vesselId: 'sample-jug-a', volumeL: null }];
  b3.vessels = [{ vesselId: 'sample-barrel', volumeL: null }];
  b4.vessels = [{ vesselId: 'sample-conical', volumeL: null }];
  wine.vessels = [{ vesselId: 'sample-wine-carboy', volumeL: null }];
  b6.vessels = [{ vesselId: 'sample-keg', volumeL: null }];
  // The cider's parts are in the carboy and Jar B (the split set them); the cider itself has left its vessels.
  await putMany('equipment', [
    vessel('sample-bucket', 'Small bucket', 'bucket', 2, 14.99, 'Food-grade, with a grommet lid. Room for fruit in primary.'),
    vessel('sample-jug-a', 'Jar A', 'jar', 1, 7.99),
    vessel('sample-jug-b', 'Jar B', 'jar', 1, 7.99),
    vessel('sample-jug-c', 'Jar C', 'jar', 1, 7.99),
    vessel('sample-jug-d', 'Jar D', 'jar', 1, 7.99),
    vessel('sample-carboy', '5 gal carboy', 'carboy', 5, 39.99, 'Glass. For the day a batch grows up.'),
    vessel('sample-wine-carboy', '5 gal carboy B', 'carboy', 5, 39.99, 'Glass. The wine carboy.'),
    vessel('sample-crock', 'Primary fermenter', 'bucket', 10, 34.99, 'Wide open, for punching down grapes.'),
    vessel('sample-barrel', 'Oak barrel', 'barrel', 1, 64.99, 'Toasted American oak. Small barrels oak fast, so taste every couple of weeks.'),
    vessel('sample-keg', 'Ball lock keg', 'keg', 2.5, 89.99, 'For carbonating and serving on tap.'),
    vessel('sample-conical', 'Conical fermenter', 'tank', 7, 229.99, 'Stainless, with a dump valve for the yeast.'),
    gear('sample-hydrometer', 'Hydrometer', 'hydrometer', 12.99, 'Triple scale, with the test jar'),
    gear('sample-siphon', 'Auto-siphon', 'siphon', 14.99),
    gear('sample-ph', 'pH meter', 'ph', 24.99, 'Calibrate with the 4.0 and 7.0 buffers'),
    gear('sample-airlocks', 'Airlocks', 'airlock', 1.49, 'Three-piece', 6),
  ]);
  await putMany('batches', [b0, b1, b2, b3, b4, b5, b6, b7, wine, ciderSplit, ciderA, ciderB]);
  await putMany('events', sampleEvents);
  // A few reminders: a monthly taste that's due, a racking in six days, and one not tied to a batch.
  const reminder = (r: Pick<Reminder, 'batchId' | 'kind' | 'text' | 'dueAt' | 'repeat'>): Reminder => ({ id: newId(), ...stamp(), note: '', doneAt: null, ...r });
  await putMany('reminders', [
    reminder({ batchId: b3.id, kind: 'taste', text: '', dueAt: hoursFromNow(-2), repeat: 'monthly' }),
    reminder({ batchId: b2.id, kind: 'rack', text: 'Rack off the lees', dueAt: at(-6).slice(0, 16), repeat: 'none' }),
    reminder({ batchId: null, kind: 'other', text: 'Order more Fermaid O', dueAt: at(-1, 10).slice(0, 16), repeat: 'none' }),
  ]);
  await putMany('cellar', [c1, c2]);
  await putMany('pours', samplePours);
  // Each sample batch's OG on its timeline.
  await ensureOgEntries();
  await addSampleStock();
}

/**
 * Stock for a few ingredients, so the samples show tracking: bought at the ingredient's price (so
 * batch costs come out the same), used by the batches since, with low-stock warnings. Oak cubes were
 * counted, not bought, and there's less than Bramble #2 needs. Only for ingredients with no stock of
 * their own yet, and a warning you set is kept.
 */
async function addSampleStock(): Promise<void> {
  const plan: { name: string; low: { quantity: number; unit: string }; entries: Pick<StockEntry, 'kind' | 'date' | 'quantity' | 'unit' | 'price' | 'note'>[] }[] = [
    {
      name: 'Clover honey',
      low: { quantity: 6, unit: 'lb' },
      entries: [{ kind: 'purchase', date: at(60, 11), quantity: 12, unit: 'lb', price: 19.99, note: 'Farmers market' }],
    },
    {
      name: 'Fermaid O',
      low: { quantity: 20, unit: 'g' },
      entries: [{ kind: 'purchase', date: at(230, 12), quantity: 100, unit: 'g', price: 14.99, note: '' }],
    },
    {
      name: 'Lalvin 71B',
      low: { quantity: 2, unit: 'packet' },
      entries: [{ kind: 'purchase', date: at(130, 12), quantity: 5, unit: 'packet', price: 7.45, note: '' }],
    },
    {
      name: 'Oak cubes',
      low: { quantity: 1, unit: 'oz' },
      entries: [{ kind: 'count', date: at(20, 10), quantity: 0.5, unit: 'oz', price: null, note: 'Left over from the last bag' }],
    },
  ];
  const have = await stock.list();
  for (const item of await ingredients.list()) {
    const planned = plan.find((p) => p.name === item.name);
    if (!planned || have.some((e) => e.ingredientId === item.id)) continue;
    for (const [n, entry] of planned.entries.entries()) {
      // Bought at the ingredient's own price, when it has one: a price you set carries through.
      const paid = entry.kind === 'purchase' && item.cost ? costOf(entry.quantity, entry.unit, item.cost) : null;
      await stock.save({ id: `sample-stock-${item.id}-${n}`, ingredientId: item.id, ...entry, ...(paid != null ? { price: Math.round(paid * 100) / 100 } : {}) });
    }
    if (!item.lowStock) await ingredients.save({ ...item, lowStock: planned.low });
  }
  // One item of your own on the shopping list, beside the ones it adds from stock.
  await addSamplePackaging();
  // Campden tablets is one of the starter ingredients, so it's an ingredient (other, if it was removed).
  if ((await shopping.list()).length === 0) {
    const campden = (await ingredients.list()).find((i) => i.name === 'Campden tablets');
    await shopping.save({
      id: 'sample-shop-campden',
      kind: 'item',
      type: campden ? 'ingredient' : 'other',
      name: 'Campden tablets',
      ingredientId: campden?.id ?? null,
      equipmentId: null,
      quantity: 1,
      unit: campden?.defaultUnit ?? '',
      note: 'For the next cider',
      done: false,
    });
  }
}

/**
 * Bottles and supplies, so the samples show them: bought, some saved from store-bought wine, and
 * flip-tops counted. Only when you have none of your own.
 */
async function addSamplePackaging(): Promise<void> {
  if ((await equipment.list()).some((e) => e.kind === 'packaging')) return;
  const item = (id: string, fields: Partial<Equipment>) => equipment.save({ id, kind: 'packaging', notes: '', name: '', ...fields });
  const entry = (equipmentId: string, n: number, kind: PackagingEntry['kind'], quantity: number, price: number | null, days: number, note = '') =>
    packaging.save({ id: `${equipmentId}-${n}`, equipmentId, kind, date: at(days, 10).slice(0, 16), quantity, ...(kind === 'bought' ? { price } : {}), note, cellarEntryId: null, pourId: null });
  await item('sample-pack-750', { name: '750 ml wine bottles', packaging: 'bottle', bottleSizeMl: 750, needsClosure: true, lowAt: 11, notes: 'Clear, punted' });
  await entry('sample-pack-750', 0, 'bought', 24, 30, 90, 'Homebrew shop');
  await entry('sample-pack-750', 1, 'added', 6, null, 30, 'Saved from store-bought wine');
  await item('sample-pack-375', { name: '375 ml wine bottles', packaging: 'bottle', bottleSizeMl: 375, needsClosure: true });
  await entry('sample-pack-375', 0, 'bought', 12, 18, 90);
  await item('sample-pack-flip', { name: '16 oz flip-tops', packaging: 'bottle', bottleSizeMl: 473, needsClosure: false });
  await entry('sample-pack-flip', 0, 'counted', 18, null, 60);
  await item('sample-pack-cork', { name: '#9 corks', packaging: 'closure', closureKind: 'cork' });
  await entry('sample-pack-cork', 0, 'bought', 100, 15, 90);
  await item('sample-pack-capsule', { name: 'Shrink capsules', packaging: 'closure', closureKind: 'capsule' });
  await entry('sample-pack-capsule', 0, 'bought', 30, 6, 90);
}
