// Backup and restore. A backup is one human-readable JSON file holding everything in the
// database, so nobody is ever locked in to BrewHive. With photos, it's a zip: that same JSON file
// (brewhive-backup.json) and the photos as JPEGs in a photos folder, which any zip tool opens.

import { getAll, putMany, type StoreName } from './idb.ts';
import type { Photo } from './types.ts';
import { isZip, makeZip, readZip, type ZipEntry, type ZipInput } from '../lib/zip.ts';
import { upgradeSettings } from '../lib/units.ts';
import { today } from '../lib/format.ts';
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
 */
export async function backupFile(withPhotos: boolean): Promise<{ blob: Blob; name: string }> {
  const backup = await createBackup();
  // Named for today where you are (exportedAt is UTC, a day ahead on an American evening).
  const name = `brewhive-backup-${today()}`;
  const all = await getAll<Photo>('photos');
  if (!withPhotos || all.length === 0) {
    return { blob: new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), name: `${name}.json` };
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
  return { blob: await makeZip(files), name: `${name}.zip` };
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

/** Restores a backup file, JSON or zip. */
export async function restoreFile(file: Blob): Promise<RestoreResult> {
  if (await isZip(file)) {
    const entries = await readZip(file);
    const json = entries.find((e) => e.name === BACKUP_JSON) ?? entries.find((e) => e.name.endsWith('.json') && !e.name.includes('/'));
    if (!json) throw new Error('That zip has no BrewHive backup in it.');
    let parsed: unknown;
    try {
      parsed = JSON.parse(await (await json.read()).text());
    } catch {
      throw new Error('That file is not a BrewHive backup.');
    }
    return restoreBackup(parsed, new Map(entries.map((e) => [e.name, e])));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('That file is not a BrewHive backup.');
  }
  return restoreBackup(parsed);
}

interface Stamped {
  id: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RestoreResult {
  /** Records saved. */
  written: number;
  /** Records left out because they couldn't be read (see validate.ts). */
  skipped: number;
}

/**
 * Merges a backup into the database. Records are matched by id; when both
 * sides have the same record, the one edited most recently wins. Nothing that
 * is only on this device is removed. Each record is checked first, and one
 * that can't be used is skipped.
 */
export async function restoreBackup(input: unknown, files = new Map<string, ZipEntry>()): Promise<RestoreResult> {
  if (typeof input !== 'object' || input === null) throw new Error('That file is not a BrewHive backup.');
  const file = input as Partial<BackupFile>;
  if (file.app !== 'brewhive' || typeof file.data !== 'object' || file.data === null) {
    throw new Error('That file is not a BrewHive backup.');
  }
  if (file.formatVersion !== 1) {
    throw new Error('That backup was made by a newer version of BrewHive. Update the app, then try again.');
  }

  let written = 0;
  let skipped = 0;
  for (const store of DATA_STORES) {
    const incoming = file.data[store];
    if (!Array.isArray(incoming)) continue;
    const records = incoming.map((value) => cleanRecord(store, value));
    const usable = records.filter((record): record is Record<string, unknown> & Stamped => record !== null);
    skipped += records.length - usable.length;
    const existing = new Map((await getAll<Stamped>(store)).map((r) => [r.id, r]));
    const winners = usable.filter((record) => backupWins(record, existing.get(record.id)));
    await putMany(store, winners);
    written += winners.length;
  }

  // Photos: the newer copy wins, as for everything else; only a winner's JPEG is read from the zip.
  const incomingPhotos = file.data.photos;
  if (Array.isArray(incomingPhotos)) {
    const existing = new Map((await getAll<Stamped>('photos')).map((r) => [r.id, r]));
    for (const value of incomingPhotos) {
      const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
      if (!raw || typeof raw.id !== 'string' || !backupWins(raw as unknown as Stamped, existing.get(raw.id))) continue;
      const entry = typeof raw.file === 'string' ? files.get(raw.file) : undefined;
      let blob: Blob | null = null;
      if (entry && !raw.deletedAt) {
        try {
          blob = new Blob([await entry.read()], { type: 'image/jpeg' });
        } catch {
          blob = null;
        }
      }
      const record = cleanRecord('photos', { ...raw, blob });
      if (!record) {
        skipped++;
        continue;
      }
      await photos.restore(record as unknown as Photo, blob);
      written++;
    }
  }

  const settings = file.data.settings;
  if (Array.isArray(settings)) {
    const app = settings.find((s) => typeof s === 'object' && s !== null && (s as Stamped).id === 'app');
    if (app) {
      // Backups from v0.2.0 and earlier have volumeUnit; it becomes units. Fields that don't make
      // sense keep this device's value.
      const next = cleanSettings(upgradeSettings(app as object), await loadSettings());
      await putMany('settings', [next]);
      rememberTheme(next.theme);
    }
  }
  // A backup from before the OG had a timeline entry gets them.
  await ensureOgEntries();
  return { written, skipped };
}
