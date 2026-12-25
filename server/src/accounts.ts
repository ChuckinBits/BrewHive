// For whoever runs the server: looks up a synced account, pauses it, or keeps what it has. Nothing here
// can open a brew log. Each command prints one line of SQL to run in the sync database (on Cloudflare: its Console).
//
//   node server/src/accounts.ts find              by account number, or a recovery key someone made public
//   node server/src/accounts.ts unusual           the accounts whose numbers stand out
//   node server/src/accounts.ts pause 3F9A-12C4   for 14 days, or add a number of days, or "for-good"
//   node server/src/accounts.ts resume 3F9A-12C4
//   node server/src/accounts.ts more-devices 3F9A-12C4    starts counting linked devices from 0 again
//   node server/src/accounts.ts hold 3F9A-12C4    nothing of it is deleted for good, and its owner isn't told
//   node server/src/accounts.ts release 3F9A-12C4
//   node server/src/accounts.ts close 3F9A-12C4   deletes one that's paused and not held
//
// README.md says when to use which. A recovery key is only asked for, so it isn't kept with your
// commands, and only its hash goes in the SQL.

import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { recoveryOpener } from '../../src/lib/syncKeys.ts';
import { LINK_DAYS } from './sync.ts';

const DAY = 24 * 60 * 60 * 1000;
export const PAUSE_DAYS = 14;
const FOR_GOOD = '9999-12-31';
/** What stands out: more than this many devices linked in LINK_DAYS, or bytes downloaded in a week. */
const MANY_LINKS = 6;
const MANY_BYTES = 5_000_000_000;

/** The start of an account's id, from its number or the whole id. Null when it's neither. */
export function idStart(typed: string): string | null {
  const id = typed.trim().toLowerCase();
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return id;
  const plain = id.replace(/[\s-]/g, '');
  return /^[0-9a-f]{8}$/.test(plain) ? plain : null;
}

const day = (now: Date, days = 0) => new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
/** The account it is, if only one starts like that. */
const only = (start: string) => `id LIKE '${start}%' AND (SELECT COUNT(*) FROM sync_accounts WHERE id LIKE '${start}%') = 1`;
const mark = (start: string, column: 'paused' | 'held', value: string) =>
  `INSERT INTO sync_marks (account, ${column}) SELECT id, '${value}' FROM sync_accounts WHERE ${only(start)} ON CONFLICT (account) DO UPDATE SET ${column} = excluded.${column} RETURNING account, ${column};`;

const about = (now: Date) => {
  const sum = (what: string, days: number) => `(SELECT COALESCE(SUM(${what}), 0) FROM sync_usage u WHERE u.account = a.id AND u.day > '${day(now, -days)}')`;
  return `UPPER(SUBSTR(a.id, 1, 4) || '-' || SUBSTR(a.id, 5, 4)) AS number, ${sum('links', LINK_DAYS)} AS linked_this_month, ROUND(${sum('bytes', 7)} / 1e9, 2) AS downloaded_gb_this_week, ROUND((SELECT COALESCE(SUM(size), 0) FROM sync_records r WHERE r.account = a.id) / 1e6 + COALESCE((SELECT bytes FROM sync_space s WHERE s.account = a.id), 0) / 1e6, 1) AS stored_mb, (SELECT COUNT(*) FROM sync_devices d WHERE d.account = a.id) AS devices, (SELECT MAX(seen) FROM sync_devices d WHERE d.account = a.id) AS last_synced, a.made, a.until, m.paused, m.held, m.gone AS deleted`;
};
const FROM = 'FROM sync_accounts a LEFT JOIN sync_marks m ON m.account = a.id';

