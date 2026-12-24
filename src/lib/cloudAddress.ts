// Where BrewHive Cloud is. The build puts these addresses in the Content-Security-Policy
// (vite.config.ts), so they're the only places outside itself the app can talk to.

/** Where encrypted links are kept. People never see it: those links start with brewhive.app. */
export const CLOUD_ADDRESS = 'https://links.brewhive.workers.dev';
export const SHORT_LINK_START = 'https://brewhive.app/r/#';
/** The same server under the name public links have, as it shows them itself. */
export const PUBLIC_ADDRESS = 'https://cloud.brewhive.app';

/**
 * What the build uses. Sync uses `address` too. Your own copy can have its own server (server/README.md): VITE_CLOUD_URL is its
 * address, public links included, and VITE_SHORT_LINK_START where its links open, such as https://brew.example.com/#.
 */
export function cloudConfig(env: { VITE_CLOUD_URL?: string; VITE_SHORT_LINK_START?: string } = {}): { address: string; publicAddress: string; linkStart: string; own: boolean } {
  const own = env.VITE_CLOUD_URL?.replace(/\/+$/, '');
  return { address: own || CLOUD_ADDRESS, publicAddress: own || PUBLIC_ADDRESS, linkStart: env.VITE_SHORT_LINK_START || SHORT_LINK_START, own: !!own };
}
