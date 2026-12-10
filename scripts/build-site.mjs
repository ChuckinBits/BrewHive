// Builds brewhive.app as it's published: the landing page, privacy and terms (from site/) at the
// root, and the app at app/. `npm run build` still builds the app on its own, at the root of dist/,
// for anyone hosting their own copy.
//
//   node scripts/build-site.mjs           builds the app with Vite, then the site around it
//   node scripts/build-site.mjs --app=DIR  uses an app already built in DIR (for previews)

import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'dist-site';
const prebuilt = process.argv.find((a) => a.startsWith('--app='))?.slice(6);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// The app, at app/.
if (prebuilt) cpSync(prebuilt, join(OUT, 'app'), { recursive: true });
else execSync(`npx vite build --outDir ${OUT}/app --emptyOutDir`, { stdio: 'inherit', env: process.env });

// The app's manifest keeps the identity it had at the root, so a copy installed before the move
// stays the same app (its scope covers the whole site, start_url stays the app).
const manifestPath = join(OUT, 'app', 'manifest.webmanifest');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
writeFileSync(manifestPath, JSON.stringify({ ...manifest, id: '../', scope: '../', start_url: './' }, null, 2) + '\n');

// The site, with the icons from the app's public folder.
cpSync('site', OUT, { recursive: true });
cpSync('public/favicon.svg', join(OUT, 'favicon.svg'));
cpSync('public/icons', join(OUT, 'icons'), { recursive: true });

// The app's own fonts, for the landing page (latin, variable weight). Without them it falls back
// to system fonts.
function font(pkg, to) {
  const dir = join('node_modules', '@fontsource-variable', pkg, 'files');
  if (!existsSync(dir)) return console.warn(`build-site: no ${dir}, ${to} falls back to system fonts`);
  const files = readdirSync(dir).filter((f) => f.endsWith('.woff2') && f.includes('-latin-') && f.endsWith('-normal.woff2'));
  const pick = files.find((f) => f.includes('-latin-wght-')) ?? files.find((f) => !f.includes('-ext-'));
  if (!pick) return console.warn(`build-site: no latin font in ${dir}`);
  mkdirSync(join(OUT, 'fonts'), { recursive: true });
  cpSync(join(dir, pick), join(OUT, 'fonts', to));
}
font('bricolage-grotesque', 'display.woff2');
font('inter', 'body.woff2');

console.log(`build-site: ${OUT}/ (site) and ${OUT}/app/ (app)`);
