// Where links are kept, and what's reported about them: three small SQLite tables. Cloudflare's D1 and Node's own SQLite both speak it.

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

export interface LinkStore {
  get(id: string): Promise<Link | null>;
  /** 'full' when `most` links were already made on `day`, 'taken' when the id was ever used. */
  add(link: Link, day: string, most: number): Promise<'added' | 'taken' | 'full'>;
  remove(id: string): Promise<void>;
  /** False when `most` reports already came in on `day`. */
  report(report: Report, day: string, most: number): Promise<boolean>;
}

/** Runs one statement and gives back its rows. */
export type Sql = (statement: string, ...values: (string | number)[]) => Promise<Record<string, unknown>[]>;

const TABLES = [
  'CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, data TEXT NOT NULL, delete_hash TEXT NOT NULL, day TEXT NOT NULL)',
  // How many were made each day: a count, with nothing about who made them. Reports have a count of their own.
  'CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, made INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS reports (link TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL, day TEXT NOT NULL)',
];

export function sqlStore(run: Sql): LinkStore {
  /** The tables are made the first time they're missed, so a new database needs no setting up. */
  const sql: Sql = async (statement, ...values) => {
    try {
      return await run(statement, ...values);
    } catch (e) {
      if (!/no such table/i.test(String(e))) throw e;
      for (const table of TABLES) await run(table);
      return run(statement, ...values);
    }
  };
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
    },
    async report({ link, reason, note }, day, most) {
      if (!(await count(`${day} reports`, most))) return false;
      await sql('INSERT INTO reports (link, reason, note, day) VALUES (?, ?, ?, ?)', link, reason, note, day);
      return true;
    },
  };
}
