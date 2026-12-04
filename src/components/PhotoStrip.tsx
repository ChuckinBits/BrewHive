// A row of photos, newest first, that scrolls sideways, with an Add tile at the end. Tapping one
// opens it full screen.

import { useState, type ReactNode } from 'react';
import type { Photo } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { plural } from '../lib/format.ts';
import { AddPhotoButton, type PhotoTarget } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { PhotoViewer } from './PhotoViewer.tsx';

interface Props {
  photos: Photo[];
  target: PhotoTarget;
  label: string;
  describe?: (photo: Photo) => string | null;
  /** Under the strip, such as "8 photos, from the batch and its timeline". */
  note?: ReactNode;
}

export const photosNewestFirst = (list: Photo[]) => [...list].sort((a, b) => (b.takenAt || b.createdAt).localeCompare(a.takenAt || a.createdAt));

export function PhotoStrip({ photos, target, label, describe, note }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className="photo-strip-wrap" aria-label={label}>
      <div className="photo-strip">
        {photos.map((p, n) => (
          <button key={p.id} type="button" className="photo-tile" aria-label={`Open photo ${n + 1} of ${photos.length}${p.caption ? `: ${p.caption}` : ''}`} onClick={() => setOpen(n)}>
            <PhotoImg photo={p} alt="" />
          </button>
        ))}
        <AddPhotoButton target={target} className="photo-tile photo-add" label="Add photos">
          <Icon name="camera" size={22} />
          <span>Add</span>
        </AddPhotoButton>
      </div>
      {note !== undefined ? note : photos.length > 0 && <p className="field-hint">{plural(photos.length, 'photo')}</p>}
      {open !== null && <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} describe={describe} />}
    </section>
  );
}
