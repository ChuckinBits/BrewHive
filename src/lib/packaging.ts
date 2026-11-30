// Bottles and closures you have: how many, and their average price, worked out from their history
// (bought, added free, removed, counted, bottled, and bottles kept from a pour), never stored.

import type { CellarEntry, Equipment, PackagingEntry } from '../db/types.ts';

export type PackStatus = 'none' | 'ok' | 'low' | 'out';

export interface PackRow {
  entry: PackagingEntry;
  /** How many there were after it. */
  after: number;
  /** The average price each after it, once there's a price. */
  average: number | null;
}

export interface PackLedger {
  count: number;
  /** Average price each, from purchases. Free and saved ones join at it; nothing else changes it. */
  average: number | null;
  /** The price each of the last purchase with a price. */
  lastPrice: number | null;
  /** None: no history yet, so nothing to warn about. */
  status: PackStatus;
  /** Newest first. */
  rows: PackRow[];
}

/**
 * An item's history in order. Entries for a deleted cellar entry or pour don't count, so deleting a
 * bottling puts its bottles back.
 */
export function packLedger(item: Equipment, entries: PackagingEntry[], liveCellar: Set<string>, livePours: Set<string>): PackLedger {
  const mine = entries
    .filter((e) => e.equipmentId === item.id && !e.deletedAt)
    .filter((e) => (!e.cellarEntryId || liveCellar.has(e.cellarEntryId)) && (!e.pourId || livePours.has(e.pourId)))
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
  let count = 0;
  let average: number | null = null;
  let lastPrice: number | null = null;
  const rows: PackRow[] = [];
  for (const e of mine) {
    if (e.kind === 'bought') {
      if (e.price != null && e.quantity > 0) {
        // What's on hand at the average, plus what was paid.
        average = ((average ?? 0) * (average == null ? 0 : count) + e.price) / ((average == null ? 0 : count) + e.quantity);
        lastPrice = e.price / e.quantity;
      }
      count += e.quantity;
    } else if (e.kind === 'added' || e.kind === 'returned') count += e.quantity;
    else if (e.kind === 'counted') count = e.quantity;
    else count = Math.max(0, count - e.quantity);
    rows.push({ entry: e, after: count, average });
  }
  const status: PackStatus = mine.length === 0 ? 'none' : count <= 0 ? 'out' : item.lowAt != null && count <= item.lowAt ? 'low' : 'ok';
  return { count, average, lastPrice, status, rows: rows.reverse() };
}

/** All packaging's ledgers, by equipment id. */
export function packLedgers(items: Equipment[], entries: PackagingEntry[], cellar: Pick<CellarEntry, 'id' | 'deletedAt'>[], pours: { id: string; deletedAt?: string | null }[]): Map<string, PackLedger> {
  const liveCellar = new Set(cellar.filter((c) => !c.deletedAt).map((c) => c.id));
  const livePours = new Set(pours.filter((p) => !p.deletedAt).map((p) => p.id));
  return new Map(items.filter((i) => i.kind === 'packaging' && !i.deletedAt).map((i) => [i.id, packLedger(i, entries, liveCellar, livePours)]));
}

/** "750 ml", "12 oz", "1.5 L": a bottle's size as it's usually named. */
export function fmtBottleSize(ml: number | null | undefined): string {
  if (!ml) return '';
  const oz = ml / 29.5735;
  if (Math.abs(oz - Math.round(oz)) < 0.05 && ![375, 500, 750, 1000, 1500].includes(Math.round(ml))) return `${Math.round(oz)} oz`;
  return ml >= 1000 ? `${Math.round(ml / 100) / 10} L` : `${Math.round(ml)} ml`;
}

/** What one bottle of this size and closures adds to a cost: the averages, and which have none. */
export function packagingEach(ledgers: Map<string, PackLedger>, ids: string[]): { each: number; unpriced: number } {
  let each = 0;
  let unpriced = 0;
  for (const id of ids) {
    const avg = ledgers.get(id)?.average;
    if (avg == null) unpriced++;
    else each += avg;
  }
  return { each: Math.round(each * 10000) / 10000, unpriced };
}

/** The common bottles and supplies, for "Add common bottles and supplies". */
export const COMMON_PACKAGING: Pick<Equipment, 'name' | 'packaging' | 'bottleSizeMl' | 'needsClosure' | 'closureKind'>[] = [
  { name: '750 ml wine bottles', packaging: 'bottle', bottleSizeMl: 750, needsClosure: true },
  { name: '375 ml wine bottles', packaging: 'bottle', bottleSizeMl: 375, needsClosure: true },
  { name: '12 oz flip-tops', packaging: 'bottle', bottleSizeMl: 355, needsClosure: false },
  { name: '16 oz flip-tops', packaging: 'bottle', bottleSizeMl: 473, needsClosure: false },
  { name: '#8 corks', packaging: 'closure', closureKind: 'cork' },
  { name: '#9 corks', packaging: 'closure', closureKind: 'cork' },
  { name: 'Crown caps', packaging: 'closure', closureKind: 'cap' },
  { name: 'Shrink capsules', packaging: 'closure', closureKind: 'capsule' },
];
