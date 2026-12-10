// "Find on Amazon" links by what's low, out or on the shopping list, with Amazon's disclosure. They
// show only where the build offers them (see lib/amazon.ts) and the setting in More is on.

import { useFeature, useSettings } from '../db/store.ts';
import { AMAZON_DISCLOSURE, AMAZON_NO_EXTRA, amazonLinksOn, amazonOffered, amazonSearchUrl, buildConfig, type AmazonConfig } from '../lib/amazon.ts';
import { Icon } from '../icons/Icon.tsx';

// Read one by one, as the build fills them in.
const CONFIG = buildConfig({ VITE_AMAZON_TAG: import.meta.env.VITE_AMAZON_TAG, VITE_AMAZON_HOST: import.meta.env.VITE_AMAZON_HOST });
const here = () => (typeof location === 'undefined' ? '' : location.hostname);

/** The links' setup, when they show here; null when they don't. They go with the shopping list. */
export function useAmazon(): AmazonConfig | null {
  const settings = useSettings();
  const shopping = useFeature('shopping');
  return shopping && amazonLinksOn(CONFIG, here(), settings) ? CONFIG : null;
}

/** Whether this copy of BrewHive offers the links at all, set on or off: for the switch in More. */
export const amazonHere = () => amazonOffered(CONFIG, here());

/** A search on Amazon for one thing. Opens outside BrewHive; never printed. */
export function AmazonLink({ query, config, compact }: { query: string; config: AmazonConfig; compact?: boolean }) {
  return (
    <a className={compact ? 'amazon-link amazon-link-compact no-print' : 'btn amazon-link no-print'} href={amazonSearchUrl(query, config)} target="_blank" rel="noopener noreferrer sponsored" aria-label={`Find ${query} on Amazon`}>
      {compact ? 'Amazon' : 'Find on Amazon'}
      <Icon name="external" size={compact ? 14 : 16} />
    </a>
  );
}

/** Amazon's disclosure, word for word, and that it costs nothing extra: wherever links show. */
export function AmazonDisclosure() {
  return (
    <p className="amazon-note no-print">
      {AMAZON_DISCLOSURE} {AMAZON_NO_EXTRA}
    </p>
  );
}