export const sqlFor = {
  find: (start: string, now: Date) => `SELECT ${about(now)}, a.id ${FROM} WHERE a.id LIKE '${start}%';`,
  /** The key it has now, or had when a hold started. */
  findByKey: (hash: string, now: Date) => `SELECT ${about(now)}, a.id ${FROM} WHERE a.recovery = '${hash}' OR m.recovery = '${hash}';`,
  unusual: (now: Date) => `SELECT * FROM (SELECT ${about(now)} ${FROM}) WHERE linked_this_month > ${MANY_LINKS} OR downloaded_gb_this_week > ${MANY_BYTES / 1e9} ORDER BY downloaded_gb_this_week DESC, linked_this_month DESC LIMIT 50;`,
  pause: (start: string, now: Date, days: number | null = PAUSE_DAYS) => mark(start, 'paused', days === null ? FOR_GOOD : day(now, days)),
  resume: (start: string) => mark(start, 'paused', ''),
  moreDevices: (start: string) => `UPDATE sync_usage SET links = 0 WHERE account = (SELECT id FROM sync_accounts WHERE ${only(start)}) RETURNING account, day;`,
  /** With the key as it is now, as its owner may make a new one. A second hold keeps what the first one did. */
  hold: (start: string, now: Date) =>
    `INSERT INTO sync_marks (account, held, recovery, wrapped) SELECT id, '${day(now)}', recovery, wrapped FROM sync_accounts WHERE ${only(start)} ON CONFLICT (account) DO UPDATE SET held = excluded.held, recovery = excluded.recovery, wrapped = excluded.wrapped WHERE held = '' RETURNING account, held;`,
  release: (start: string) => `UPDATE sync_marks SET held = '', recovery = '', wrapped = '' WHERE account = (SELECT id FROM sync_accounts WHERE ${only(start)}) RETURNING account, gone;`,
  /** The daily tidying deletes the rest, photos included. Nobody gets in from now on. */
  close: (start: string, now: Date) => `UPDATE sync_marks SET gone = '${day(now)}' WHERE account = (SELECT id FROM sync_accounts WHERE ${only(start)}) AND paused >= '${day(now)}' AND held = '' RETURNING account, gone;`,
};

const USAGE = 'Usage: node server/src/accounts.ts find | unusual | pause <number> [days | for-good] | resume <number> | more-devices <number> | hold <number> | release <number> | close <number>';

/** The SQL a command stands for, and what to say about it. Null when it isn't one. */
export async function run([command, number = '', extra]: string[], ask: (question: string) => Promise<string>, now = new Date()): Promise<{ say: string; sql: string } | null> {
  if (command === 'unusual') return { say: 'Accounts that stand out. That’s a reason to look closer, and never proof.', sql: sqlFor.unusual(now) };
  if (command === 'find') {
    const typed = await ask('Account number or recovery key: ');
    const start = idStart(typed);
    const key = start ? null : await recoveryOpener(typed);
    if (!start && !key) return null;
    return { say: 'The account, if there is one:', sql: start ? sqlFor.find(start, now) : sqlFor.findByKey(key!.hash, now) };
  }
  const start = idStart(number);
  if (!start) return null;
  const all = 'It answers with the account. No answer means nothing was changed.';
  switch (command) {
    case 'pause': {
      const days = extra === undefined ? PAUSE_DAYS : extra === 'for-good' ? null : Number(extra);
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 366)) return null;
      return { say: `Pauses it ${days === null ? 'until you resume it' : `until ${day(now, days)}`}. ${all}`, sql: sqlFor.pause(start, now, days) };
    }
    case 'resume':
      return { say: `Ends its pause. ${all}`, sql: sqlFor.resume(start) };
    case 'more-devices':
      return { say: `Lets it link devices again. ${all}`, sql: sqlFor.moreDevices(start) };
    case 'hold':
      return { say: `Keeps everything it has from now on, even what its owner deletes. The app doesn’t show it. ${all}`, sql: sqlFor.hold(start, now) };
    case 'release':
      return { say: `Ends the hold. If its owner deleted it meanwhile, it’s deleted for good within a day. ${all}`, sql: sqlFor.release(start) };
    case 'close':
      if (idStart(await ask('This deletes its synced copy for good. Type the account number again: ')) !== start) return null;
      return { say: `Deletes it within a day, if it’s paused and not held. ${all}`, sql: sqlFor.close(start, now) };
  }
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  const found = await run(process.argv.slice(2), (question) => lines.question(question));
  lines.close();
  if (!found) {
    console.error(`That isn’t a command, or the number or key is mistyped.\n${USAGE}`);
    process.exit(1);
  }
  console.error(`${found.say}\n`);
  console.log(found.sql);
}
