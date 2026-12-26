// Which of the sample data has been deleted, for Restore sample data.

/** The sample things that can be deleted by themselves and brought back. What's logged on one stays with it. */
export const RESTORABLE = ['batches', 'recipes', 'cellar', 'equipment'] as const;
export type RestorableStore = (typeof RESTORABLE)[number];

interface SampleRecord {
  id: string;
  deletedAt?: string | null;
  parentId?: string | null;
  splitAt?: string | null;
}

/**
 * The sample records that were deleted, of one store's records. `ids` are what loading the sample
 * data added to it. The parts of a split that was undone aren't among them: their batch has it all back.
 */
export function deletedSamples<T extends SampleRecord>(records: T[], ids: string[] = []): T[] {
  const samples = new Set(ids);
  const byId = new Map(records.map((r) => [r.id, r]));
  return records.filter((r) => {
    if (!r.deletedAt || !samples.has(r.id)) return false;
    const parent = r.parentId ? byId.get(r.parentId) : undefined;
    return !parent || !!parent.splitAt;
  });
}
