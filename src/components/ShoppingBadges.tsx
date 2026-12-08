// The shopping list's counts, beside it in More: needed for batches or out in red, and low in a
// smaller yellow badge tucked behind. Nothing when the list has neither.

import { Icon } from '../icons/Icon.tsx';
import { Link, useHere, withFrom } from '../lib/router.tsx';
import { useShopping } from '../lib/useShopping.ts';
import { useFeature } from '../db/store.ts';

export function ShoppingBadges() {
  const counts = useShopping()?.counts;
  if (!counts || (counts.urgent === 0 && counts.low === 0)) return null;
  const label = [counts.urgent > 0 ? `${counts.urgent} needed or out` : '', counts.low > 0 ? `${counts.low} low` : ''].filter(Boolean).join(', ');
  return (
    <span className="shop-badges" role="img" aria-label={label}>
      {counts.urgent > 0 && <span className="shop-badge">{counts.urgent}</span>}
      {counts.low > 0 && <span className="shop-badge shop-badge-low">{counts.low}</span>}
    </span>
  );
}

/** A link to the shopping list with its badges, for the Ingredients screen and a batch that's short. */
export function ShoppingLink({ label = 'Shopping list' }: { label?: string }) {
  // Back from the list returns here.
  const here = useHere();
  if (!useFeature('shopping')) return null;
  return (
    <Link to={withFrom('/shopping', here)} className="shop-link">
      <Icon name="cart" size={18} />
      <span>{label}</span>
      <ShoppingBadges />
      <Icon name="chevron" size={16} />
    </Link>
  );
}
