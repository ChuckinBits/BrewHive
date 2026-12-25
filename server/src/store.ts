// Where links are kept, which are in Public Recipes, and what's reported about them: a few small SQLite tables. Cloudflare's D1 and Node's own SQLite both speak it.

export interface Link {
  id: string;
  /** The recipe: encrypted, or a public one's code. Blank once it's deleted. */
  data: string;
  /** The SHA-256 of the delete code, which only the device that made the link has. */
  deleteHash: string;
}

/** What someone said about a public link, for whoever runs the server to look at. */
export interface Report {
  link: string;
  reason: string;
  note: string;
}

/** What Public Recipes shows of a recipe before it's opened. */
export interface Listed {
  id: string;
  name: string;
  by: string;
  type: string;
  style: string;
  abv: number | null;
  icons: string[];
  color: string;
}

/**
 * Where a listing stands. Three reports make it 'hidden' until whoever runs the server has looked. They
 * put it back ('cleared', which reports can't hide again) or keep it 'off'.
 */
export type ListingState = 'ok' | 'hidden' | 'cleared' | 'off';

export interface Listing {
  /** Whether its owner wants it listed. Taking it off keeps the state, so listing it again can't get around reports. */
  wanted: boolean;
  state: ListingState;
}

/** How often a recipe was opened and added while it was in Public Recipes. Only totals: nothing about who, or when. */
export interface Counts {
  views: number;
  added: number;
}

export interface Search {
  /** Words that all have to be in the recipe, lower case with no accents. */
  words: string[];
  type?: string;
  sort: 'newest' | 'name';
  /** From 0. */
  page: number;
}

export const PAGE_SIZE = 24;

export interface LinkStore {
  get(id: string): Promise<Link | null>;
  /** 'full' when `most` links were already made on `day`, 'taken' when the id was ever used. */
  add(link: Link, day: string, most: number): Promise<'added' | 'taken' | 'full'>;
  remove(id: string): Promise<void>;
  /** False when `most` reports already came in on `day`. */
  report(report: Report, day: string, most: number): Promise<boolean>;
  /** The newest reports of a link. */
  reportsOf(link: string): Promise<{ reason: string; note: string; day: string }[]>;
  /** Whether a report was counted with this code (reporterCode in links.ts). */
  reported(code: string): Promise<boolean>;
  /** Counts a report once for each code. At `hideAt` of them, the listing is hidden: true when this one did it. */
  countReport(link: string, code: string, day: string, hideAt: number): Promise<boolean>;
  /** Deletes the codes from `day` and before. */
  forgetReporters(day: string): Promise<void>;

  listing(id: string): Promise<Listing | null>;
  /** 'copy' when the same recipe is listed under another link, or was taken off the list there. `print` is what tells. */
  list(recipe: Listed & { words: string; print: string }, day: string, most: number): Promise<'listed' | 'copy' | 'full'>;
  /** The owner takes it off the list. */
  unlist(id: string): Promise<void>;
  setState(id: string, state: ListingState): Promise<void>;
  /** One more, if the recipe is in Public Recipes now. */
  countOne(id: string, what: keyof Counts): Promise<void>;
  counts(id: string): Promise<Counts>;
  /** A page of Public Recipes, and whether there's another. */
  search(search: Search): Promise<{ recipes: Listed[]; more: boolean }>;
}

/** Runs one statement and gives back its rows. */
export type Sql = (statement: string, ...values: (string | number)[]) => Promise<Record<string, unknown>[]>;

