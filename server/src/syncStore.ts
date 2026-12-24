// Where synced brew logs are kept: SQLite tables, on D1 or Node. Everything in them that came from a
// brew log is encrypted, and tokens and codes are kept only as hashes.

import { withTables, type Sql } from './store.ts';

export interface Account {
  id: string;
  /** The last day it can send changes, or '' for no end. */
  until: string;
}

/** A device, and the account it's linked to. */
export interface LinkedDevice {
  id: string;
  account: Account;
  /** The last day it was here. */
  seen: string;
}

/** A device as the others see it. Its name is encrypted. */
export interface DeviceRow {
  id: string;
  name: string;
  seen: string;
}

/** `base` is the number the device last saw on this record, 0 for a new one. */
export interface Change {
  id: string;
  base: number;
  data: string;
}

export interface Row {
  id: string;
  seq: number;
  data: string;
}

/** The most a page of records can be together, unless one alone is bigger. */
const PAGE_BYTES = 2_000_000;
const PAGE_ROWS = 500;

export const SYNC_TABLES = [
  // `used_by` is the hash of the recovery key it was used with, so sending the same request twice is fine.
  "CREATE TABLE IF NOT EXISTS sync_codes (hash TEXT PRIMARY KEY, days INTEGER NOT NULL, used_by TEXT NOT NULL DEFAULT '') WITHOUT ROWID",
  // `wrapped` is the data key, locked with the recovery key.
  'CREATE TABLE IF NOT EXISTS sync_accounts (id TEXT PRIMARY KEY, recovery TEXT NOT NULL UNIQUE, wrapped TEXT NOT NULL, until TEXT NOT NULL, made TEXT NOT NULL)',
  "CREATE TABLE IF NOT EXISTS sync_devices (id TEXT PRIMARY KEY, account TEXT NOT NULL, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', seen TEXT NOT NULL)",
  'CREATE INDEX IF NOT EXISTS sync_devices_of ON sync_devices (account)',
  // One code at a time for each account.
  'CREATE TABLE IF NOT EXISTS sync_links (account TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, wrapped TEXT NOT NULL, expires INTEGER NOT NULL) WITHOUT ROWID',
  // `seq` goes up by at least one with every change in an account, so "what's new since" is one number.
  'CREATE TABLE IF NOT EXISTS sync_records (account TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (account, id))',
  'CREATE UNIQUE INDEX IF NOT EXISTS sync_records_new ON sync_records (account, seq, size)',
];

export type SyncStore = ReturnType<typeof syncStore>;

