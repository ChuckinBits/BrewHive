// The shopping list for screens to read: what the list adds by itself (worked out from stock and
// batches), your own items, and the badge counts. Recomputed whenever the database changes.

import { batches, cellar, equipment, events, ingredients, packaging, pours, shopping, stock, useQuery } from '../db/store.ts';
import { packLedgers } from './packaging.ts';
import type { LibraryIngredient, ShoppingItem } from '../db/types.ts';
import { packagingNeeds, shoppingCounts, shoppingNeeds, type ShoppingNeed } from './shopping.ts';
import { addedLines } from './stages.ts';
import { ledgerFor, type Ledger } from './stock.ts';

export interface ShoppingView {
  shown: ShoppingNeed[];
  hidden: ShoppingNeed[];
  /** Your own items, newest first; ticked ones too. */
  items: ShoppingItem[];
  /** Hidden records, to unhide. */
  hides: ShoppingItem[];
  counts: { urgent: number; low: number };
  library: LibraryIngredient[];
  ledgers: Map<string, Ledger>;
}

export function useShopping(): ShoppingView | undefined {
  return useQuery(async () => {
    const [library, entries, timeline, allBatches, records, gear, packEntries, bottles, poured] = await Promise.all([
      ingredients.list(),
      stock.list(),
      events.list(),
      batches.list(),
      shopping.list(),
      equipment.list(),
      packaging.list(),
      cellar.list(),
      pours.list(),
    ]);
    const tracked = new Set(entries.map((e) => e.ingredientId));
    const ledgers = new Map<string, Ledger>();
    for (const item of library) if (tracked.has(item.id)) ledgers.set(item.id, ledgerFor(item, entries, timeline, allBatches));
    const logged = new Set(addedLines(timeline).keys());
    const packs = gear.filter((g) => g.kind === 'packaging');
    const { shown, hidden } = shoppingNeeds(library, ledgers, allBatches, logged, records, packagingNeeds(packs, packLedgers(packs, packEntries, bottles, poured)));
    const items = records.filter((r) => r.kind === 'item').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const hides = records.filter((r) => r.kind === 'hidden');
    return { shown, hidden, items, hides, counts: shoppingCounts(shown), library, ledgers };
  }, []);
}
