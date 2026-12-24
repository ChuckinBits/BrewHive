// Backup and restore. A backup is one human-readable JSON file holding everything in the
// database, so nobody is ever locked in to BrewHive. With photos, it's a zip: that same JSON file
// (brewhive-backup.json) and the photos as JPEGs in a photos folder, which any zip tool opens.
// Restoring takes two steps: openBackup reads a file and says what would change, and
// restoreBackup saves it.

import { getAll, getIds, putMany, writeTogether, type StoreName } from './idb.ts';
import type { Photo, Settings } from './types.ts';
import { isZip, makeZip, readZip, type ZipEntry, type ZipInput } from '../lib/zip.ts';
import { upgradeSettings } from '../lib/units.ts';
import { today } from '../lib/format.ts';
import { canonical, countOf, planRestore, restoreAction, type BackupRecord, type RestorePlan, type StoreCopies } from '../lib/restorePlan.ts';
import { ensureOgEntries, loadSettings, photos, rememberTheme } from './store.ts';
import { backupWins, cleanRecord, cleanSettings } from './validate.ts';

const DATA_STORES: StoreName[] = ['recipes', 'batches', 'events', 'cellar', 'pours', 'ingredients', 'equipment', 'stock', 'shopping', 'packaging', 'reminders'];

export interface BackupFile {
  app: 'brewhive';
  formatVersion: 1;
  exportedAt: string;
  data: Record<string, unknown[]>;
}

/** The JSON file inside a backup zip. */
export const BACKUP_JSON = 'brewhive-backup.json';
/** Where a photo goes in a backup zip. */
const photoFile = (id: string) => `photos/${id}.jpg`;
/** Past this, Backup says the file is large and may be slow to restore on a phone. */
export const LARGE_BACKUP_BYTES = 50 * 1024 * 1024;

export async function createBackup(): Promise<BackupFile> {
  const data: Record<string, unknown[]> = {};
  for (const store of [...DATA_STORES, 'settings' as StoreName]) {
    data[store] = await getAll(store);
  }
  return { app: 'brewhive', formatVersion: 1, exportedAt: new Date().toISOString(), data };
}

/** Photos' records for the backup's JSON: everything but the bytes, which go in the zip beside it. */
const photoRecords = (all: Photo[]) => all.map((p) => ({ ...p, ...(isKept(p) ? { file: photoFile(p.id) } : {}) }));
const isKept = (p: Photo) => !p.deletedAt && p.bytes > 0;

export interface BackupSize {
  /** Photos kept on this device (not deleted). */
  photos: number;
  /** Their JPEGs, in bytes. */
  photoBytes: number;
  /** The rest, as JSON, in bytes. */
  dataBytes: number;
  /** Photo bytes by quality, to see what's using the space. */
  byQuality: Record<string, number>;
}

/** How big a backup would be, with and without photos. */
export async function backupSize(): Promise<BackupSize> {
  const kept = (await getAll<Photo>('photos')).filter(isKept);
  const dataBytes = new Blob([JSON.stringify(await createBackup(), null, 2)]).size;
  const byQuality: Record<string, number> = {};
  for (const p of kept) byQuality[p.quality] = (byQuality[p.quality] ?? 0) + p.bytes;
  return { photos: kept.length, photoBytes: kept.reduce((n, p) => n + p.bytes, 0), dataBytes, byQuality };
}

/**
 * The backup file: JSON with no photos, or a zip with them. Without photos, photo records are
 * left out too, so it restores as if there were none (a recipe's cover just doesn't show).
 * `missing` are photos still to come from another device: they aren't in it.
 */
export async function backupFile(withPhotos: boolean): Promise<{ blob: Blob; name: string; missing: number }> {
  const backup = await createBackup();
  // Named for today where you are (exportedAt is UTC, a day ahead on an American evening).
  const name = `brewhive-backup-${today()}`;
  const records = await getAll<Photo>('photos');
  const here = new Set(await getIds('photoFiles'));
  const all = records.filter((p) => !isKept(p) || here.has(p.id));
  const missing = withPhotos ? records.length - all.length : 0;
  if (!withPhotos || all.length === 0) {
    return { blob: new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), name: `${name}.json`, missing };
  }
  backup.data.photos = photoRecords(all);
  const files: ZipInput[] = [{ name: BACKUP_JSON, data: JSON.stringify(backup, null, 2) }];
  // Each photo is read when the zip gets to it, so they aren't all in memory at once.
  for (const p of all.filter(isKept)) {
    files.push({
      name: photoFile(p.id),
      data: async () => {
        const f = await photos.rawFile(p.id);
        if (!f) throw new Error(`A photo couldn't be read for the backup. Try again, or save a backup without photos.`);
        return new Uint8Array(f.full);
      },
    });
  }
  return { blob: await makeZip(files), name: `${name}.zip`, missing };
}

