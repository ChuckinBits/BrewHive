// Where synced photos are kept, still locked: R2 on Cloudflare, or a folder on your own server.
// syncStore.ts keeps the list of them, with their sizes.

import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { PhotoFiles } from './sync.ts';

/** `path` is an account's id, a slash and the photo's name, which are only letters, digits, - and _. */
export function folderFiles(folder: string): PhotoFiles {
  const placeOf = (path: string) => join(folder, ...path.split('/'));
  return {
    async put(path, body, size) {
      const place = placeOf(path);
      // Under another name until all of it is there.
      const part = `${place}.${crypto.randomUUID()}.part`;
      await mkdir(dirname(place), { recursive: true });
      try {
        await pipeline(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(part));
        if ((await stat(part)).size !== size) return false;
        await rename(part, place);
        return true;
      } finally {
        await rm(part, { force: true });
      }
    },
    async get(path) {
      const place = placeOf(path);
      const size = await stat(place).then((s) => s.size, () => null);
      return size === null ? null : { body: Readable.toWeb(createReadStream(place)) as unknown as ReadableStream<Uint8Array>, size };
    },
    async remove(paths) {
      for (const path of paths) await rm(placeOf(path), { force: true });
    },
  };
}
