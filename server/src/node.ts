// The server on your own machine: Node 22.18 or newer and nothing else, with its database in one file.
//
//   node server/src/node.ts        PORT=8787  DB_FILE=brewhive-links.db  HOST=127.0.0.1
//                                  APP_DIR=dist to serve the app too
//                                  PHOTO_DIR=brewhive-photos for synced photos
//                                  ADDRESS, REPORT_WEBHOOK, ADD_START and SYNC_CODE: see README.md
//
// Put it behind something that does HTTPS and limits how fast one visitor can make links.

import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { appFile } from './files.ts';
import { forget, handle } from './links.ts';
import { folderFiles } from './photoFiles.ts';
import { sqlStore, type LinkStore } from './store.ts';
import { forgetSync, handleSync, isSync, type SyncServer } from './sync.ts';
import { syncStore, type SyncStore } from './syncStore.ts';
import { teller } from './tell.ts';

export function sqliteStore(file = ':memory:'): LinkStore {
  const db = new DatabaseSync(file);
  return sqlStore(async (statement, ...values) => db.prepare(statement).all(...values) as Record<string, unknown>[]);
}

/** `first` is SQL to run before anything else. */
export function sqliteSync(file = ':memory:', first = ''): SyncStore {
  const db = new DatabaseSync(file);
  if (first) db.exec(first);
  return syncStore(async (statement, ...values) => db.prepare(statement).all(...values) as Record<string, unknown>[]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const file = process.env.DB_FILE ?? 'brewhive-links.db';
  const store = sqliteStore(file);
  const photoDir = process.env.PHOTO_DIR ?? join(dirname(file), 'brewhive-photos');
  const sync: SyncServer | null = process.env.SYNC_CODE ? { store: sqliteSync(file), photos: { files: folderFiles(photoDir), bytes: Number.MAX_SAFE_INTEGER, allBytes: Number.MAX_SAFE_INTEGER }, ownCode: process.env.SYNC_CODE } : null;
  const address = process.env.ADDRESS ?? `http://${host}:${port}`;
  const appDir = process.env.APP_DIR;
  const tell = process.env.REPORT_WEBHOOK ? teller(process.env.REPORT_WEBHOOK) : undefined;
  const tidy = () => void Promise.all([forget({ store }), sync && forgetSync(sync)]).catch((e) => console.error(e));
  tidy();
  setInterval(tidy, 24 * 60 * 60 * 1000).unref();
  createServer((req, res) => {
    void (async () => {
      const body = req.method === 'POST' || req.method === 'PUT' ? { body: req as unknown as BodyInit, duplex: 'half' } : {};
      const request = new Request(new URL(req.url ?? '/', address), { method: req.method, headers: req.headers as Record<string, string>, ...body });
      const file = appDir ? await appFile(request, appDir) : null;
      const response = file ?? (isSync(request) ? await handleSync(request, sync) : await handle(request, { store, tell, secret: process.env.REPORT_WEBHOOK, addStart: process.env.ADD_START }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(() => {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  }).listen(port, host, () => console.log(`${appDir ? 'BrewHive' : 'BrewHive Cloud short links'} on http://${host}:${port}${sync ? ', with sync' : ''}`));
}
