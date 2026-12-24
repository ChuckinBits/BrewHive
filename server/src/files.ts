// Serving the built app from the same place as the server, for your own machine (node.ts, APP_DIR).

import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** The app's file for a request, or null when it isn't for one. */
export async function appFile(request: Request, dir: string): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  let path: string;
  try {
    path = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return null;
  }
  const root = resolve(dir);
  const file = resolve(root, `.${path === '/' ? '/index.html' : path}`);
  // Nothing outside the folder, and nothing hidden in it.
  if (!file.startsWith(root + sep) || /[/\\]\.|\0/.test(path)) return null;
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) return null;
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch {
    return null;
  }
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(data), {
    headers: {
      'Content-Type': type,
      // The build names what's in assets by what's in it. The rest is asked for again, so updates arrive.
      'Cache-Control': /^\/assets\//.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    },
  });
}
