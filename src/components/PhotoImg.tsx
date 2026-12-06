// A saved photo on screen. A photo's bytes are kept apart from its record (see PhotoFile): this
// reads them when it's shown and shows them through a short-lived URL, let go of when it isn't.

import { useEffect, useState } from 'react';
import { photos } from '../db/store.ts';
import type { Photo } from '../db/types.ts';
import { framePlacement } from '../lib/photoLinks.ts';

/** A URL for a blob, while the component using it is shown. */
export function useBlobUrl(blob: Blob | null | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/** A URL for a saved photo, while it's shown: the small copy (or the photo, if it has none yet), or the photo itself. */
export function usePhotoUrl(photo: Photo | null | undefined, full = false): string | undefined {
  const [blob, setBlob] = useState<Blob | null>(null);
  const id = photo && !photo.deletedAt && photo.bytes > 0 ? photo.id : null;
  useEffect(() => {
    let live = true;
    if (!id) {
      setBlob(null);
      return;
    }
    photos.file(id).then(
      (f) => live && setBlob(f ? (full ? f.full : (f.thumb ?? f.full)) : null),
      () => live && setBlob(null),
    );
    return () => {
      live = false;
    };
    // A photo's bytes change only when its size does (a restore): read again then.
  }, [id, full, photo?.bytes, photo?.updatedAt]);
  return useBlobUrl(blob);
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
