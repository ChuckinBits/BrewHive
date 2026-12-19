// Ingredient stock: how much you have, worked out from purchases and counts (StockEntry) and what
// batches used (their timeline's Ingredient entries). Nothing is stored as "on hand", so editing or
// removing an entry anywhere puts the amount right by itself.
//
// Prices average over what's on hand: buying 3 oz at $4.00 when 1 oz bought at $3.33 is left makes
// it $3.83 an ounce. Each use is priced at the average as of its date, so a batch keeps what its
// ingredients really cost even after later purchases.

import type { Batch, BatchEvent, IngredientCost, LibraryIngredient, StockEntry } from '../db/types.ts';
import { convert } from './cost.ts';
import { parseNum } from './format.ts';

/** Leftovers smaller than this (rounding, mostly) count as none. */
const NONE = 1e-9;

export type StockStatus = 'ok' | 'low' | 'out';

/** One line of an ingredient's history, with what was on hand after it. */
export type StockRow =
  | { kind: 'purchase' | 'count'; entry: StockEntry; after: number; average: number | null; before: number }
  | { kind: 'use'; event: BatchEvent; batch: Batch | undefined; quantity: number; unit: string; after: number; cost: number | null; counted: boolean };

export interface Ledger {
  /** False until the ingredient has a purchase or a count. */
  tracked: boolean;
  /** The unit amounts are kept in: the unit of its first purchase or count. */
  unit: string;
  onHand: number;
  /** Average price per `unit` of what's on hand, or null when no purchase had a price. */
  average: number | null;
  /** Price per `unit` of the latest purchase with a price. */
  lastPrice: number | null;
  status: StockStatus;
  /** Newest first. */
  rows: StockRow[];
  /** What each use cost, by entry id: its amount at the average then. Null when it couldn't be priced. */
  useCost: Map<string, IngredientCost | null>;
}

/** Whether a timeline entry is this ingredient being used: by its link, or (older entries) by name. */
export function isUseOf(event: BatchEvent, item: LibraryIngredient): boolean {
  if (event.type !== 'ingredient' || event.deletedAt) return false;
  return event.ingredientId ? event.ingredientId === item.id : (event.ingredient ?? '').trim().toLowerCase() === item.name.trim().toLowerCase();
}

/**
 * An ingredient's stock from its purchases and counts and the timeline entries that used it. Uses
 * before its first purchase or count are left out: tracking starts there. Uses in deleted batches,
 * of batch lines bought for that batch (notFromStock), and entries not taken from stock (an imported
 * batch's) don't count.
 */
export function ledgerFor(item: LibraryIngredient, entries: StockEntry[], events: BatchEvent[], batches: Batch[]): Ledger {
  const own = entries.filter((e) => e.ingredientId === item.id && !e.deletedAt).sort(byDate);
  const useCost = new Map<string, IngredientCost | null>();
  if (own.length === 0) return { tracked: false, unit: item.defaultUnit, onHand: 0, average: null, lastPrice: null, status: 'ok', rows: [], useCost };

  const unit = own[0].unit;
  const start = own[0].date;
  const batchById = new Map(batches.map((b) => [b.id, b]));
  const fromStock = (e: BatchEvent) => !e.notFromStock && (!e.ingredientLineId || !(batchById.get(e.batchId)?.ingredients ?? []).some((l) => l.id === e.ingredientLineId && l.notFromStock));
  const uses = events.filter((e) => isUseOf(e, item) && e.date >= start && batchById.has(e.batchId) && !batchById.get(e.batchId)!.deletedAt && fromStock(e));

  // Same date: stock entries first, so buying and using something the same day works out.
  type Step = { date: string; order: number; stamp: string; entry?: StockEntry; event?: BatchEvent };
  const steps: Step[] = [
    ...own.map((entry) => ({ date: entry.date, order: 0, stamp: entry.createdAt, entry })),
    ...uses.map((event) => ({ date: event.date, order: 1, stamp: event.createdAt, event })),
  ].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.order - b.order || (a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : 0)));

  let onHand = 0;
  let average: number | null = null;
  let lastPrice: number | null = null;
  const rows: StockRow[] = [];
  for (const step of steps) {
    if (step.entry) {
      const entry = step.entry;
      const amount = convert(entry.quantity, entry.unit, unit) ?? 0;
      const before = onHand;
      if (entry.kind === 'count') {
        onHand = amount;
      } else {
        // Using more than was recorded (stock from before tracking) leaves nothing, not a debt.
        const left = Math.max(onHand, 0);
        if (entry.price != null && amount > 0) {
          const price = entry.price / amount;
          lastPrice = price;
          average = average == null || left <= NONE ? price : (left * average + entry.price) / (left + amount);
        }
        onHand = left + amount;
      }
      rows.push({ kind: entry.kind, entry, before, after: onHand, average });
    } else if (step.event) {
      const event = step.event;
      const quantity = parseNum(event.quantity ?? '') ?? 0;
      const eventUnit = event.unit ?? '';
      const amount = quantity > 0 ? convert(quantity, eventUnit, unit) : null;
      const counted = amount != null;
      if (counted) onHand = Math.max(onHand - amount, 0);
      const cost = counted && average != null ? amount * average : null;
      useCost.set(event.id, counted && average != null ? { price: average, quantity: 1, unit } : null);
      rows.push({ kind: 'use', event, batch: batchById.get(event.batchId), quantity, unit: eventUnit, after: onHand, cost, counted });
    }
  }
  if (onHand < NONE) onHand = 0;
  const low = item.lowStock ? convert(item.lowStock.quantity, item.lowStock.unit, unit) : null;
  const status: StockStatus = onHand <= NONE ? 'out' : low != null && onHand <= low ? 'low' : 'ok';
  return { tracked: true, unit, onHand, average, lastPrice, status, rows: rows.reverse(), useCost };
}

const byDate = (a: StockEntry, b: StockEntry) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1);

/** The price from stock, per one unit: the average of what's on hand (kept after running out). Null when untracked or never bought with a price. */
export function averageCost(ledger: Ledger): IngredientCost | null {
  return ledger.tracked && ledger.average != null ? { price: ledger.average, quantity: 1, unit: ledger.unit } : null;
}

/** "12 lb", "3 packets", "1 packet", "4" for a count. Rounded to two places. */
export function fmtAmount(quantity: number, unit: string): string {
  const n = Math.round(quantity * 100) / 100;
  const shown = n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (!unit) return shown;
  if (unit === 'packet') return `${shown} ${n === 1 ? 'packet' : 'packets'}`;
  return `${shown} ${unit}`;
}

/** What a batch still needs of an ingredient against what's on hand: enough, short (and by how much), or out. */
export function needFor(ledger: Ledger, quantity: number, unit: string): { kind: 'enough' | 'short' | 'out' | 'unknown'; short: number } {
  if (!ledger.tracked) return { kind: 'unknown', short: 0 };
  if (ledger.onHand <= NONE) return { kind: 'out', short: 0 };
  const need = convert(quantity, unit, ledger.unit);
  if (need == null || quantity <= 0) return { kind: 'unknown', short: 0 };
  return need <= ledger.onHand + NONE ? { kind: 'enough', short: 0 } : { kind: 'short', short: need - ledger.onHand };
}