const TABLES = [
  'CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, data TEXT NOT NULL, delete_hash TEXT NOT NULL, day TEXT NOT NULL)',
  // How many were made each day: a count, with nothing about who made them. Reports have a count of their own.
  'CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, made INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS reports (link TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL, day TEXT NOT NULL)',
  // What's in Public Recipes. Only links that still have their recipe are shown, so blanking a link takes it off too.
  `CREATE TABLE IF NOT EXISTS listings (id TEXT PRIMARY KEY, print TEXT NOT NULL, name TEXT NOT NULL, by_name TEXT NOT NULL, type TEXT NOT NULL, style TEXT NOT NULL,
    abv REAL NOT NULL, icons TEXT NOT NULL, color TEXT NOT NULL, words TEXT NOT NULL, day TEXT NOT NULL, wanted INTEGER NOT NULL, state TEXT NOT NULL, reports INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS listing_prints ON listings (print)',
  // One for each connection that reported a recipe: a code that says neither who nor which, gone after 30 days.
  'CREATE TABLE IF NOT EXISTS reporters (code TEXT PRIMARY KEY, day TEXT NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS counts (id TEXT PRIMARY KEY, views INTEGER NOT NULL, added INTEGER NOT NULL) WITHOUT ROWID',
];

/** Makes the tables the first time they're missed, so a new database needs no setting up. */
export const withTables =
  (run: Sql, tables: string[]): Sql =>
  async (statement, ...values) => {
    try {
      return await run(statement, ...values);
    } catch (e) {
      if (!/no such table/i.test(String(e))) throw e;
      for (const table of tables) await run(table);
      return run(statement, ...values);
    }
  };

export function sqlStore(run: Sql): LinkStore {
  const sql = withTables(run, TABLES);
  /** One more for the day's count, unless it's full. */
  const count = async (day: string, most: number) =>
    (await sql('INSERT INTO days (day, made) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET made = made + 1 WHERE made < ? RETURNING made', day, most)).length > 0;
  return {
    async get(id) {
      const [row] = await sql('SELECT data, delete_hash FROM links WHERE id = ?', id);
      return row ? { id, data: String(row.data), deleteHash: String(row.delete_hash) } : null;
    },
    async add({ id, data, deleteHash }, day, most) {
      if ((await sql('SELECT id FROM links WHERE id = ?', id)).length) return 'taken';
      if (!(await count(day, most))) return 'full';
      const added = await sql('INSERT INTO links (id, data, delete_hash, day) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING RETURNING id', id, data, deleteHash, day);
      return added.length ? 'added' : 'taken';
    },
    // The recipe goes and the id stays, blank: otherwise anyone who still has the link could put
    // something else where the QR codes point.
    async remove(id) {
      await sql("UPDATE links SET data = '', delete_hash = '' WHERE id = ?", id);
      // One that was reported off the list keeps its print, so the same recipe can't come back under a new link.
      await sql(
        "UPDATE listings SET wanted = 0, name = '', by_name = '', style = '', abv = -1, icons = '', color = '', words = '', print = CASE WHEN state IN ('hidden', 'off') THEN print ELSE '' END WHERE id = ?",
        id,
      );
      await sql('DELETE FROM counts WHERE id = ?', id);
    },
    async report({ link, reason, note }, day, most) {
      if (!(await count(`${day} reports`, most))) return false;
      await sql('INSERT INTO reports (link, reason, note, day) VALUES (?, ?, ?, ?)', link, reason, note, day);
      return true;
    },
    async reportsOf(link) {
      const rows = await sql('SELECT reason, note, day FROM reports WHERE link = ? ORDER BY rowid DESC LIMIT 100', link);
      return rows.map((r) => ({ reason: String(r.reason), note: String(r.note), day: String(r.day) }));
    },
    async reported(code) {
      return (await sql('SELECT code FROM reporters WHERE code = ?', code)).length > 0;
    },
    async countReport(link, code, day, hideAt) {
      if (!(await sql('INSERT INTO reporters (code, day) VALUES (?, ?) ON CONFLICT (code) DO NOTHING RETURNING code', code, day)).length) return false;
      const [row] = await sql("UPDATE listings SET reports = reports + 1, state = CASE WHEN state = 'ok' AND reports + 1 >= ? THEN 'hidden' ELSE state END WHERE id = ? RETURNING state, reports", hideAt, link);
      return row?.state === 'hidden' && Number(row.reports) === hideAt;
    },
    async forgetReporters(day) {
      await sql('DELETE FROM reporters WHERE day <= ?', day);
    },
    async listing(id) {
      const [row] = await sql('SELECT wanted, state FROM listings WHERE id = ?', id);
      return row ? { wanted: Number(row.wanted) === 1, state: String(row.state) as ListingState } : null;
    },
    async list(r, day, most) {
      const copies = await sql(
        "SELECT l.id FROM listings l JOIN links k ON k.id = l.id WHERE l.print = ? AND l.id <> ? AND (l.state IN ('hidden', 'off') OR (l.wanted = 1 AND k.data <> '')) LIMIT 1",
        r.print,
        r.id,
      );
      if (copies.length) return 'copy';
      if ((await sql('UPDATE listings SET wanted = 1 WHERE id = ? RETURNING id', r.id)).length) return 'listed';
      if (!(await count(`${day} listings`, most))) return 'full';
      await sql(
        "INSERT INTO listings (id, print, name, by_name, type, style, abv, icons, color, words, day, wanted, state, reports) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'ok', 0) ON CONFLICT (id) DO UPDATE SET wanted = 1",
        ...[r.id, r.print, r.name, r.by, r.type, r.style, r.abv ?? -1, r.icons.join(' '), r.color, r.words, day],
      );
      return 'listed';
    },
    async unlist(id) {
      await sql('UPDATE listings SET wanted = 0 WHERE id = ?', id);
    },
    async setState(id, state) {
      await sql('UPDATE listings SET state = ? WHERE id = ?', state, id);
    },
    async countOne(id, what) {
      const [views, added] = what === 'views' ? [1, 0] : [0, 1];
      await sql(
        "INSERT INTO counts (id, views, added) SELECT id, ?, ? FROM listings WHERE id = ? AND wanted = 1 AND state IN ('ok', 'cleared') ON CONFLICT (id) DO UPDATE SET views = views + excluded.views, added = added + excluded.added",
        ...[views, added, id],
      );
    },
    async counts(id) {
      const [row] = await sql('SELECT views, added FROM counts WHERE id = ?', id);
      return { views: Number(row?.views ?? 0), added: Number(row?.added ?? 0) };
    },
    async search({ words, type, sort, page }) {
      // instr, as D1 takes only short patterns for LIKE.
      const where = ["l.wanted = 1 AND l.state IN ('ok', 'cleared') AND k.data <> ''", ...(type ? ['l.type = ?'] : []), ...words.map(() => 'instr(l.words, ?) > 0')];
      const rows = await sql(
        `SELECT l.id, l.name, l.by_name, l.type, l.style, l.abv, l.icons, l.color FROM listings l JOIN links k ON k.id = l.id WHERE ${where.join(' AND ')} ORDER BY ${sort === 'name' ? 'l.name COLLATE NOCASE, l.rowid' : 'l.rowid DESC'} LIMIT ? OFFSET ?`,
        ...[...(type ? [type] : []), ...words, PAGE_SIZE + 1, page * PAGE_SIZE],
      );
      const recipes = rows.slice(0, PAGE_SIZE).map((r) => ({
        ...{ id: String(r.id), name: String(r.name), by: String(r.by_name), type: String(r.type), style: String(r.style) },
        ...{ abv: Number(r.abv) < 0 ? null : Number(r.abv), icons: String(r.icons).split(' ').filter(Boolean), color: String(r.color) },
      }));
      return { recipes, more: rows.length > PAGE_SIZE };
    },
  };
}
