// Cellar rules that don't depend on the screen.

import { POUR_TYPES, type Batch, type CellarEntry, type Pour } from '../db/types.ts';
import { plural } from './format.ts';

export type CellarFilter = 'in' | 'empty' | 'all';

export const CELLAR_FILTERS: { id: CellarFilter; label: string }[] = [
  { id: 'in', label: 'In cellar' },
  { id: 'empty', label: 'Empty' },
  { id: 'all', label: 'All' },
];

export function inCellarFilter(entry: CellarEntry, filter: CellarFilter): boolean {
  if (filter === 'in') return entry.count > 0;
  if (filter === 'empty') return entry.count === 0;
  return true;
}

/** Bottles left across every cellar entry from a batch. */
export function bottlesLeftFromBatch(batchId: string, entries: CellarEntry[]): number {
  return entries.filter((e) => e.batchId === batchId).reduce((sum, e) => sum + e.count, 0);
}

/**
 * After a pour: should we ask to archive the batch? Only for a batch still in
 * Bottled, once every entry from it is empty, and not after "Not now".
 */
export function shouldAskToArchive(batch: Batch | null | undefined, entries: CellarEntry[]): boolean {
  if (!batch || batch.status !== 'bottled' || batch.archivePromptDismissed) return false;
  if (!entries.some((e) => e.batchId === batch.id)) return false;
  return bottlesLeftFromBatch(batch.id, entries) === 0;
}

/** "Not now" holds only while the batch stays empty: once bottles come back, it may ask again. */
export function shouldResetArchivePrompt(batch: Batch | null | undefined, entries: CellarEntry[]): boolean {
  return !!batch?.archivePromptDismissed && bottlesLeftFromBatch(batch.id, entries) > 0;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Everyone gifted a bottle, the latest first. Capitals don't make a second person: the latest spelling is used. */
export function giftNames(pours: Pour[]): string[] {
  const names: string[] = [];
  const gifts = pours.filter((p) => p.type === 'gifted' && p.givenTo?.trim());
  for (const p of gifts.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))) {
    const name = p.givenTo!.trim();
    if (!names.some((n) => sameName(n, name))) names.push(name);
  }
  return names;
}

/** Names to offer under the field: the latest few, or those matching what's typed so far. */
export function suggestGiftNames(names: string[], typed: string, max = 6): string[] {
  const query = typed.trim().toLocaleLowerCase();
  // A whole name was typed or picked: keep showing the others, so it's easy to change.
  if (!query || names.some((n) => sameName(n, query))) return names.slice(0, max);
  return names.filter((n) => n.toLocaleLowerCase().includes(query)).slice(0, max);
}

/** "Gifted 1 bottle to Sam", or without a name, "Gifted 1 bottle". */
export function pourTitle(pour: Pick<Pour, 'type' | 'count' | 'givenTo'>): string {
  const title = `${POUR_TYPES.find((t) => t.id === pour.type)?.label} ${plural(pour.count, 'bottle')}`;
  return pour.type === 'gifted' && pour.givenTo ? `${title} to ${pour.givenTo}` : title;
}
