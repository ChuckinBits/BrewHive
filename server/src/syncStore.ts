// Where synced brew logs are kept: SQLite tables, on D1 or Node. Everything in them that came from a
// brew log is encrypted, and tokens and codes are kept only as hashes.

import { withTables, type Sql } from './store.ts';

export interface Account {
  id: string;
  /** The last day it can send changes, or '' for no end. */
  until: string;
}

/** Where an account stands, as whoever runs the server set it (accounts.ts). */
export interface Standing {
  /** The last day it's paused, or ''. */
  paused: string;
  /** Whether nothing of it may be deleted for good. Its owner isn't told. */
  held: boolean;
}

/** A device, and the account it's linked to. */
export interface LinkedDevice {
  id: string;
  account: Account & Standing;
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

/** A record as it was before it changed. */
export interface EarlierRow {
  id: string;
  /** The start of the quarter hour it changed in, in milliseconds. */
  at: number;
  data: string;
}

/** The most a page of records can be together, unless one alone is bigger. */
const PAGE_BYTES = 2_000_000;
const PAGE_ROWS = 500;

export const SYNC_TABLES = [
  // `used_by` is the hash of the recovery key it was used with, so sending the same request twice is fine, or what addCode says.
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

/** Apart from the others, as a database from before photos has only those. */
const PHOTO_TABLES = [
  // The photos themselves are files (sync.ts). `ready` is 0 until one is all there, and again once
  // its file is to go. It's 2 for one that was deleted and can still be brought back, and `day` is then when that was.
  'CREATE TABLE IF NOT EXISTS sync_photos (account TEXT NOT NULL, id TEXT NOT NULL, size INTEGER NOT NULL, day TEXT NOT NULL, ready INTEGER NOT NULL, PRIMARY KEY (account, id)) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS sync_photos_unready ON sync_photos (day) WHERE ready = 0',
  'CREATE INDEX IF NOT EXISTS sync_photos_deleted ON sync_photos (account, day, size) WHERE ready = 2',
  `CREATE TRIGGER IF NOT EXISTS sync_photos_in AFTER INSERT ON sync_photos BEGIN
    INSERT INTO sync_space (account, photos, bytes) VALUES (NEW.account, 1, NEW.size), ('', 1, NEW.size) ON CONFLICT (account) DO UPDATE SET photos = photos + 1, bytes = bytes + excluded.bytes;
  END`,
  `CREATE TRIGGER IF NOT EXISTS sync_photos_new_size AFTER UPDATE OF size ON sync_photos BEGIN
    UPDATE sync_space SET bytes = bytes + NEW.size - OLD.size WHERE account IN (NEW.account, '');
  END`,
  `CREATE TRIGGER IF NOT EXISTS sync_photos_out AFTER DELETE ON sync_photos BEGIN
    UPDATE sync_space SET photos = photos - 1, bytes = bytes - OLD.size WHERE account IN (OLD.account, '');
  END`,
  // The sums for each account, and for all of them under '', so checking for space doesn't read every photo.
  // Last, as no photo can be added without it: then the triggers are there for the first one.
  'CREATE TABLE IF NOT EXISTS sync_space (account TEXT PRIMARY KEY, photos INTEGER NOT NULL, bytes INTEGER NOT NULL) WITHOUT ROWID',
];

/** Apart from the others too, as it's newer. */
const EARLIER_TABLES = [
  // What a record was before its first change in each quarter hour: every time zone's days start at one. In the
  // order they're read, and with the size first so that adding them up doesn't read what's in them.
  'CREATE TABLE IF NOT EXISTS sync_earlier (account TEXT NOT NULL, at INTEGER NOT NULL, id TEXT NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (account, at, id)) WITHOUT ROWID',
  // For an account that had too much: only what's after `at` is all there.
  'CREATE TABLE IF NOT EXISTS sync_earlier_cut (account TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID',
];

/** Apart from the others too, as these are newer still. */
export const MARK_TABLES = [
  // `paused` is the last day of a pause, and `held` the day a hold started, from when `recovery` and `wrapped` are what
  // the account had. `gone` is the day it was deleted: a held one stays until the hold ends, and then the daily tidying gets it.
  "CREATE TABLE IF NOT EXISTS sync_marks (account TEXT PRIMARY KEY, paused TEXT NOT NULL DEFAULT '', held TEXT NOT NULL DEFAULT '', gone TEXT NOT NULL DEFAULT '', recovery TEXT NOT NULL DEFAULT '', wrapped TEXT NOT NULL DEFAULT '') WITHOUT ROWID",
  // Each day's numbers for an account: devices linked, and bytes downloaded.
  'CREATE TABLE IF NOT EXISTS sync_usage (account TEXT NOT NULL, day TEXT NOT NULL, links INTEGER NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (account, day)) WITHOUT ROWID',
];
/**
 * Adds a code's days to an account when addCode marks it as used, so that both happen or neither does. The mark is
 * 'added', the day it was added and the account. The new days start after the ones it has, or that day if those are over.
 */
const ADDS_DAYS = `CREATE TRIGGER IF NOT EXISTS sync_codes_added AFTER UPDATE OF used_by ON sync_codes WHEN OLD.used_by = '' AND NEW.used_by LIKE 'added %' BEGIN
    UPDATE sync_accounts SET until = CASE NEW.days WHEN 0 THEN '' ELSE DATE(MAX(until, SUBSTR(NEW.used_by, 7, 10)), '+' || NEW.days || ' days') END WHERE id = SUBSTR(NEW.used_by, 18);
  END`;
const HELD = "(SELECT account FROM sync_marks WHERE held <> '')";

/** What an account's photos can take, and what everyone's can. */
export interface PhotoLimits {
  photos: number;
  bytes: number;
  allBytes: number;
}

export type SyncStore = ReturnType<typeof syncStore>;

export function syncStore(run: Sql) {
  const sql = withTables(run, [...SYNC_TABLES, ...MARK_TABLES]);
  const photoSql = withTables(run, [...PHOTO_TABLES, ...MARK_TABLES]);
  const earlierSql = withTables(run, [...EARLIER_TABLES, ...MARK_TABLES]);
  return {
    /** The days a code gives, or null when it isn't one or someone else used it. */
    async useCode(hash: string, by: string): Promise<number | null> {
      const [row] = await sql("UPDATE sync_codes SET used_by = ? WHERE hash = ? AND used_by IN ('', ?) RETURNING days", by, hash, by);
      return row ? Number(row.days) : null;
    },
    /**
     * Adds a code's days (0: no end) to an account that has an end. `again` is when this account added it before, which
     * changes nothing, so sending the same request twice is fine. Null when it isn't a code or was used otherwise.
     */
    async addCode(hash: string, account: string, day: string): Promise<{ days: number; until: string; again: boolean } | null> {
      // Every time, as the tables are there from before it was.
      await sql(ADDS_DAYS);
      const [added] = await sql("UPDATE sync_codes SET used_by = ? WHERE hash = ? AND used_by = '' AND EXISTS (SELECT 1 FROM sync_accounts WHERE id = ? AND until <> '') RETURNING days", `added ${day} ${account}`, hash, account);
      const [code] = added ? [added] : await sql("SELECT days FROM sync_codes WHERE hash = ? AND used_by LIKE 'added %' AND SUBSTR(used_by, 18) = ?", hash, account);
      if (!code) return null;
      const [row] = await sql('SELECT until FROM sync_accounts WHERE id = ?', account);
      return { days: Number(code.days), until: String(row.until), again: !added };
    },
    /** Makes the account unless there's one with this recovery key, and gives back whichever it is. */
    async addAccount(a: { id: string; recovery: string; wrapped: string; until: string; day: string }): Promise<Account> {
      await sql('INSERT INTO sync_accounts (id, recovery, wrapped, until, made) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', a.id, a.recovery, a.wrapped, a.until, a.day);
      const [row] = await sql('SELECT id, until FROM sync_accounts WHERE recovery = ?', a.recovery);
      return { id: String(row.id), until: String(row.until) };
    },
    async byRecovery(recovery: string): Promise<{ account: string; wrapped: string } | null> {
      const [row] = await sql("SELECT id, wrapped FROM sync_accounts WHERE recovery = ? AND id NOT IN (SELECT account FROM sync_marks WHERE gone <> '')", recovery);
      return row ? { account: String(row.id), wrapped: String(row.wrapped) } : null;
    },
    async setRecovery(account: string, recovery: string, wrapped: string): Promise<void> {
      await sql('UPDATE sync_accounts SET recovery = ?, wrapped = ? WHERE id = ?', recovery, wrapped, account);
    },
    /** A held one only looks deleted: nobody gets in any more, and removeAccount is for when the hold ends. */
    async hideAccount(account: string, day: string): Promise<void> {
      await sql('UPDATE sync_marks SET gone = ? WHERE account = ?', day, account);
      await sql('DELETE FROM sync_links WHERE account = ?', account);
    },
    /** Those that were deleted and aren't held (any more). */
    async goneAccounts(): Promise<string[]> {
      return (await sql("SELECT account FROM sync_marks WHERE gone <> '' AND held = ''")).map((r) => String(r.account));
    },
    async removeAccount(account: string): Promise<void> {
      // Its photos are deleted by whoever asks for unreadyPhotos next.
      await photoSql("UPDATE sync_photos SET ready = 0, day = '' WHERE account = ?", account);
      // Devices first: from then on nothing can add to what's being deleted.
      for (const table of ['sync_devices', 'sync_links', 'sync_records']) await sql(`DELETE FROM ${table} WHERE account = ?`, account);
      for (const table of ['sync_earlier', 'sync_earlier_cut']) await earlierSql(`DELETE FROM ${table} WHERE account = ?`, account);
      await sql("UPDATE sync_codes SET used_by = 'added' WHERE used_by LIKE 'added %' AND SUBSTR(used_by, 18) = ?", account);
      await sql('DELETE FROM sync_accounts WHERE id = ?', account);
      // The mark last: with it, the daily tidying finishes what stopped halfway.
      for (const table of ['sync_usage', 'sync_marks']) await sql(`DELETE FROM ${table} WHERE account = ?`, account);
    },
    async standing(account: string): Promise<Standing> {
      const [row] = await sql('SELECT paused, held FROM sync_marks WHERE account = ?', account);
      return { paused: String(row?.paused ?? ''), held: !!row?.held };
    },

    /** 'full' when the account has `most` devices already, and 'there' when it's one of them. */
    async addDevice(d: { id: string; account: string; token: string; day: string }, most: number): Promise<'added' | 'there' | 'full'> {
      const values = [d.id, d.account, d.token, d.day, d.account, most];
      const added = await sql('INSERT INTO sync_devices (id, account, token, seen) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM sync_devices WHERE account = ?) < ? ON CONFLICT DO NOTHING RETURNING id', ...values);
      if (added.length) return 'added';
      return (await sql('SELECT id FROM sync_devices WHERE token = ? AND account = ?', d.token, d.account)).length ? 'there' : 'full';
    },
    async device(token: string): Promise<LinkedDevice | null> {
      const [row] = await sql(
        `SELECT d.id, d.seen, a.id AS account, a.until, m.paused, m.held FROM sync_devices d JOIN sync_accounts a ON a.id = d.account LEFT JOIN sync_marks m ON m.account = a.id
         WHERE d.token = ? AND COALESCE(m.gone, '') = ''`,
        token,
      );
      return row ? { id: String(row.id), seen: String(row.seen), account: { id: String(row.account), until: String(row.until), paused: String(row.paused ?? ''), held: !!row.held } } : null;
    },
    /** One more device linked on `day`. False, counting nothing, when there were `most` after `since`. */
    async countLink(account: string, day: string, since: string, most: number): Promise<boolean> {
      const rows = await sql(
        `INSERT INTO sync_usage (account, day, links, bytes) SELECT ?, ?, 1, 0 WHERE (SELECT COALESCE(SUM(links), 0) FROM sync_usage WHERE account = ? AND day > ?) < ?
         ON CONFLICT (account, day) DO UPDATE SET links = links + 1 RETURNING links`,
        ...[account, day, account, since, most],
      );
      return rows.length > 0;
    },
    /** Counts a download. False, counting nothing, when the day's were `most` bytes already. */
    async countDownload(account: string, day: string, bytes: number, most = Number.MAX_SAFE_INTEGER): Promise<boolean> {
      return (await sql('INSERT INTO sync_usage (account, day, links, bytes) VALUES (?, ?, 0, ?) ON CONFLICT (account, day) DO UPDATE SET bytes = bytes + excluded.bytes WHERE bytes < ? RETURNING bytes', account, day, bytes, most)).length > 0;
    },
    async forgetUsage(day: string): Promise<void> {
      await sql('DELETE FROM sync_usage WHERE day < ?', day);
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

    /**
     * Before these are written: keeps what they'd replace, unless what was there before is kept for that
     * quarter hour already. One that's then refused did no harm, as it was like that at some point in it.
     * `most` is the bytes kept for an account, and the oldest go first.
     */
    async keepEarlier(account: string, changes: Change[], at: number, most: number): Promise<void> {
      const replaced = JSON.stringify(changes.filter((c) => c.base).map(({ id, base }) => ({ id, base })));
      const kept = await earlierSql(
        `INSERT INTO sync_earlier (account, at, id, size, data)
         SELECT r.account, ?, r.id, r.size, r.data FROM json_each(?) j JOIN sync_records r ON r.account = ? AND r.id = j.value ->> 'id' AND r.seq = j.value ->> 'base'
         WHERE true ON CONFLICT DO NOTHING RETURNING size`,
        ...[at, replaced, account],
      );
      if (!kept.length) return;
      const [sum] = await earlierSql('SELECT SUM(size) AS bytes FROM sync_earlier WHERE account = ?', account);
      if (Number(sum.bytes) <= most) return;
      // Whole quarter hours: the running total takes all of one together.
      const [cut] = await earlierSql('SELECT MAX(at) AS at FROM (SELECT at, SUM(size) OVER (ORDER BY at DESC) AS upto FROM sync_earlier WHERE account = ?) WHERE upto > ?', account, most);
      await earlierSql('INSERT INTO sync_earlier_cut (account, at) VALUES (?, ?) ON CONFLICT (account) DO UPDATE SET at = excluded.at', account, Number(cut.at));
      await earlierSql('DELETE FROM sync_earlier WHERE account = ? AND at <= ?', account, Number(cut.at));
    },
    /** A page of them after one, oldest first, and whether there's more. `cut` is the last quarter hour some went from, or 0. */
    async earlier(account: string, after: { at: number; id: string }): Promise<{ changes: EarlierRow[]; more: boolean; cut: number }> {
      const next = await earlierSql('SELECT at, id, size FROM sync_earlier WHERE account = ? AND (at, id) > (?, ?) ORDER BY at, id LIMIT ?', account, after.at, after.id, PAGE_ROWS + 1);
      const [cut] = await earlierSql('SELECT at FROM sync_earlier_cut WHERE account = ?', account);
      let bytes = 0;
      let count = 0;
      while (count < Math.min(next.length, PAGE_ROWS) && (count === 0 || bytes + Number(next[count].size) <= PAGE_BYTES)) bytes += Number(next[count++].size);
      const last = next[count - 1];
      const rows = count ? await earlierSql('SELECT at, id, data FROM sync_earlier WHERE account = ? AND (at, id) > (?, ?) AND (at, id) <= (?, ?) ORDER BY at, id', account, after.at, after.id, Number(last.at), String(last.id)) : [];
      return { changes: rows.map((r) => ({ id: String(r.id), at: Number(r.at), data: String(r.data) })), more: next.length > count, cut: Number(cut?.at ?? 0) };
    },
    async forgetEarlier(before: number): Promise<void> {
      await earlierSql(`DELETE FROM sync_earlier WHERE at < ? AND account NOT IN ${HELD}`, before);
    },

    /** How big one is, or null when it isn't there. */
    async photoSize(account: string, id: string): Promise<number | null> {
      const [row] = await photoSql('SELECT size FROM sync_photos WHERE account = ? AND id = ? AND ready = 1', account, id);
      return row ? Number(row.size) : null;
    },
    /** Keeps a place for a photo that's about to come. False when there's no space for it. */
    async expectPhoto(p: { account: string; id: string; size: number; day: string }, most: PhotoLimits): Promise<boolean> {
      const rows = await photoSql(
        `INSERT INTO sync_photos (account, id, size, day, ready) SELECT ?, ?, ?, ?, 0
         WHERE NOT EXISTS (SELECT 1 FROM sync_space WHERE account = ? AND (photos >= ? OR bytes + ? > ?)) AND NOT EXISTS (SELECT 1 FROM sync_space WHERE account = '' AND bytes + ? > ?)
         ON CONFLICT (account, id) DO UPDATE SET size = excluded.size, day = excluded.day, ready = 0 RETURNING id`,
        ...[p.account, p.id, p.size, p.day, p.account, most.photos, p.size, most.bytes, p.size, most.allBytes],
      );
      return rows.length > 0;
    },
    /** All of it is there. Nothing happens when the account was deleted meanwhile, so it goes too. */
    async havePhoto(account: string, id: string): Promise<void> {
      await sql('UPDATE sync_photos SET ready = 1 WHERE account = ? AND id = ? AND EXISTS (SELECT 1 FROM sync_accounts WHERE id = ?)', account, id, account);
    },
    /** Deletes one, so that it can still be brought back. One that never came whole is only to go. */
    async deletePhoto(account: string, id: string, day: string): Promise<void> {
      await photoSql("UPDATE sync_photos SET day = CASE ready WHEN 1 THEN ? ELSE '' END, ready = CASE ready WHEN 1 THEN 2 ELSE 0 END WHERE account = ? AND id = ? AND ready < 2", day, account, id);
    },
    /** False when it isn't there any more. */
    async bringBackPhoto(account: string, id: string): Promise<boolean> {
      return (await photoSql('UPDATE sync_photos SET ready = 1 WHERE account = ? AND id = ? AND ready = 2 RETURNING id', account, id)).length > 0;
    },
    /** The ones that can be brought back, if deleted on `since` or later. */
    async deletedPhotos(account: string, since: string): Promise<string[]> {
      return (await photoSql('SELECT id FROM sync_photos WHERE account = ? AND ready = 2 AND day >= ?', account, since)).map((r) => String(r.id));
    },
    /** Lets go of enough of an account's deleted ones for `size` bytes, or of everyone's. The oldest go first. False when there are none. */
    async makeRoom(account: string | null, size: number): Promise<boolean> {
      const rows = await photoSql(
        `UPDATE sync_photos SET ready = 0, day = '' WHERE ready = 2 AND (account, id) IN
         (SELECT account, id FROM (SELECT account, id, size, SUM(size) OVER (ORDER BY day, account, id) AS upto FROM sync_photos WHERE ready = 2 AND ${account === null ? `account NOT IN ${HELD}` : 'account = ?'}) WHERE upto - size < ?) RETURNING id`,
        ...(account === null ? [size] : [account, size]),
      );
      return rows.length > 0;
    },
    /** Lets go of the ones deleted before `day`. */
    async dropDeleted(day: string): Promise<void> {
      await photoSql(`UPDATE sync_photos SET ready = 0, day = '' WHERE ready = 2 AND day < ? AND account NOT IN ${HELD}`, day);
    },
    /** Photos to delete: dropped, or never all there and from before `day`. */
    async unreadyPhotos(day: string, most: number): Promise<{ account: string; id: string }[]> {
      const rows = await photoSql('SELECT account, id FROM sync_photos WHERE ready = 0 AND day < ? LIMIT ?', day, most);
      return rows.map((r) => ({ account: String(r.account), id: String(r.id) }));
    },
    /** Once their files are gone. */
    async forgetPhotos(photos: { account: string; id: string }[], day: string): Promise<void> {
      await photoSql("DELETE FROM sync_photos WHERE ready = 0 AND day < ? AND (account, id) IN (SELECT value ->> 'account', value ->> 'id' FROM json_each(?))", day, JSON.stringify(photos));
    },
    /** Without the deleted ones, which make room when it's needed. `gone` is how much those are. */
    async photoSpace(account: string): Promise<{ photos: number; bytes: number; gone: { photos: number; bytes: number } }> {
      const [row] = await photoSql('SELECT photos, bytes FROM sync_space WHERE account = ?', account);
      const [gone] = await photoSql('SELECT COUNT(*) AS photos, COALESCE(SUM(size), 0) AS bytes FROM sync_photos WHERE account = ? AND ready = 2', account);
      return { photos: Number(row?.photos ?? 0) - Number(gone.photos), bytes: Number(row?.bytes ?? 0) - Number(gone.bytes), gone: { photos: Number(gone.photos), bytes: Number(gone.bytes) } };
    },
  };
}
