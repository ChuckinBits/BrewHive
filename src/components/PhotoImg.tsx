// A saved photo on screen. Photos are kept as files in the database; this shows one through a
// short-lived URL, let go of when it's no longer shown.

import { useEffect, useState } from 'react';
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

interface Props {
  photo: Photo;
  /** The small copy (the default, for strips and lists) or the photo itself. */
  full?: boolean;
  alt: string;
  className?: string;
}

export function PhotoImg({ photo, full = false, alt, className }: Props) {
  const url = useBlobUrl(full ? photo.blob : (photo.thumb ?? photo.blob));
  return url ? <img src={url} alt={alt} className={className} draggable={false} /> : <span className={`${className ?? ''} photo-missing`} role="img" aria-label={alt} />;
}

/** A photo filling a square tile, placed by its frame (a recipe's cover, a bottle's label in a list). */
export function FramedPhoto({ photo, alt }: { photo: Photo; alt: string }) {
  const url = useBlobUrl(photo.thumb ?? photo.blob);
  const at = framePlacement(100, 100, photo.width, photo.height, photo.frame);
  return (
    <span className="framed-photo" role={alt ? 'img' : undefined} aria-label={alt || undefined}>
      {url && <img src={url} alt="" draggable={false} style={{ left: `${at.x}%`, top: `${at.y}%`, width: `${at.w}%`, height: `${at.h}%` }} />}
    </span>
  );
}
