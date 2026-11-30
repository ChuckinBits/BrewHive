// Your bottles and closures with how many of each you have, for screens to read. Recomputed whenever
// the database changes.

import { cellar, equipment, packaging, pours, useQuery } from '../db/store.ts';
import type { Equipment, PackagingEntry } from '../db/types.ts';
import { packLedgers, type PackLedger } from './packaging.ts';

export interface PackagingView {
  items: Equipment[];
  entries: PackagingEntry[];
  ledgers: Map<string, PackLedger>;
}

export function usePackaging(): PackagingView | undefined {
  return useQuery(async () => {
    const [all, entries, bottles, poured] = await Promise.all([equipment.list(), packaging.list(), cellar.list(), pours.list()]);
    // Bottles first, then corks, caps and capsules, each by name.
    const items = all
      .filter((e) => e.kind === 'packaging')
      .sort((a, b) => (a.packaging === b.packaging ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.packaging === 'bottle' ? -1 : 1));
    return { items, entries, ledgers: packLedgers(items, entries, bottles, poured) };
  }, []);
}
