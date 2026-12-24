// A device that's only in memory: for looking at a synced brew log before anything is saved here, and
// for the preview's pretend computer.

import type { SyncDeviceStore, Synced } from './syncEngine.ts';
import type { SyncRecord } from './syncMerge.ts';
import type { SyncKey } from './syncScope.ts';

export function memoryDevice(): SyncDeviceStore & { records: Map<SyncKey, SyncRecord> } {
  const records = new Map<SyncKey, SyncRecord>();
  const synced = new Map<SyncKey, Synced>();
  let cursor = 0;
  return {
    records,
    read: async () => ({ records: new Map(records), synced: new Map(synced), cursor, staysHere: () => false }),
    async save(write) {
      for (const { key, now } of write.records) records.set(key, now);
      for (const s of write.synced) synced.set(s.key, s.synced);
      cursor = write.cursor ?? cursor;
      return true;
    },
  };
}
