// A photo full screen: swipe or step through the others, see where it's from and how big it's
// kept, write a caption, or delete it.

import { useEffect, useRef, useState } from 'react';
import { photos as photoStore, recipes, useQuery } from '../db/store.ts';
import { PHOTO_QUALITIES, type Photo } from '../db/types.ts';
import { formatBytes } from '../lib/photos.ts';
import { Icon } from '../icons/Icon.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { useSyncState } from './SyncCard.tsx';
import { ConfirmSheet, toast } from './ui.tsx';

interface Props {
  photos: Photo[];
  start: number;
  onClose: () => void;
  /** Where a photo is from, such as its timeline entry ("Gravity reading 1.042 · Dec 1"). */
  describe?: (photo: Photo) => string | null;
  /** What deleting says happens, when it isn't simply gone (a recipe's cover, say). */
  deleteMessage?: (photo: Photo) => string;
  /** Instead of deleting: what happens (such as keeping it as a recipe's cover). Return true if handled. */
  onDelete?: (photo: Photo) => Promise<boolean>;
}

export function PhotoViewer({ photos, start, onClose, describe, deleteMessage, onDelete }: Props) {
  const [index, setIndex] = useState(Math.min(start, photos.length - 1));
  const [deleting, setDeleting] = useState(false);
  const syncState = useSyncState();
  const syncs = !!syncState && !syncState.removed;
  const photo = photos[Math.min(index, photos.length - 1)];
  const [caption, setCaption] = useState(photo?.caption ?? '');
  const ref = useRef<HTMLDivElement>(null);
  const swipe = useRef<number | null>(null);
  // A recipe's cover isn't deleted from a batch: it leaves the batch and stays the cover.
  const allRecipes = useQuery(() => recipes.list()) ?? [];

  useEffect(() => setCaption(photo?.caption ?? ''), [photo?.id, photo?.caption]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    document.body.classList.add('sheet-open');
    return () => {
      document.body.classList.remove('sheet-open');
      previous?.focus?.();
    };
  }, []);
  useEffect(() => {
    if (photos.length === 0) onClose();
  }, [photos.length, onClose]);
  if (!photo) return null;

  const go = (step: number) => setIndex((i) => Math.max(0, Math.min(photos.length - 1, i + step)));
  const saveCaption = async () => {
    if (caption.trim() === photo.caption) return;
    await photoStore.save({ ...photo, caption: caption.trim() });
  };
  const from = describe?.(photo);
  const quality = PHOTO_QUALITIES.find((q) => q.id === photo.quality)?.label ?? 'Standard';

  return (
    <div
      className="photo-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="Photo"
      tabIndex={-1}
      ref={ref}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === 'Escape') onClose();
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
    >
      <header className="photo-viewer-head">
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        <span aria-live="polite">
          {index + 1} of {photos.length}
        </span>
        <button type="button" className="icon-btn" aria-label="Delete photo" onClick={() => setDeleting(true)}>
          <Icon name="trash" />
        </button>
      </header>
      <div
        className="photo-viewer-stage"
        onPointerDown={(e) => (swipe.current = e.clientX)}
        onPointerUp={(e) => {
          if (swipe.current == null) return;
          const dx = e.clientX - swipe.current;
          swipe.current = null;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
      >
        <PhotoImg key={photo.id} photo={photo} full alt={photo.caption || from || 'Photo'} className="photo-viewer-img" />
        {index > 0 && (
          <button type="button" className="photo-step photo-step-prev" aria-label="Previous photo" onClick={() => go(-1)}>
            <Icon name="back" />
          </button>
        )}
        {index < photos.length - 1 && (
          <button type="button" className="photo-step photo-step-next" aria-label="Next photo" onClick={() => go(1)}>
            <Icon name="chevron" />
          </button>
        )}
      </div>
      <footer className="photo-viewer-foot">
        {from && <p className="photo-viewer-from">{from}</p>}
        <input name="caption"
          className="photo-caption"
          value={caption}
          placeholder="Add a caption"
          aria-label="Caption"
          onChange={(e) => setCaption(e.target.value)}
          onBlur={saveCaption}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        />
        <p className="photo-viewer-meta">
          {quality} · {formatBytes(photo.bytes)}
          {photo.width ? ` · ${photo.width} × ${photo.height}` : ''}
        </p>
      </footer>
      {deleting && (
        <ConfirmSheet
          title="Delete this photo?"
          message={
            deleteMessage?.(photo) ??
            ((cover) =>
              cover && (photo.batchId || photo.eventId || photo.cellarId)
                ? `It's taken off here, and stays the cover of ${cover.name}.`
                : `It is removed from ${syncs ? 'all your synced devices' : 'this device'}. ${syncs ? 'Earlier days, under Sync and backup, can bring it back for 30 days.' : 'A backup you saved before still has it.'}`)(allRecipes.find((r) => r.coverPhotoId === photo.id))
          }
          confirmLabel="Delete"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            setDeleting(false);
            if (!(await onDelete?.(photo))) await photoStore.remove(photo.id);
            toast('Photo deleted');
            if (index >= photos.length - 1) setIndex(Math.max(0, index - 1));
          }}
        />
      )}
    </div>
  );
}
