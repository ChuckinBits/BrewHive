// Where links are kept: two small SQLite tables. Cloudflare's D1 and Node's own SQLite both speak it.

export interface Link {
  id: string;
  /** The encrypted recipe. Blank once it's deleted. */
  data: string;
  /** The SHA-256 of the delete code, which only the device that made the link has. */
  deleteHash: string;
}

export interface LinkStore {
  get(id: string): Promise<Link | null>;
  /** 'full' when `most` links were already made on `day`, 'taken' when the id was ever used. */
  add(link: Link, day: string, most: number): Promise<'added' | 'taken' | 'full'>;
  remove(id: string): Promise<void>;
}

/** Runs one statement and gives back its rows. */
export type Sql = (statement: string, ...values: (string | number)[]) => Promise<Record<string, unknown>[]>;

const TABLES = [
  'CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, data TEXT NOT NULL, delete_hash TEXT NOT NULL, day TEXT NOT NULL)',
  // How many were made each day: a count, with nothing about who made them.
  'CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, made INTEGER NOT NULL) WITHOUT ROWID',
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
  return {
    async get(id) {
      const [row] = await sql('SELECT data, delete_hash FROM links WHERE id = ?', id);
      return row ? { id, data: String(row.data), deleteHash: String(row.delete_hash) } : null;
    },
    async add({ id, data, deleteHash }, day, most) {
      if ((await sql('SELECT id FROM links WHERE id = ?', id)).length) return 'taken';
      const counted = await sql('INSERT INTO days (day, made) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET made = made + 1 WHERE made < ? RETURNING made', day, most);
      if (!counted.length) return 'full';
      const added = await sql('INSERT INTO links (id, data, delete_hash, day) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING RETURNING id', id, data, deleteHash, day);
      return added.length ? 'added' : 'taken';
    },
    // The recipe goes and the id stays, blank: otherwise anyone who still has the link could put
    // something else where the QR codes point.
    async remove(id) {
      await sql("UPDATE links SET data = '', delete_hash = '' WHERE id = ?", id);
    },
  };
}
