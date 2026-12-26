import { OFFERED_TYPES, type Batch, type BeverageType } from '../db/types.ts';

/**
 * The kind most batches are, for someone who hasn't said: sample batches and the parts of a split
 * don't count, and between equals it's the one started last. Mead with nothing to go by.
 */
export function mostlyBrews(batches: Pick<Batch, 'id' | 'beverageType' | 'startDate' | 'parentId'>[], samples: string[] = []): BeverageType {
  const counts = new Map<BeverageType, { count: number; last: string }>();
  for (const b of batches) {
    if (b.parentId || samples.includes(b.id) || !OFFERED_TYPES.some((t) => t.id === b.beverageType)) continue;
    const seen = counts.get(b.beverageType) ?? { count: 0, last: '' };
    counts.set(b.beverageType, { count: seen.count + 1, last: b.startDate > seen.last ? b.startDate : seen.last });
  }
  const [top] = [...counts].sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last));
  return top?.[0] ?? 'mead';
}
