// Stock for every ingredient that tracks it, for screens to read. Recomputed whenever the database
// changes, so a logged entry or a new purchase shows up everywhere at once.

import { batches, events, ingredients, stock, useFeature, useQuery } from '../db/store.ts';
import type { IngredientCost, IngredientLine, LibraryIngredient } from '../db/types.ts';
import { averageCost, ledgerFor, type Ledger } from './stock.ts';

export interface StockView {
  library: LibraryIngredient[];
  /** Ledgers for tracked ingredients, by ingredient id. */
  ledgers: Map<string, Ledger>;
  /** Whether any ingredient tracks stock. Until one does, nothing about stock is shown. */
  anyTracked: boolean;
  /** The library ingredient a line is: by its link, or (older lines) by name. */
  itemFor: (line: Pick<IngredientLine, 'ingredientId' | 'name'>) => LibraryIngredient | undefined;
  /** A tracked ingredient's ledger for a line, if it has one. */
  ledgerForLine: (line: Pick<IngredientLine, 'ingredientId' | 'name'>) => Ledger | undefined;
  /**
   * What a batch line costs from stock: the average as of the day it was logged, or today's for a
   * line not logged yet. Undefined when stock has no price for it (not tracked, logged before tracking
   * started, or no purchase with a price), so the line's own price is used.
   */
  stockCost: (line: IngredientLine) => IngredientCost | null | undefined;
}

/**
 * With Ingredient stock switched off (Simple, or Customize), screens see no stock at all, so Have,
 * Short and Out, amounts and stock prices don't show. Costs still price lines from stock
 * (`forCosts`), as they did when stock was on: hiding stock doesn't change what a batch cost.
 */
export function useStock(forCosts = false): StockView | undefined {
  const on = useFeature('stock');
  const view = useAllStock();
  if (!view || on || forCosts) return view;
  return { ...view, ledgers: new Map(), anyTracked: false, ledgerForLine: () => undefined, stockCost: () => undefined };
}

function useAllStock(): StockView | undefined {
  return useQuery(async () => {
    const [library, entries, timeline, allBatches] = await Promise.all([ingredients.list(), stock.list(), events.list(), batches.list()]);
    const tracked = new Set(entries.map((e) => e.ingredientId));
    const ledgers = new Map<string, Ledger>();
    for (const item of library) if (tracked.has(item.id)) ledgers.set(item.id, ledgerFor(item, entries, timeline, allBatches));
    // The entry that logged each line, to price it as of then.
    const loggedBy = new Map<string, string>();
    for (const e of timeline) if (e.type === 'ingredient' && !e.deletedAt && e.ingredientLineId) loggedBy.set(e.ingredientLineId, e.id);
    const itemFor = (line: Pick<IngredientLine, 'ingredientId' | 'name'>) =>
      line.ingredientId ? library.find((i) => i.id === line.ingredientId) : library.find((i) => i.name.trim().toLowerCase() === line.name.trim().toLowerCase());
    const ledgerForLine = (line: Pick<IngredientLine, 'ingredientId' | 'name'>) => {
      const item = itemFor(line);
      return item ? ledgers.get(item.id) : undefined;
    };
    const stockCost = (line: IngredientLine) => {
      const ledger = ledgerForLine(line);
      // A price typed in for this batch on purpose wins.
      if (!ledger || (line.ownPrice && line.cost)) return undefined;
      const logged = loggedBy.get(line.id);
      // Logged before tracking started: its own price. No price from stock: its own price too.
      if (logged) return ledger.useCost.get(logged) ?? undefined;
      return averageCost(ledger) ?? undefined;
    };
    return { library, ledgers, anyTracked: ledgers.size > 0, itemFor, ledgerForLine, stockCost };
  });
}
