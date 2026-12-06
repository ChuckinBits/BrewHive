// Your bottles and closures with how many of each you have, for screens to read. Recomputed whenever
// the database changes.

import { cellar, equipment, packaging, pours, useFeature, useQuery } from '../db/store.ts';
import type { Equipment, PackagingEntry } from '../db/types.ts';
import { packLedgers, type PackLedger } from './packaging.ts';

export interface PackagingView {
  items: Equipment[];
  entries: PackagingEntry[];
  ledgers: Map<string, PackLedger>;
  /** Equipment and supplies switched off: none shown, and none to start tracking. */
  off?: boolean;
}

/**
 * With Equipment and supplies switched off (Simple, or Customize), bottling and the cellar see no
 * supplies: nothing to pick or take. `always` for the Equipment screen itself.
 */
export function usePackaging(always = false): PackagingView | undefined {
  const on = useFeature('equipment');
  const view = useAllPackaging();
  if (!view || on || always) return view;
  return { items: [], entries: [], ledgers: new Map(), off: true };
}

function useAllPackaging(): PackagingView | undefined {
  return useQuery(async () => {
    const [all, entries, bottles, poured] = await Promise.all([equipment.list(), packaging.list(), cellar.list(), pours.list()]);
    // Bottles first, then corks, caps and capsules, each by name.
    const items = all
      .filter((e) => e.kind === 'packaging')
      .sort((a, b) => (a.packaging === b.packaging ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.packaging === 'bottle' ? -1 : 1));
    return { items, entries, ledgers: packLedgers(items, entries, bottles, poured) };
  }, []);
}
