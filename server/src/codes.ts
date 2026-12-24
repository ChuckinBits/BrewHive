// Makes Cloud codes, which turn on sync and backup for one account each:
//
//   node server/src/codes.ts 5 365      five codes, for a year each (0 days: no end)
//
// It prints the codes to give out, and the SQL that lets the server take them. Only their hashes go in
// the database, so keep the codes: they can't be shown again.

import { pathToFileURL } from 'node:url';
import { sha256 } from './links.ts';
import { plainCode } from './sync.ts';
import { SYNC_TABLES } from './syncStore.ts';

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export async function newCodes(count: number, days: number): Promise<{ codes: string[]; sql: string }> {
  const four = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => LETTERS[b & 31]).join('');
  const codes = Array.from({ length: count }, () => `BREW-${four()}-${four()}`);
  const rows = await Promise.all(codes.map(async (c) => `('${await sha256(plainCode(c))}', ${days})`));
  return { codes, sql: `${SYNC_TABLES[0]};\nINSERT INTO sync_codes (hash, days) VALUES ${rows.join(', ')};` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [count = 1, days = 365] = process.argv.slice(2).map(Number);
  if (![count, days].every((n) => Number.isInteger(n) && n >= 0 && n <= 100_000) || count < 1 || count > 100) {
    console.error('Usage: node server/src/codes.ts <how many, 1 to 100> <days, or 0 for no end>');
    process.exit(1);
  }
  const { codes, sql } = await newCodes(count, days);
  console.log(`${codes.join('\n')}\n\n${sql}`);
}