export function syncStore(run: Sql) {
  const sql = withTables(run, SYNC_TABLES);
  return {
    /** The days a code gives, or null when it isn't one or someone else used it. */
    async useCode(hash: string, by: string): Promise<number | null> {
      const [row] = await sql("UPDATE sync_codes SET used_by = ? WHERE hash = ? AND used_by IN ('', ?) RETURNING days", by, hash, by);
      return row ? Number(row.days) : null;
    },
    /** Makes the account unless there's one with this recovery key, and gives back whichever it is. */
    async addAccount(a: { id: string; recovery: string; wrapped: string; until: string; day: string }): Promise<Account> {
      await sql('INSERT INTO sync_accounts (id, recovery, wrapped, until, made) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', a.id, a.recovery, a.wrapped, a.until, a.day);
      const [row] = await sql('SELECT id, until FROM sync_accounts WHERE recovery = ?', a.recovery);
      return { id: String(row.id), until: String(row.until) };
    },
    async byRecovery(recovery: string): Promise<{ account: string; wrapped: string } | null> {
      const [row] = await sql('SELECT id, wrapped FROM sync_accounts WHERE recovery = ?', recovery);
      return row ? { account: String(row.id), wrapped: String(row.wrapped) } : null;
    },
    async setRecovery(account: string, recovery: string, wrapped: string): Promise<void> {
      await sql('UPDATE sync_accounts SET recovery = ?, wrapped = ? WHERE id = ?', recovery, wrapped, account);
    },
    async removeAccount(account: string): Promise<void> {
      // Devices first: from then on nothing can add to what's being deleted.
      for (const table of ['sync_devices', 'sync_links', 'sync_records']) await sql(`DELETE FROM ${table} WHERE account = ?`, account);
      await sql('DELETE FROM sync_accounts WHERE id = ?', account);
    },

    /** False when the account has `most` devices already. */
    async addDevice(d: { id: string; account: string; token: string; day: string }, most: number): Promise<boolean> {
      const values = [d.id, d.account, d.token, d.day, d.account, most];
      await sql('INSERT INTO sync_devices (id, account, token, seen) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM sync_devices WHERE account = ?) < ? ON CONFLICT DO NOTHING', ...values);
      return (await sql('SELECT id FROM sync_devices WHERE token = ? AND account = ?', d.token, d.account)).length > 0;
    },
    async device(token: string): Promise<LinkedDevice | null> {
      const [row] = await sql('SELECT d.id, d.seen, a.id AS account, a.until FROM sync_devices d JOIN sync_accounts a ON a.id = d.account WHERE d.token = ?', token);
      return row ? { id: String(row.id), seen: String(row.seen), account: { id: String(row.account), until: String(row.until) } } : null;
    },
    async sawDevice(id: string, day: string): Promise<void> {
      await sql('UPDATE sync_devices SET seen = ? WHERE id = ?', day, id);
    },
    async nameDevice(id: string, name: string): Promise<void> {
      await sql('UPDATE sync_devices SET name = ? WHERE id = ?', name, id);
    },
    async devices(account: string): Promise<DeviceRow[]> {
      const rows = await sql('SELECT id, name, seen FROM sync_devices WHERE account = ? ORDER BY rowid', account);
      return rows.map((r) => ({ id: String(r.id), name: String(r.name), seen: String(r.seen) }));
    },
    /** A code it made for linking another device goes too, in case it was made by whoever took it. */
    async removeDevice(account: string, id: string): Promise<void> {
      await sql('DELETE FROM sync_devices WHERE id = ? AND account = ?', id, account);
      await sql('DELETE FROM sync_links WHERE account = ?', account);
    },

    async addLink(l: { account: string; code: string; wrapped: string; expires: number }): Promise<void> {
      await sql('INSERT INTO sync_links (account, code, wrapped, expires) VALUES (?, ?, ?, ?) ON CONFLICT (account) DO UPDATE SET code = excluded.code, wrapped = excluded.wrapped, expires = excluded.expires', l.account, l.code, l.wrapped, l.expires);
    },
    /** Gives a code's locked key once: it's gone after. */
    async takeLink(code: string, now: number): Promise<{ account: string; wrapped: string } | null> {
      const [row] = await sql('DELETE FROM sync_links WHERE code = ? AND expires > ? RETURNING account, wrapped', code, now);
      return row ? { account: String(row.account), wrapped: String(row.wrapped) } : null;
    },
    async forgetLinks(now: number): Promise<void> {
      await sql('DELETE FROM sync_links WHERE expires <= ?', now);
    },

    async size(account: string): Promise<{ records: number; bytes: number }> {
      const [row] = await sql('SELECT COUNT(*) AS records, COALESCE(SUM(size), 0) AS bytes FROM sync_records WHERE account = ?', account);
      return { records: Number(row.records), bytes: Number(row.bytes) };
    },
    /**
     * Saves the changes whose record is still as the device last saw it, and gives back their new
     * numbers. The rest were changed by another device meanwhile. It's one statement, so nobody can
     * see a number before what it belongs to is there.
     */
    async write(account: string, changes: Change[]): Promise<{ id: string; seq: number }[]> {
      const rows = await sql(
        `INSERT INTO sync_records (account, id, seq, size, data)
         SELECT ?, j.value ->> 'id', (SELECT COALESCE(MAX(seq), 0) FROM sync_records WHERE account = ?) + 1 + j.key, LENGTH(j.value ->> 'data'), j.value ->> 'data'
         FROM json_each(?) j LEFT JOIN sync_records r ON r.account = ? AND r.id = j.value ->> 'id'
         WHERE COALESCE(r.seq, 0) = j.value ->> 'base'
         ON CONFLICT (account, id) DO UPDATE SET seq = excluded.seq, size = excluded.size, data = excluded.data
         RETURNING id, seq`,
        ...[account, account, JSON.stringify(changes), account],
      );
      return rows.map((r) => ({ id: String(r.id), seq: Number(r.seq) }));
    },
    /** The numbers these records have now, leaving out any that aren't there. */
    async numbers(account: string, ids: string[]): Promise<{ id: string; seq: number }[]> {
      const rows = await sql('SELECT r.id, r.seq FROM json_each(?) j JOIN sync_records r ON r.account = ? AND r.id = j.value', JSON.stringify(ids), account);
      return rows.map((r) => ({ id: String(r.id), seq: Number(r.seq) }));
    },
    /** A page of what changed after `since`, oldest first, and whether there's more. */
    async read(account: string, since: number): Promise<{ records: Row[]; more: boolean }> {
      const next = await sql('SELECT seq, size FROM sync_records WHERE account = ? AND seq > ? ORDER BY seq LIMIT ?', account, since, PAGE_ROWS + 1);
      let bytes = 0;
      let count = 0;
      while (count < Math.min(next.length, PAGE_ROWS) && (count === 0 || bytes + Number(next[count].size) <= PAGE_BYTES)) bytes += Number(next[count++].size);
      if (!count) return { records: [], more: false };
      const rows = await sql('SELECT id, seq, data FROM sync_records WHERE account = ? AND seq > ? AND seq <= ? ORDER BY seq', account, since, Number(next[count - 1].seq));
      return { records: rows.map((r) => ({ id: String(r.id), seq: Number(r.seq), data: String(r.data) })), more: next.length > count };
    },
  };
}
