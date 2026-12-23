// BrewHive Cloud's stand-in for hosted previews (demo.ts), which can't reach the internet: links are
// kept in this browser, so they can be made, pasted into Import and deleted, and open nowhere else.

const KEY = 'brewhive-demo-links';
let kept: Record<string, string> | null = null;

function links(): Record<string, string> {
  if (kept) return kept;
  try {
    kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    kept = {};
  }
  return kept;
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(links()));
  } catch {
    // Storage is off here: they last until the page is reloaded.
  }
}

export async function demoFetch(path: string, options: RequestInit): Promise<Response> {
  if (options.method === 'POST') {
    const { id, data, recipe } = JSON.parse(String(options.body)) as { id: string; data?: string; recipe?: string };
    links()[id] = data ?? recipe ?? '';
    save();
    return Response.json({ id }, { status: 201 });
  }
  const id = path.split('/').at(-1)!;
  const data = links()[id];
  if (!data) return Response.json({ error: 'missing' }, { status: 404 });
  if (options.method !== 'DELETE') return Response.json({ data });
  delete links()[id];
  save();
  return Response.json({});
}
