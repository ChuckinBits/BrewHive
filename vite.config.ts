import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudConfig } from './src/lib/cloudAddress.ts';

/**
 * The Content-Security-Policy for the built app. BrewHive loads nothing from anywhere else, and the
 * one place it can talk to is BrewHive Cloud, for the short links you choose to make or open. If
 * anything ever slipped into the page, it couldn't load a script or send data anywhere else. Styles
 * allow inline because React sets style attributes. Added to the build only: the dev server injects
 * inline scripts.
 */
const csp = (cloud: string) => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${new URL(cloud).origin}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(cloud: string): Plugin {
  return {
    name: 'brewhive-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp(cloud) }, injectTo: 'head-prepend' }],
  };
}

// base './' keeps every asset path relative, so the same build works on
// GitHub Pages, a custom domain, or any folder of a self-hosted server.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), contentSecurityPolicy(cloudConfig(loadEnv(mode, process.cwd(), 'VITE_')).address)],
}));