export function downloadFile({ blob, name }: { blob: Blob; name: string }): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The most one photo in a backup can unpack to. BrewHive's own are 16 megapixels at most, far below it. */
export const MAX_PHOTO_BYTES = 50 * 1024 * 1024;
/** The most the records can take, unpacked. The sample data is about 0.14 MB. */
export const MAX_RECORDS_BYTES = 200 * 1024 * 1024;
/**
 * The most a backup's photos can unpack to together. JPEGs hardly shrink in a zip, so real ones come
 * to about the file's own size, whether BrewHive made the zip or someone zipped it again.
 */
export const maxPhotosBytes = (fileBytes: number) => fileBytes * 2 + MAX_PHOTO_BYTES;

/** A backup that would unpack to far more than one should. */
export class BackupTooBigError extends Error {
  constructor() {
    super('That backup unpacks to far more than a BrewHive backup should.');
  }
}

const NOT_A_BACKUP = 'That file is not a BrewHive backup.';

interface IncomingPhoto {
  raw: Record<string, unknown>;
  /** The record as checked, before its JPEG is read. */
  record: BackupRecord;
  entry: ZipEntry | undefined;
}

/** A backup that's been read and checked. Nothing is saved until restoreBackup. */
export interface OpenedBackup {
  /** When it was saved, if it says. */
  exportedAt: string | null;
  plan: RestorePlan;
  /** Records that can't be read (see validate.ts), and won't be restored. */
  skipped: number;
  /** Whether it has settings that differ from this device's. */
  newSettings: boolean;
  records: Map<StoreName, BackupRecord[]>;
  photos: IncomingPhoto[];
  settings: object | null;
}

/** Reads a backup file, JSON or zip, and works out what restoring it would do. Saves nothing. */
export async function openBackup(file: Blob): Promise<OpenedBackup> {
  const files = new Map<string, ZipEntry>();
  let source = file;
  if (await isZip(file)) {
    const entries = await readZip(file);
    const json = entries.find((e) => e.name === BACKUP_JSON) ?? entries.find((e) => e.name.endsWith('.json') && !e.name.includes('/'));
    if (!json) throw new Error('That zip has no BrewHive backup in it.');
    if (json.size > MAX_RECORDS_BYTES) throw new BackupTooBigError();
    for (const e of entries) files.set(e.name, e);
    try {
      source = await json.read();
    } catch {
      throw new Error('That backup is damaged, so it can\'t be restored.');
    }
  }
  if (source.size > MAX_RECORDS_BYTES) throw new BackupTooBigError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(await source.text());
  } catch {
    throw new Error(NOT_A_BACKUP);
  }
  return checkBackup(parsed, files, maxPhotosBytes(file.size));
}

