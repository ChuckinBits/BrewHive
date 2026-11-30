// The shopping list's own items: tracked ingredients that batches are short of, and ones that are low
// or out. Worked out from stock and batches every time, never stored; what's stored is the items you
// add and the ones you hide.

import type { Batch, Equipment, LibraryIngredient, ShoppingItem, StockEntry } from '../db/types.ts';
import type { PackLedger } from './packaging.ts';
import { convert } from './cost.ts';
import { parseNum } from './format.ts';
import { splitAmount } from './stages.ts';
import { fmtAmount, type Ledger, type StockStatus } from './stock.ts';

/** Batches that may still add ingredients: not bottled, archived or split. */
const STILL_ADDING: Batch['status'][] = ['planned', 'primary', 'secondary', 'aging'];

export interface ShoppingNeed {
  /** The ingredient's id, or for packaging (equipment: true) the bottle's or closure's. */
  ingredientId: string;
  /** Bottles and closures that are low or out, from Equipment. */
  equipment?: boolean;
  name: string;
  /** Short for batches, or low / out. Short for batches wins when both. */
  section: 'batches' | 'stock';
  status: StockStatus;
  unit: string;
  onHand: number;
  /** For batches: how much more is needed than is on hand, in `unit`. */
  short: number | null;
  /** For batches: what each one still needs, in `unit`. */
  needs: { batchId: string; batchName: string; quantity: number }[];
  /** The last purchase, to start the Bought sheet at. */
  lastBuy: StockEntry | null;
  /** Why it's on the list, and how much: hiding it lasts until this changes. */
  key: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * What the list adds by itself, split into what shows and what's hidden. A batch's line counts while
 * it isn't logged yet, unless it was bought for that batch (notFromStock); lines in units that don't
 * convert to the ingredient's stock are left out.
 */
export function shoppingNeeds(
  library: LibraryIngredient[],
  ledgers: Map<string, Ledger>,
  batches: Batch[],
  loggedLineIds: Set<string>,
  records: ShoppingItem[],
  /** More needs to show and hide the same way: bottles and closures, from packagingNeeds. */
  extra: ShoppingNeed[] = [],
): { shown: ShoppingNeed[]; hidden: ShoppingNeed[] } {
  const byId = new Map(library.map((i) => [i.id, i]));
  const byName = new Map(library.map((i) => [i.name.trim().toLowerCase(), i]));
  const wanted = new Map<string, ShoppingNeed['needs']>();
  for (const batch of batches) {
    if (batch.deletedAt || !STILL_ADDING.includes(batch.status)) continue;
    for (const line of batch.ingredients) {
      if (loggedLineIds.has(line.id) || line.notFromStock) continue;
      const item = line.ingredientId ? byId.get(line.ingredientId) : byName.get(line.name.trim().toLowerCase());
      const ledger = item && ledgers.get(item.id);
      if (!item || !ledger) continue;
      const { quantity, unit } = splitAmount(line);
      const amount = parseNum(quantity);
      const need = amount != null && amount > 0 ? convert(amount, unit, ledger.unit) : null;
      if (need == null) continue;
      const list = wanted.get(item.id) ?? [];
      const same = list.find((n) => n.batchId === batch.id);
      if (same) same.quantity += need;
      else list.push({ batchId: batch.id, batchName: batch.name, quantity: need });
      wanted.set(item.id, list);
    }
  }

  const out: ShoppingNeed[] = [];
  for (const [id, ledger] of ledgers) {
    const item = byId.get(id);
    if (!item || item.deletedAt) continue;
    const needs = wanted.get(id) ?? [];
    const total = needs.reduce((sum, n) => sum + n.quantity, 0);
    const short = round(total - ledger.onHand);
    const lastRow = ledger.rows.find((r) => r.kind === 'purchase');
    const lastBuy = lastRow && lastRow.kind === 'purchase' ? lastRow.entry : null;
    const base = { ingredientId: id, name: item.name, status: ledger.status, unit: ledger.unit, onHand: ledger.onHand, needs, lastBuy };
    if (needs.length > 0 && short > 0) out.push({ ...base, section: 'batches', short, key: `batches:${short}` });
    else if (ledger.status !== 'ok') out.push({ ...base, section: 'stock', short: null, key: `stock:${ledger.status}` });
  }
  out.push(...extra);
  out.sort((a, b) => (a.section !== b.section ? (a.section === 'batches' ? -1 : 1) : a.name.localeCompare(b.name)));

  const hiddenKeys = new Set(records.filter((r) => r.kind === 'hidden' && !r.deletedAt).map((r) => `${r.ingredientId}|${r.key}`));
  const isHidden = (n: ShoppingNeed) => hiddenKeys.has(`${n.ingredientId}|${n.key}`);
  return { shown: out.filter((n) => !isHidden(n)), hidden: out.filter(isHidden) };
}

/** Bottles and closures that are low or out. Ones with no history yet aren't: nothing to warn about. */
export function packagingNeeds(items: Equipment[], ledgers: Map<string, PackLedger>): ShoppingNeed[] {
  const out: ShoppingNeed[] = [];
  for (const item of items) {
    const ledger = ledgers.get(item.id);
    if (!ledger || (ledger.status !== 'low' && ledger.status !== 'out')) continue;
    out.push({ ingredientId: item.id, equipment: true, name: item.name, section: 'stock', status: ledger.status, unit: '', onHand: ledger.count, short: null, needs: [], lastBuy: null, key: `stock:${ledger.status}` });
  }
  return out;
}

/** The badge counts: needed for batches or out (red), and low (yellow). */
export function shoppingCounts(shown: ShoppingNeed[]): { urgent: number; low: number } {
  return {
    urgent: shown.filter((n) => n.section === 'batches' || n.status === 'out').length,
    low: shown.filter((n) => n.section === 'stock' && n.status === 'low').length,
  };
}

/** What one of your own items is: older ones without a type are an ingredient when linked to one. */
export function itemType(item: Pick<ShoppingItem, 'type' | 'ingredientId'>): 'ingredient' | 'gear' | 'other' {
  return item.type ?? (item.ingredientId ? 'ingredient' : 'other');
}

/**
 * Names for new vessels bought like one you have: numbered on from the highest of that name, so with
 * "Carboy 1" and "Carboy 2", two more are "Carboy 3" and "Carboy 4". A name without a number counts as 1,
 * and a name not used yet stays as it is for one.
 */
export function nextVesselNames(like: string, existing: string[], count: number): string[] {
  const base = like.replace(/\s+\d+$/, '').trim();
  const pattern = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(\\d+))?$`, 'i');
  let top = 0;
  for (const name of existing) {
    const m = pattern.exec(name.trim());
    if (m) top = Math.max(top, m[1] ? Number(m[1]) : 1);
  }
  // A name not used yet: one stays as it is, several are numbered from 1.
  if (top === 0 && count === 1) return [base];
  return Array.from({ length: count }, (_, i) => `${base} ${top + i + 1}`);
}

/**
 * The names your vessels of one type and size go by, without their numbers, to add more under: with
 * "Carboy 1", "Carboy 2" and "Big carboy", that's Big carboy and Carboy. Sizes within a hundredth
 * of a liter count as the same.
 */
export function vesselNamesLike(vessels: { name: string; kind: string; vesselType?: string; capacityL?: number | null; deletedAt?: string | null }[], vesselType: string, capacityL: number | null): string[] {
  const same = vessels.filter(
    (v) => v.kind === 'vessel' && !v.deletedAt && (v.vesselType ?? 'other') === vesselType && (capacityL == null ? v.capacityL == null : v.capacityL != null && Math.abs(v.capacityL - capacityL) < 0.01),
  );
  return [...new Set(same.map((v) => v.name.replace(/\s+\d+$/, '').trim()))].sort((a, b) => a.localeCompare(b));
}

/** One line for an item the list added: "3 lb short for Strawberry Sunrise", "Low, 1 packet left". */
export function needReason(n: ShoppingNeed): string {
  if (n.section === 'batches') {
    const names = n.needs.map((x) => x.batchName);
    const what = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.length} batches`;
    return `${fmtAmount(n.short ?? 0, n.unit)} short for ${what} · you have ${fmtAmount(n.onHand, n.unit)}`;
  }
  return n.status === 'out' ? 'Out' : `Low, ${fmtAmount(n.onHand, n.unit)} left`;
}

/** The list as plain text, for Copy: sections, then each item with its amount and why. */
export function shoppingText(shown: ShoppingNeed[], items: ShoppingItem[], title: string): string {
  const lines = [title];
  const section = (heading: string, rows: string[]) => {
    if (rows.length === 0) return;
    lines.push('', heading, ...rows.map((r) => `- ${r}`));
  };
  section(
    'Needed for batches',
    shown.filter((n) => n.section === 'batches').map((n) => `${n.name}, ${fmtAmount(n.short ?? 0, n.unit)} (for ${n.needs.map((x) => x.batchName).join(', ')})`),
  );
  section(
    'Low or out',
    shown.filter((n) => n.section === 'stock').map((n) => `${n.name} (${n.status === 'out' ? 'out' : `low, ${fmtAmount(n.onHand, n.unit)} left`})`),
  );
  section(
    'Added by you',
    items.filter((i) => i.kind === 'item' && !i.done && !i.deletedAt).map((i) => `${i.name}${i.quantity ? `, ${fmtAmount(i.quantity, i.unit)}` : ''}${i.note ? ` (${i.note})` : ''}`),
  );
  return lines.join('\n');
}
