// Where BrewHive Cloud is. The build puts this one address in the Content-Security-Policy
// (vite.config.ts), so it's the only place outside itself the app can talk to.

/** brewhive.app's own. People never see it: short links start with brewhive.app. */
export const CLOUD_ADDRESS = 'https://links.brewhive.workers.dev';
export const SHORT_LINK_START = 'https://brewhive.app/r/#';

/**
 * What the build uses. Your own copy can have its own server (server/README.md): VITE_CLOUD_URL is its
 * address, and VITE_SHORT_LINK_START where its links open, such as https://brew.example.com/#.
 */
export function cloudConfig(env: { VITE_CLOUD_URL?: string; VITE_SHORT_LINK_START?: string } = {}): { address: string; linkStart: string } {
  return { address: (env.VITE_CLOUD_URL || CLOUD_ADDRESS).replace(/\/+$/, ''), linkStart: env.VITE_SHORT_LINK_START || SHORT_LINK_START };
}
