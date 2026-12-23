// The server on your own machine: Node 22.18 or newer and nothing else, with its database in one file.
//
//   node server/src/node.ts        PORT=8787  DB_FILE=brewhive-links.db  HOST=127.0.0.1
//                                  ADDRESS, REPORT_WEBHOOK and ADD_START: see README.md
//
// Put it behind something that does HTTPS and limits how fast one visitor can make links.

import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { forget, handle } from './links.ts';
import { sqlStore, type LinkStore } from './store.ts';
import { teller } from './tell.ts';

export function sqliteStore(file = ':memory:'): LinkStore {
  const db = new DatabaseSync(file);
  return sqlStore(async (statement, ...values) => db.prepare(statement).all(...values) as Record<string, unknown>[]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const store = sqliteStore(process.env.DB_FILE ?? 'brewhive-links.db');
  const address = process.env.ADDRESS ?? `http://${host}:${port}`;
  const tell = process.env.REPORT_WEBHOOK ? teller(process.env.REPORT_WEBHOOK) : undefined;
  const tidy = () => void forget({ store }).catch((e) => console.error(e));
  tidy();
  setInterval(tidy, 24 * 60 * 60 * 1000).unref();
  createServer((req, res) => {
    void (async () => {
      const body = req.method === 'POST' ? { body: req as unknown as BodyInit, duplex: 'half' } : {};
      const request = new Request(new URL(req.url ?? '/', address), { method: req.method, headers: req.headers as Record<string, string>, ...body });
      const response = await handle(request, { store, tell, secret: process.env.REPORT_WEBHOOK, addStart: process.env.ADD_START });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(() => {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  }).listen(port, host, () => console.log(`BrewHive Cloud short links on http://${host}:${port}`));
}
