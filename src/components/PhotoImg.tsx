// A saved photo on screen. A photo's bytes are kept apart from its record (see PhotoFile): this
// reads them when it's shown and shows them through a short-lived URL, let go of when it isn't.

import { useEffect, useState } from 'react';
import { subscribe } from '../db/idb.ts';
import { photos } from '../db/store.ts';
import type { Photo } from '../db/types.ts';
import { framePlacement } from '../lib/photoLinks.ts';

/** A URL for a blob, while the component using it is shown. */
export function useBlobUrl(blob: Blob | null | undefined): string | undefined {
  const [made, setMade] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!blob) return setMade(undefined);
    const url = URL.createObjectURL(blob);
    setMade({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  // Only the URL of this blob: the last one is let go of as soon as the blob changes.
  return made && made.blob === blob ? made.url : undefined;
}

/** A URL for a saved photo, while it's shown: the small copy (or the photo, if it has none yet), or the photo itself. */
export function usePhotoUrl(photo: Photo | null | undefined, full = false): string | undefined {
  // The bytes, with the photo they're of: when the photo changes or goes, the old bytes aren't
  // shown for it while the new ones are read (a removed cover drew with no photo to place it by).
  const [loaded, setLoaded] = useState<{ id: string; blob: Blob } | null>(null);
  const id = photo && !photo.deletedAt && photo.bytes > 0 ? photo.id : null;
  useEffect(() => {
    let live = true;
    if (!id) {
      setLoaded(null);
      return;
    }
    let stop = () => {};
    const read = () =>
      photos.file(id).then(
        (f) => {
          if (!live) return;
          setLoaded(f ? { id, blob: full ? f.full : (f.thumb ?? f.full) } : null);
          stop();
          // Still to come from another device: looks again after each change.
          stop = f ? () => {} : subscribe(() => void read());
        },
        () => live && setLoaded(null),
      );
    void read();
    return () => {
      live = false;
      stop();
    };
    // A photo's bytes change only when its size does (a restore): read again then.
  }, [id, full, photo?.bytes, photo?.updatedAt]);
  return useBlobUrl(loaded && loaded.id === id ? loaded.blob : null);
}

interface Props {
  photo: Photo;
  /** The small copy (the default, for strips and lists) or the photo itself. */
  full?: boolean;
  alt: string;
  className?: string;
}

export function PhotoImg({ photo, full = false, alt, className }: Props) {
  const url = usePhotoUrl(photo, full);
  return url ? <img src={url} alt={alt} className={className} draggable={false} /> : <span className={`${className ?? ''} photo-missing`} role="img" aria-label={alt} />;
}

/** A photo filling a square tile, placed by its frame (a recipe's cover, a bottle's label in a list). */
export function FramedPhoto({ photo, alt }: { photo: Photo; alt: string }) {
  const url = usePhotoUrl(photo);
  const at = framePlacement(100, 100, photo.width, photo.height, photo.frame);
  return (
    <span className="framed-photo" role={alt ? 'img' : undefined} aria-label={alt || undefined}>
      {url && <img src={url} alt="" draggable={false} style={{ left: `${at.x}%`, top: `${at.y}%`, width: `${at.w}%`, height: `${at.h}%` }} />}
    </span>
  );
}
