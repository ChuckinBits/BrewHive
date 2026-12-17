// Builds the whole app as one HTML file, for hosted previews (an artifact, a gist viewer or any
// page that takes a single file):
//
//   npm run build:preview              writes dist-preview/brewhive-preview.html
//   npm run build:preview -- <outdir>  writes <outdir>/brewhive-preview.html
//
// The preview differs from the real app on purpose:
// - Demo mode (<html data-demo="true">, src/lib/demo.ts), with its demo note hidden.
// - No service worker: hosted viewers don't allow one, and the preview is rebuilt on every change.
// - No Content-Security-Policy of its own: the host that shows it sets one.
// - The bundled fonts are left out to keep the file small; it loads them from Google Fonts
//   instead, and falls back to the system fonts where that's blocked. The real app never loads
//   anything from elsewhere.
// It uses Vite like `npm run build`, so it needs no other tools.
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outdir = path.resolve(process.argv[2] || path.join(root, 'dist-preview'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brewhive-preview-'));

// The bundled font stylesheets become empty modules.
const noBundledFonts = {
  name: 'brewhive-preview-no-fonts',
  enforce: 'pre',
  resolveId: (id) => (id.startsWith('@fontsource-variable/') ? '\0brewhive-no-font.css' : null),
  load: (id) => (id === '\0brewhive-no-font.css' ? '' : null),
};

try {
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    plugins: [noBundledFonts, react()],
    // No service worker: main.tsx registers one only when PROD is true.
    define: { 'import.meta.env.PROD': 'false' },
    build: {
      outDir: tmp,
      emptyOutDir: true,
      assetsInlineLimit: () => true,
      cssCodeSplit: false,
      modulePreload: false,
      chunkSizeWarningLimit: 4096,
      rolldownOptions: {
        input: path.join(root, 'src/main.tsx'),
        output: { entryFileNames: 'app.js', assetFileNames: 'app[extname]', codeSplitting: false },
      },
    },
  });

  const js = fs.readFileSync(path.join(tmp, 'app.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
  const cssFile = path.join(tmp, 'app.css');
  const css = fs.existsSync(cssFile) ? fs.readFileSync(cssFile, 'utf8').replace(/<\/style/gi, '<\\/style') : '';
  const html = `<!doctype html>
<html lang="en" data-demo="true">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>BrewHive</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,200..800&family=Inter:wght@100..900&display=swap">
<style>${css}</style>
<style>/* The preview looks like the real app: no demo note. */ .demo-note { display: none !important; }</style>
</head>
<body>
<div id="root"></div>
<script type="module">${js}</script>
</body>
</html>
`;
  fs.mkdirSync(outdir, { recursive: true });
  const out = path.join(outdir, 'brewhive-preview.html');
  fs.writeFileSync(out, html);
  console.log(`${path.relative(process.cwd(), out) || out}: ${Math.round(Buffer.byteLength(html) / 1024)} KB`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