async function checkBackup(input: unknown, files: Map<string, ZipEntry>, photosLimit: number): Promise<OpenedBackup> {
  if (typeof input !== 'object' || input === null) throw new Error(NOT_A_BACKUP);
  const file = input as Partial<BackupFile>;
  if (file.app !== 'brewhive' || typeof file.data !== 'object' || file.data === null) throw new Error(NOT_A_BACKUP);
  if (file.formatVersion !== 1) {
    throw new Error('That backup was made by a newer version of BrewHive. Update the app, then try again.');
  }

  let skipped = 0;
  const records = new Map<StoreName, BackupRecord[]>();
  const copies: Partial<Record<StoreName, StoreCopies>> = {};
  for (const store of DATA_STORES) {
    const list = file.data[store];
    const cleaned = (Array.isArray(list) ? list : []).map((value) => cleanRecord(store, value));
    const usable = cleaned.filter((record) => record !== null) as BackupRecord[];
    skipped += cleaned.length - usable.length;
    records.set(store, usable);
    copies[store] = { incoming: usable, mine: await getAll<BackupRecord>(store) };
  }

  // Photos: their records are checked now, and each JPEG is only read when it's restored.
  const incomingPhotos: IncomingPhoto[] = [];
  const photoRecords: BackupRecord[] = [];
  let photoBytes = 0;
  const list = file.data.photos;
  for (const value of Array.isArray(list) ? list : []) {
    const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
    const entry = raw && !raw.deletedAt && typeof raw.file === 'string' ? files.get(raw.file) : undefined;
    const record = raw && cleanRecord('photos', { ...raw, blob: entry ? new Blob([]) : null });
    if (!raw || !record) {
      skipped++;
      continue;
    }
    // Counted by record, not by file in the zip: many records could point at the same one.
    photoBytes += entry?.size ?? 0;
    if ((entry?.size ?? 0) > MAX_PHOTO_BYTES || photoBytes > photosLimit) throw new BackupTooBigError();
    incomingPhotos.push({ raw, record: record as BackupRecord, entry });
    photoRecords.push(record as BackupRecord);
  }
  copies.photos = { incoming: photoRecords, mine: await getAll<BackupRecord>('photos') };

  const app = Array.isArray(file.data.settings) ? file.data.settings.find((s) => typeof s === 'object' && s !== null && (s as { id?: unknown }).id === 'app') : undefined;
  const settings = (app as object | undefined) ?? null;
  const current = await loadSettings();
  return {
    exportedAt: typeof file.exportedAt === 'string' && !Number.isNaN(Date.parse(file.exportedAt)) ? file.exportedAt : null,
    plan: planRestore(copies),
    skipped,
    newSettings: settings !== null && canonical(settingsFrom(settings, current)) !== canonical(current),
    records,
    photos: incomingPhotos,
    settings,
  };
}

// Backups from v0.2.0 and earlier have volumeUnit; it becomes units. Fields that don't make sense
// keep this device's value.
const settingsFrom = (incoming: object, current: Settings) => cleanSettings(upgradeSettings(incoming), current);

export interface RestoreResult {
  /** Things added, replaced or deleted. */
  changed: number;
  /** Records left out because they couldn't be read (see validate.ts). */
  skipped: number;
}

/**
 * Merges an opened backup into the database. Records are matched by id; when both sides have the
 * same record, the one edited most recently wins. Nothing that is only on this device is removed.
 * Everything but the photos is saved together, or not at all.
 */
export async function restoreBackup(backup: OpenedBackup, withSettings: boolean): Promise<RestoreResult> {
  const { plan } = backup;
  let changed = countOf(plan.added) + countOf(plan.replaced) + countOf(plan.deleted);
  let { skipped } = backup;
  const writes: { store: StoreName; put: BackupRecord[] }[] = [];
  for (const [store, incoming] of backup.records) {
    // Compared again: something may have been edited in another tab since the backup was opened.
    const existing = new Map((await getAll<BackupRecord>(store)).map((r) => [r.id, r]));
    writes.push({ store, put: incoming.filter((record) => backupWins(record, existing.get(record.id))) });
  }
  await writeTogether(writes);

  // Photos one at a time, so they aren't all in memory at once.
  const existing = new Map((await getAll<BackupRecord>('photos')).map((r) => [r.id, r]));
  for (const { raw, record: checked, entry } of backup.photos) {
    const mine = existing.get(checked.id);
    if (!backupWins(checked, mine)) continue;
    let blob: Blob | null = null;
    if (entry) {
      try {
        blob = new Blob([await entry.read()], { type: 'image/jpeg' });
      } catch {
        blob = null;
      }
    }
    const record = cleanRecord('photos', { ...raw, blob });
    if (!record) {
      skipped++;
      if (['add', 'replace'].includes(restoreAction('photos', checked, mine))) changed--;
      continue;
    }
    await photos.restore(record as unknown as Photo, blob);
  }

  if (withSettings && backup.settings) {
    const next = settingsFrom(backup.settings, await loadSettings());
    await putMany('settings', [next]);
    rememberTheme(next.theme);
  }
  // A backup from before the OG had a timeline entry gets them.
  await ensureOgEntries();
  return { changed, skipped };
}
