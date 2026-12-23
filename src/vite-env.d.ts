/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** BrewHive's Amazon Associates tag, set only when brewhive.app is built (see lib/amazon.ts). */
  readonly VITE_AMAZON_TAG?: string;
  /** The one host that tag may appear on. */
  readonly VITE_AMAZON_HOST?: string;
  /** Your own short link server, and where its links open (see lib/cloudAddress.ts). Missing means BrewHive's. */
  readonly VITE_CLOUD_URL?: string;
  readonly VITE_SHORT_LINK_START?: string;
}
