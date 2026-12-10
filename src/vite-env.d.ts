/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** BrewHive's Amazon Associates tag, set only when brewhive.app is built (see lib/amazon.ts). */
  readonly VITE_AMAZON_TAG?: string;
  /** The one host that tag may appear on. */
  readonly VITE_AMAZON_HOST?: string;
}
