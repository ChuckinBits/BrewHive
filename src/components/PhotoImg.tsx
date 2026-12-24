// A saved photo on screen. A photo's bytes are kept apart from its record (see PhotoFile): this
// reads them when it's shown and shows them through a short-lived URL, let go of when it isn't.

import { useEffect, useState } from 'react';
import { subscribe } from '../db/idb.ts';
import { photos, type PhotoBytes } from '../db/store.ts';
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

// Small copies shown lately, each with its URL, so a label or a tile that comes back (another page, then
// Batches again) has its photo from its first draw. Kept by blob: a photo that changes has a new one.
// The image is held too, so the browser keeps it loaded.
const keptUrls = new Map<Blob, { url: string; users: number; image: HTMLImageElement }>();
const KEPT_LIMIT = 60;

function keptUrl(blob: Blob): string {
  let kept = keptUrls.get(blob);
  if (kept) keptUrls.delete(blob);
  else {
    kept = { url: URL.createObjectURL(blob), users: 0, image: new Image() };
    kept.image.src = kept.url;
    trimSoon();
  }
  // Most recently used goes last, so the oldest is let go first.
  keptUrls.set(blob, kept);
  return kept.url;
}

let trimming: ReturnType<typeof setTimeout> | undefined;
/** Lets go of the oldest ones no longer on screen, once what's being drawn has said it uses them. */
function trimSoon(): void {
  trimming ??= setTimeout(() => {
    trimming = undefined;
    for (const [blob, { url, users }] of keptUrls) {
      if (keptUrls.size <= KEPT_LIMIT) return;
      if (users > 0) continue;
      URL.revokeObjectURL(url);
      keptUrls.delete(blob);
    }
  }, 5000);
}

function useKeptUrl(blob: Blob | null): string | undefined {
  const url = blob ? keptUrl(blob) : undefined;
  useEffect(() => {
    const kept = blob && keptUrls.get(blob);
    if (!kept) return;
    kept.users++;
    return () => {
      kept.users--;
      trimSoon();
    };
  }, [blob]);
  return url;
}

/** A saved photo's bytes while it's shown: undefined while they're read, null when there are none. */
function usePhotoBlob(photo: Photo | null | undefined, full: boolean): Blob | null | undefined {
  // The bytes, with the photo they're of: when the photo changes or goes, the old bytes aren't
  // shown for it while the new ones are read (a removed cover drew with no photo to place it by).
  const [loaded, setLoaded] = useState<{ id: string; blob: Blob | null } | null>(null);
  const id = photo && !photo.deletedAt && photo.bytes > 0 ? photo.id : null;
  const pick = (f: PhotoBytes) => (full ? f.full : (f.thumb ?? f.full));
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
          setLoaded({ id, blob: f ? pick(f) : null });
          stop();
          // Still to come from another device: looks again after each change.
          stop = f ? () => {} : subscribe(() => void read());
        },
        () => live && setLoaded({ id, blob: null }),
      );
    void read();
    return () => {
      live = false;
      stop();
    };
    // A photo's bytes change only when its size does (a restore): read again then.
  }, [id, full, photo?.bytes, photo?.updatedAt]);
  if (!id) return null;
  if (loaded && loaded.id === id) return loaded.blob;
  const recent = photos.recentFile(id);
  return recent ? pick(recent) : undefined;
}

/** A URL for a saved photo itself, while it's shown. */
export function useFullPhotoUrl(photo: Photo | null | undefined): string | undefined {
  return useBlobUrl(usePhotoBlob(photo, true));
}

/**
 * A URL for a saved photo's small copy (or the photo, if it has none yet), there from the first draw
 * when it was shown lately. `waiting` while it's being read, so nothing else is drawn in its place.
 */
export function usePhotoThumb(photo: Photo | null | undefined): { url: string | undefined; waiting: boolean } {
  const blob = usePhotoBlob(photo, false);
  return { url: useKeptUrl(blob ?? null), waiting: blob === undefined };
}

interface Props {
  photo: Photo;
  /** The small copy (the default, for strips and lists) or the photo itself. */
  full?: boolean;
  alt: string;
  className?: string;
}

export function PhotoImg({ full, ...props }: Props) {
  return full ? <FullPhoto {...props} /> : <SmallPhoto {...props} />;
}

const FullPhoto = (props: Omit<Props, 'full'>) => <Img url={useFullPhotoUrl(props.photo)} {...props} />;
const SmallPhoto = (props: Omit<Props, 'full'>) => <Img url={usePhotoThumb(props.photo).url} {...props} />;

function Img({ url, alt, className }: Omit<Props, 'full'> & { url: string | undefined }) {
  return url ? <img src={url} alt={alt} className={className} draggable={false} /> : <span className={`${className ?? ''} photo-missing`} role="img" aria-label={alt} />;
}

/** A photo filling a square tile, placed by its frame (a recipe's cover, a bottle's label in a list). */
export function FramedPhoto({ photo, alt }: { photo: Photo; alt: string }) {
  const { url } = usePhotoThumb(photo);
  const at = framePlacement(100, 100, photo.width, photo.height, photo.frame);
  return (
    <span className="framed-photo" role={alt ? 'img' : undefined} aria-label={alt || undefined}>
      {url && <img src={url} alt="" draggable={false} style={{ left: `${at.x}%`, top: `${at.y}%`, width: `${at.w}%`, height: `${at.h}%` }} />}
    </span>
  );
}
