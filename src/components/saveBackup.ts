// Saves a backup file to the downloads, from More or before something that changes a lot.

import { backupFile, downloadFile } from '../db/backup.ts';
import { isDemo } from '../lib/demo.ts';
import { plural } from '../lib/format.ts';
import { toast } from './ui.tsx';

export async function saveBackup(photos: boolean): Promise<void> {
  // Hosted previews cannot save files to the device.
  if (isDemo()) return toast('Backup files are switched off in this preview');
  try {
    const file = await backupFile(photos);
    downloadFile(file);
    toast(file.missing ? `Backup saved, without ${plural(file.missing, 'photo')} that ${file.missing === 1 ? 'hasn’t' : 'haven’t'} come to this device yet` : 'Backup saved to your downloads');
  } catch (error) {
    console.error(error);
    toast('The backup could not be saved');
  }
}
