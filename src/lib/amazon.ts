// Amazon search links for what's low, out or on the shopping list, carrying BrewHive's Associates tag.
//
// Amazon's rules (Associates Program Operating Agreement and Participation Requirements):
// - The tag may only appear on your own Site, so the links show only where the build says the tag
//   belongs: brewhive.app sets VITE_AMAZON_TAG and VITE_AMAZON_HOST when it's built. A fork or a
//   self-hosted copy has no links unless its owner sets a tag of their own.
// - Every place with links shows the disclosure, word for word.
// - Links only, never in print, a copied list or anything shared: no prices, no tracking, no
//   per-person tags.
// - Links go to amazon.com. BrewHive's tag has OneLink, which sends people outside the US to their
//   own Amazon store, so they show whatever the currency.

import type { Settings } from '../db/types.ts';

/** Amazon's required disclosure, word for word. */
export const AMAZON_DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases.';
/** What follows it: true, since Amazon's prices are the same with or without the tag. */
export const AMAZON_NO_EXTRA = 'It costs you nothing extra.';

export interface AmazonConfig {
  /** The Associates tag, '' for links without one (previews), null for no links at all. */
  tag: string | null;
  /** The one host the links show on, or '*' for any (local previews, which carry no tag). */
  host: string;
}

/** What the build set: on brewhive.app, its tag and host; anywhere else, nothing. */
export function buildConfig(env: { VITE_AMAZON_TAG?: string; VITE_AMAZON_HOST?: string }): AmazonConfig {
  const tag = env.VITE_AMAZON_TAG;
  const host = env.VITE_AMAZON_HOST ?? '';
  // Any host (previews and the checks): links with no tag at all, whatever tag was given.
  if (host === '*') return { tag: '', host };
  if (!tag || !host) return { tag: null, host: '' };
  return { tag, host };
}

/** Whether the links can show here: on the build's own host (or any, for a preview). */
export function amazonOffered(config: AmazonConfig, hostname: string): boolean {
  return config.tag != null && (config.host === '*' || hostname === config.host);
}

/** Whether links show: where they're offered, and set on in Settings (on unless turned off). */
export function amazonLinksOn(config: AmazonConfig, hostname: string, settings: Pick<Settings, 'shoppingLinks'>): boolean {
  return amazonOffered(config, hostname) && settings.shoppingLinks !== false;
}

/** A search on amazon.com for what's needed, with the tag when there is one. */
export function amazonSearchUrl(query: string, config: AmazonConfig): string {
  const params = new URLSearchParams({ k: query.trim() });
  if (config.tag) params.set('tag', config.tag);
  return `https://www.amazon.com/s?${params.toString()}`;
}
