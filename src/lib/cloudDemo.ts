// BrewHive Cloud's stand-in for hosted previews (demo.ts), which can't reach the internet: links are
// kept in this browser, so they can be made, listed, pasted into Import and deleted, and open nowhere
// else. Public Recipes has a few examples. The app itself is built without this file (cloud.ts).

import { abvOf, gist, refusalOf, searchable } from '../../server/src/filter.ts';
import type { PublicRecipe } from './cloud.ts';
import { decodeShared, encodeShared, type SharedRecipe } from './recipeShare.ts';

const KEY = 'brewhive-demo-links';
const LISTED = 'brewhive-demo-listed';
const VIEWS = 'brewhive-demo-views';
const LIKES = 'brewhive-demo-likes';
const memory: Record<string, Record<string, string>> = {};

function read(key: string): Record<string, string> {
  if (memory[key]) return memory[key];
  try {
    memory[key] = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, string>;
  } catch {
    memory[key] = {};
  }
  return memory[key];
}

function save(key: string): void {
  try {
    localStorage.setItem(key, JSON.stringify(read(key)));
  } catch {
    // Storage is off here: they last until the page is reloaded.
  }
}

const example = (name: string, style: string, targetOG: number, targetFG: number, icon: string, color: string, fruit: [string, string], by?: string, type: SharedRecipe['type'] = 'mead'): SharedRecipe => ({
  ...{ brewhive: 'recipe', format: 1, id: `example-${icon}`, version: 1, name, by, type, style, batchSizeL: 3.7854, volumeUnit: 'gal', targetOG, targetFG, icon, color },
  ingredients: [
    { name: type === 'mead' ? 'Wildflower honey' : 'Apple juice', quantity: type === 'mead' ? '2.5' : '1', unit: type === 'mead' ? 'lb' : 'gal' },
    { name: fruit[0], quantity: fruit[1], unit: 'lb', stage: 'secondary' },
  ],
  steps: ['Mix everything but the fruit and pitch the yeast.', 'Rack onto the fruit after two weeks.', 'Bottle once it is clear.'],
  notes: 'An example, only in this preview.',
});
const examples = (): Record<string, SharedRecipe> => ({
  exampLeA: example('Orchard Cyser', 'Cyser', 1.09, 1.006, 'apple', '#d9a441', ['Apples', '3'], 'Sam'),
  exampLeB: example('Strawberry Session', 'Melomel', 1.052, 1.002, 'strawberry', '#e2606a', ['Strawberries', '2']),
  exampLeC: example('Lemon Pyment', 'Pyment', 1.092, 1.001, 'lemon', '#ecd35a', ['White grapes', '4'], 'Ash'),
  exampLeD: example('Backyard Cider', 'Dry cider', 1.05, 1, 'apple', '#7fa650', ['Crabapples', '1'], 'Robin', 'cider'),
});

async function dataOf(id: string): Promise<string | undefined> {
  const made = examples();
  return Object.hasOwn(made, id) ? encodeShared(made[id]) : read(KEY)[id];
}

/** The examples have some to start with. Yours is counted on top. */
const EXAMPLE_LIKES: Record<string, number> = { exampLeA: 4, exampLeB: 17, exampLeC: 1, exampLeD: 9 };
const likesOf = (id: string) => (EXAMPLE_LIKES[id] ?? 0) + (id in read(LIKES) ? 1 : 0);

/** Everything that's listed, newest first. */
async function listed(): Promise<[string, SharedRecipe][]> {
  const own = Object.keys(read(LISTED)).filter((id) => read(KEY)[id]);
  const recipes = await Promise.all(own.map(async (id): Promise<[string, SharedRecipe]> => [id, await decodeShared(read(KEY)[id])]));
  return [...recipes.reverse(), ...Object.entries(examples())];
}

async function search(query: URLSearchParams): Promise<Response> {
  const words = searchable(query.get('q') ?? '').split(' ');
  const found = (await listed())
    .filter(([, r]) => !query.get('type') || r.type === query.get('type'))
    .filter(([, r]) => words.every((w) => searchable([r.name, r.by, r.style, ...r.ingredients.map((l) => l.name)].join(' ')).includes(w)));
  if (query.get('sort') === 'name') found.sort(([, a], [, b]) => a.name.localeCompare(b.name));
  if (query.get('sort') === 'liked') found.sort(([a], [b]) => likesOf(b) - likesOf(a));
  const recipes = found.map(([id, r]): PublicRecipe => ({ id, name: r.name, by: r.by ?? '', type: r.type, style: r.style ?? '', abv: abvOf(r), icons: [r.icon ?? '', ...(r.extraIcons ?? [])].filter(Boolean), color: r.color ?? '', likes: likesOf(id) }));
  return Response.json({ recipes, more: false });
}

async function listing(id: string, method = 'GET'): Promise<Response> {
  const data = read(KEY)[id];
  if (!data) return Response.json({ error: 'missing' }, { status: 404 });
  if (method === 'DELETE') delete read(LISTED)[id];
  if (method === 'POST') {
    const shared = await decodeShared(data);
    const refusal = refusalOf(shared);
    if (refusal) return Response.json(refusal, { status: 422 });
    if ((await listed()).some(([other, r]) => other !== id && gist(r) === gist(shared))) return Response.json({ error: 'copy' }, { status: 409 });
    read(LISTED)[id] = '1';
  }
  save(LISTED);
  // Nobody else can open a preview's links, and your own recipe can't be added, so adds stay at 0.
  return Response.json({ listed: id in read(LISTED), state: 'ok', views: Number(read(VIEWS)[id] ?? 0), added: 0, likes: likesOf(id) });
}

export async function demoFetch(path: string, options: RequestInit): Promise<Response> {
  if (path.startsWith('/recipes.json')) return search(new URLSearchParams(path.split('?')[1]));
  const id = path.split('/').at(-1)!;
  const liked = /^\/links\/([^/]+)\/like$/.exec(path)?.[1];
  if (liked) {
    if (!(await listed()).some(([listedId]) => listedId === liked)) return Response.json({ error: 'missing' }, { status: 404 });
    if (options.method === 'POST') read(LIKES)[liked] = '1';
    if (options.method === 'DELETE') delete read(LIKES)[liked];
    save(LIKES);
    return Response.json({ likes: likesOf(liked) });
  }
  if (path.endsWith('/added')) return Response.json({});
  if (path.startsWith('/list/')) return listing(id, options.method);
  if (options.method === 'POST') {
    const sent = JSON.parse(String(options.body)) as { id: string; data?: string; recipe?: string };
    read(KEY)[sent.id] = sent.data ?? sent.recipe ?? '';
    save(KEY);
    return Response.json({ id: sent.id }, { status: 201 });
  }
  const data = await dataOf(id);
  if (!data) return Response.json({ error: 'missing' }, { status: 404 });
  if (options.method !== 'DELETE') {
    if (id in read(LISTED)) read(VIEWS)[id] = String(Number(read(VIEWS)[id] ?? 0) + 1);
    save(VIEWS);
    return Response.json({ data, ...((await listed()).some(([listedId]) => listedId === id) ? { likes: likesOf(id) } : {}) });
  }
  delete read(KEY)[id];
  save(KEY);
  return Response.json({});
}
