// The server on your own machine: Node 22.18 or newer and nothing else, with its database in one file.
//
//   node server/src/node.ts        PORT=8787  DB_FILE=brewhive-links.db  HOST=127.0.0.1
//
// Put it behind something that does HTTPS and limits how fast one visitor can make links.

import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { handle } from './links.ts';
import { sqlStore, type LinkStore } from './store.ts';

export function sqliteStore(file = ':memory:'): LinkStore {
  const db = new DatabaseSync(file);
  return sqlStore(async (statement, ...values) => db.prepare(statement).all(...values) as Record<string, unknown>[]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const store = sqliteStore(process.env.DB_FILE ?? 'brewhive-links.db');
  createServer((req, res) => {
    void (async () => {
      const body = req.method === 'POST' ? { body: req as unknown as BodyInit, duplex: 'half' } : {};
      const request = new Request(`http://localhost${req.url ?? '/'}`, { method: req.method, headers: req.headers as Record<string, string>, ...body });
      const response = await handle(request, { store });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    })().catch(() => {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  }).listen(port, host, () => console.log(`BrewHive Cloud short links on http://${host}:${port}`));
}
